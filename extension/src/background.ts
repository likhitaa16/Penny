import { advance, initial, reduce, careTasks, scheduledCare, focusPath, blockDuration, type Action, type Session, type WidgetState } from './session'

const key = 'pennySession'
const widgetActions = ['FOG', 'PAUSE', 'RESUME']
const workspace = chrome.runtime.getURL('index.html')
type View = Pick<Session, 'step' | 'phaseEndsAt'>
type Request = { action?: Action; view?: View; openCare?: boolean }
let pending: Promise<unknown> = Promise.resolve()
const widgetKey = 'pennyWidgetState'
const storageReady = Promise.all([
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }),
])
void storageReady.catch(console.error)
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

function widgetState(state: Session): WidgetState {
  const { phase, phaseEndsAt, pausedAt, focusEndsAt, checkpointRest, minutes, brainFog, step, previewWidget, queue } = state
  const tasks = new Map(careTasks(state).map(task => [task.id, task.name]))
  const focus = focusPath(state)
  const path = focus ? { ...focus, blocks: focus.blocks.map(item => {
    if (item.kind === 'task') return { kind: item.kind, label: tasks.get(item.task) ?? 'Care task' }
    const { value, unit } = blockDuration(item)
    return { kind: item.kind, label: `${value} ${unit}` }
  }) } : undefined
  return { phase, phaseEndsAt, pausedAt, focusEndsAt, checkpointRest, minutes,
    brainFog, step, previewWidget, task: tasks.get(queue[0]), path }
}

function showsWidget(state?: Session) {
  return state?.phase === 'FOCUS' || state?.phase === 'BUFFER_5M' || state?.phase === 'CARE_LOCK' ||
    (state?.phase === 'IDLE' && state.previewWidget === true)
}

const webTabs = { url: ['http://*/*', 'https://*/*'] }

async function refreshWidget(tab: chrome.tabs.Tab, state: Session, inject: boolean) {
  if (tab.id === undefined || !/^https?:/.test(tab.url ?? '')) return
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
}

function refreshWidgets(state: Session, inject: boolean) {
  return chrome.tabs.query(webTabs).then(tabs => Promise.all(tabs.map(tab => refreshWidget(tab, state, inject))))
}

async function openWorkspace() {
  const [existing] = (await chrome.tabs.query({ currentWindow: true })).filter(tab => tab.url === workspace)
  if (existing?.id !== undefined) await chrome.tabs.update(existing.id, { active: true })
  else await chrome.tabs.create({ url: workspace })
}

async function injectWidget(tab: chrome.tabs.Tab) {
  if (tab.id !== undefined && /^https?:/.test(tab.url ?? '')) {
    // Chrome can restrict injection on some pages even with host access.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['widget.js'] }).catch(() => {})
  }
}

function update({ action, view }: Request = {}, restore = false) {
  const operation = pending.then(async () => {
    await storageReady
    const snapshot = await chrome.storage.local.get(key)
    const stored = snapshot[key] as (Session & {
      deadline?: number | null
      reflectionPending?: unknown
      reflections?: unknown
      power?: unknown
    }) | undefined
    let saved = stored
    if (stored && (!('phaseEndsAt' in (stored as Partial<Session>)) ||
        'reflectionPending' in stored || 'reflections' in stored || 'power' in stored)) {
      const { deadline, reflectionPending: _pendingReflection, reflections: _reflections, power: _legacyPower, ...rest } = stored
      saved = { ...rest, phaseEndsAt: rest.phaseEndsAt === undefined ? deadline ?? null : rest.phaseEndsAt }
    }
    const now = Date.now()
    if (action?.type === 'FULL_RESET') {
      const reset = reduce(saved ?? initial, action, now)
      await armTimer(null)
      await Promise.all([chrome.storage.local.clear(), chrome.storage.session.clear()])
      await Promise.all([
        chrome.storage.local.set({ [key]: reset }),
        chrome.storage.session.set({ [widgetKey]: widgetState(reset) }),
      ])
      void refreshWidgets(reset, false).catch(console.error)
      return { state: reset, enteredCare: false }
    }
    const current = advance(saved ?? initial, now)
    const matches = !view || (view.step === current.step && view.phaseEndsAt === current.phaseEndsAt)
    const next = action && matches ? reduce(current, action, now) : current

    if (next !== stored) await chrome.storage.local.set({ [key]: next })
    if (next !== stored || restore) {
      await chrome.storage.session.set({ [widgetKey]: widgetState(next) })
      if (next.phase === 'CARE_LOCK' && scheduledCare(next) && (saved?.phase !== 'CARE_LOCK' || saved.blockIndex !== next.blockIndex)) {
        void openWorkspace().catch(console.error)
      }
      if (showsWidget(next) || showsWidget(saved)) {
        void refreshWidgets(next, restore || (showsWidget(next) && !showsWidget(saved))).catch(console.error)
      }
    }
    await armTimer(next.pausedAt === undefined ? next.phaseEndsAt : null)
    return { state: next, enteredCare: current.phase === 'FOCUS' && next.phase === 'CARE_LOCK' }
  })
  pending = operation.catch(console.error)
  return operation
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.channel !== key) return
  const fromWorkspace = sender.url?.split(/[?#]/, 1)[0] === workspace
  const fromWidget = !fromWorkspace && sender.tab && sender.frameId === 0
  if (!fromWorkspace && (!fromWidget || (message.action && !widgetActions.includes(message.action.type)))) return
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
  void update(undefined, true).catch(console.error)
}
chrome.runtime.onStartup.addListener(restoreWidgets)
chrome.runtime.onInstalled.addListener(() => {
  // Clean up the former distraction list from older installations.
  void chrome.storage.local.remove('pennyBlockedDomains').catch(console.error)
  restoreWidgets()
})
chrome.action.onClicked.addListener(() => { void openWorkspace().catch(console.error) })
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void update().then(async ({ state }) => {
    if (!showsWidget(state)) return
    const tab = await chrome.tabs.get(tabId)
    await refreshWidget(tab, state, true)
  }).catch(console.error)
})
