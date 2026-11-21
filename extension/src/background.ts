import { advance, initial, reduce, type Action, type Session } from './session'

const key = 'pennySession'
type View = Pick<Session, 'step' | 'deadline'>

let pending: Promise<unknown> = Promise.resolve()

function update(action?: Action, view?: View): Promise<Session> {
  const operation = pending.then(async () => {
    const saved = (await chrome.storage.local.get(key))[key] as Session | undefined
    const now = Date.now()
    const current = advance(saved ?? initial, now)
    const matches = !view || (view.step === current.step && view.deadline === current.deadline)
    const next = action && matches ? reduce(current, action, now) : current
    if (next !== saved) await chrome.storage.local.set({ [key]: next })
    const alarm = await chrome.alarms.get(key)
    if (next.deadline === null) {
      if (alarm) await chrome.alarms.clear(key)
    } else if (!alarm || alarm.scheduledTime < next.deadline || next.deadline !== saved?.deadline) {
      await chrome.alarms.create(key, { when: next.deadline })
    }
    return next
  })
  pending = operation.catch(console.error)
  return operation
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.channel !== key) return
  void update(message.action, message.view).then(
    state => reply({ state }),
    () => reply({ error: 'Penny could not save your session. Please try again.' }),
  )
  return true
})

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === key) void update().catch(() => {})
})
chrome.runtime.onStartup.addListener(() => { void update().catch(() => {}) })
chrome.runtime.onInstalled.addListener(() => { void update().catch(() => {}) })

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('index.html') })
})
