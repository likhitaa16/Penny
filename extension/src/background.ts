import { defaultDomains, domainKey, matchesDomain, parseDomains, pausePath, rulesFor } from './blocker'
import { advance, initial, reduce, type Action, type Session, type WidgetState } from './session'

const key = 'pennySession'
const workspace = chrome.runtime.getURL('index.html')
type View = Pick<Session, 'step' | 'deadline'>
type Request = { action?: Action; view?: View; domainInput?: string }
let pending: Promise<unknown> = Promise.resolve()
const storageReady = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
void storageReady.catch(console.error)
let rulesSignature: string | undefined

function widgetState({ phase, deadline, minutes, balance, brainFog, step }: Session): WidgetState {
  return { phase, deadline, minutes, balance, brainFog, step }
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
    const saved = snapshot[key] as Session | undefined
    const domains = typeof domainInput === 'string'
      ? parseDomains(domainInput)
      : (snapshot[domainKey] as string[] | undefined) ?? defaultDomains
    const now = Date.now()
    const current = advance(saved ?? initial, now)
    const matches = !view || (view.step === current.step && view.deadline === current.deadline)
    const next = action && matches ? reduce(current, action, now) : current

    const rules = rulesFor(next.phase, domains)
    const signature = JSON.stringify(rules)
    if (signature !== rulesSignature) {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1], addRules: rules })
      rulesSignature = signature
    }
    const changes: Record<string, unknown> = {}
    if (next !== saved) changes[key] = next
    if (typeof domainInput === 'string') changes[domainKey] = domains
    if (Object.keys(changes).length) await chrome.storage.local.set(changes)
    if (next !== saved) {
      void chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] }).then(tabs => Promise.all(
        tabs.map(tab => tab.id === undefined ? undefined :
          chrome.tabs.sendMessage(tab.id, { channel: key, state: widgetState(next) }).catch(() => {})),
      )).catch(console.error)
    }

    const alarm = await chrome.alarms.get(key)
    if (next.deadline === null) {
      if (alarm) await chrome.alarms.clear(key)
    } else if (!alarm || next.deadline !== saved?.deadline) {
      await chrome.alarms.create(key, { when: next.deadline })
    }
    if (next.phase === 'FOCUS' && saved?.phase !== 'FOCUS') {
      void chrome.tabs.query({ active: true }).then(tabs => Promise.all(tabs.map(injectWidget))).catch(console.error)
    }
    if (next.phase === 'CARE_LOCK' && (saved?.phase !== 'CARE_LOCK' || typeof domainInput === 'string')) {
      void chrome.tabs.query({}).then(tabs => Promise.all(tabs.map(tab =>
        redirectOpenTab(tab, domains).catch(console.error),
      ))).catch(console.error)
    }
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
    if (fromWidget && result.enteredCare && message.action?.type === 'FOG') {
      await openWorkspace().catch(console.error)
    }
    reply(fromWidget ? { state: widgetState(result.state) } : result)
  }, error => reply({ error: error instanceof Error ? error.message : 'Penny could not save your session.' }))
  return true
})

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === key) void update().catch(() => {})
})
chrome.runtime.onStartup.addListener(() => { void update().catch(() => {}) })
chrome.runtime.onInstalled.addListener(() => { void update().catch(() => {}) })
chrome.action.onClicked.addListener(() => { void openWorkspace().catch(console.error) })
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void update().then(async ({ state, domains }) => {
    if (state.phase !== 'FOCUS' && state.phase !== 'CARE_LOCK') return
    const tab = await chrome.tabs.get(tabId)
    if (await redirectOpenTab(tab, domains)) return
    if (state.phase === 'FOCUS') await injectWidget(tab)
  }).catch(console.error)
})
