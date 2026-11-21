import { defaultDomains, domainKey, matchesDomain, parseDomains, pausePath, rulesFor } from './blocker'
import { advance, initial, reduce, careTasks, type Action, type Session, type WidgetState } from './session'

const key = 'pennySession'
const workspace = chrome.runtime.getURL('index.html')
type View = Pick<Session, 'step' | 'phaseEndsAt'>
type Request = { action?: Action; view?: View; domainInput?: string; openCare?: boolean }
let pending: Promise<unknown> = Promise.resolve()
const widgetKey = 'pennyWidgetState'
const storageReady = Promise.all([
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }),
])
void storageReady.catch(console.error)
let rulesSignature: string | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let armedFor: number | null = null

async function armTimer(phaseEndsAt: number | null) {
  if (phaseEndsAt !== armedFor) {
    clearTimeout(timer)
    armedFor = phaseEndsAt
    if (phaseEndsAt !== null) {
      timer = setTimeout(() => {
        armedFor = null
        void update().catch(console.error)
      }, Math.max(0, phaseEndsAt - Date.now()))
    }
  }
  const alarm = await chrome.alarms.get(key)
  if (phaseEndsAt === null) {
    if (alarm) await chrome.alarms.clear(key)
  } else if (!alarm || alarm.scheduledTime < phaseEndsAt || alarm.scheduledTime > phaseEndsAt + 30_000) {
    await chrome.alarms.create(key, { when: phaseEndsAt })
  }
}

function widgetState({ phase, phaseEndsAt, minutes, balance, brainFog, step, previewWidget, queue, customTasks }: Session): WidgetState {
  return { phase, phaseEndsAt, minutes, balance, brainFog, step, previewWidget, task: careTasks({ customTasks }).find(task => task.id === queue[0])?.name }
}

function showsWidget(state?: Session) {
  return state?.phase === 'FOCUS' || state?.phase === 'BUFFER_5M' || state?.phase === 'CARE_LOCK' ||
    (state?.phase === 'IDLE' && state.previewWidget === true)
}

const webTabs = { url: ['http://*/*', 'https://*/*'] }

function refreshWidgets(state: Session, inject: boolean) {
  return chrome.tabs.query(webTabs).then(tabs => Promise.all(tabs.map(async tab => {
    if (tab.id === undefined) return
    if (inject) await injectWidget(tab)
    const message = { channel: key, state: widgetState(state) }
    try {
      await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 })
    } catch {
      if (!inject && showsWidget(state)) {
        await injectWidget(tab)
        await chrome.tabs.sendMessage(tab.id, message, { frameId: 0 }).catch(() => {})
      }
    }
  })))
}

async function openWorkspace() {
  const [existing] = (await chrome.tabs.query({ currentWindow: true })).filter(tab => tab.url === workspace)
  if (existing?.id !== undefined) await chrome.tabs.update(existing.id, { active: true })
  else await chrome.tabs.create({ url: workspace })
}

async function redirectOpenTab(tab: chrome.tabs.Tab, domains: string[]) {
  if (tab.id === undefined || tab.pendingUrl || !tab.url || !matchesDomain(tab.url, domains)) return false
  await chrome.tabs.update(tab.id, { url: chrome.runtime.getURL(pausePath) })
  return true
}

async function injectWidget(tab: chrome.tabs.Tab) {
  if (tab.id !== undefined && /^https?:/.test(tab.url ?? '')) {
    // Chrome can restrict injection on some pages even with host access.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['widget.js'] }).catch(() => {})
  }
}

function update({ action, view, domainInput }: Request = {}) {
  const operation = pending.then(async () => {
    await storageReady
    const snapshot = await chrome.storage.local.get([key, domainKey])
    const stored = snapshot[key] as (Session & { deadline?: number | null }) | undefined
    let saved = stored
    if (stored && !('phaseEndsAt' in (stored as Partial<Session>))) {
      const { deadline, ...rest } = stored
      saved = { ...rest, phaseEndsAt: deadline ?? null }
    }
    const domains = typeof domainInput === 'string'
      ? parseDomains(domainInput)
      : (snapshot[domainKey] as string[] | undefined) ?? defaultDomains
    const now = Date.now()
    const current = advance(saved ?? initial, now)
    const matches = !view || (view.step === current.step && view.phaseEndsAt === current.phaseEndsAt)
    const next = action && matches ? reduce(current, action, now) : current

    const rules = rulesFor(next.phase, domains)
    const signature = JSON.stringify(rules)
    if (signature !== rulesSignature) {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1], addRules: rules })
      rulesSignature = signature
    }
    const changes: Record<string, unknown> = {}
    if (next !== stored) changes[key] = next
    if (typeof domainInput === 'string') changes[domainKey] = domains
    if (Object.keys(changes).length) await chrome.storage.local.set(changes)
    if (next !== stored) {
      await chrome.storage.session.set({ [widgetKey]: widgetState(next) })
      if (showsWidget(next) || showsWidget(saved)) {
        void refreshWidgets(next, showsWidget(next) && !showsWidget(saved)).catch(console.error)
      }
    }
    await armTimer(next.phaseEndsAt)
    return { state: next, domains, enteredCare: current.phase === 'FOCUS' && next.phase === 'CARE_LOCK' }
  })
  pending = operation.catch(console.error)
  return operation
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.channel !== key) return
  const fromWorkspace = sender.url === workspace || sender.url?.startsWith(workspace + '?')
  const fromWidget = !fromWorkspace && sender.tab && sender.frameId === 0
  if (!fromWorkspace && (!fromWidget || (message.action && message.action.type !== 'FOG') || message.domainInput !== undefined)) return
  void update(message).then(async result => {
    if (fromWidget && result.state.phase === 'CARE_LOCK' &&
        (message.openCare === true || (result.enteredCare && message.action?.type === 'FOG'))) {
      await openWorkspace().catch(console.error)
    }
    reply(fromWidget ? { state: widgetState(result.state) } : result)
  }, error => reply({ error: error instanceof Error ? error.message : 'Penny could not save your session.' }))
  return true
})

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === key) void update().catch(() => {})
})
function restoreWidgets() {
  void update().then(async ({ state }) => {
    await chrome.storage.session.set({ [widgetKey]: widgetState(state) })
    if (showsWidget(state)) return refreshWidgets(state, true)
  }).catch(console.error)
}
chrome.runtime.onStartup.addListener(restoreWidgets)
chrome.runtime.onInstalled.addListener(restoreWidgets)
chrome.action.onClicked.addListener(() => { void openWorkspace().catch(console.error) })
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void update().then(async ({ state, domains }) => {
    if (!showsWidget(state)) return
    const tab = await chrome.tabs.get(tabId)
    if (state.phase === 'FOCUS' && await redirectOpenTab(tab, domains)) return
    await injectWidget(tab)
  }).catch(console.error)
})
