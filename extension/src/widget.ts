import type { WidgetState } from './session'

(() => {
  const scope = globalThis as typeof globalThis & { pennyWidgetLoaded?: boolean }
  if (scope.pennyWidgetLoaded) return
  scope.pennyWidgetLoaded = true

  const key = 'pennySession'
  let state: WidgetState | undefined
  let tick: number | undefined
  let minimized = false
  let x: number | undefined
  let y: number | undefined
  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;bottom:18px;right:18px;z-index:2147483647;display:block;'
  const shadow = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = `
    .pill { display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid #abc9d8;border-radius:999px;background:#f4fbfe;color:#173b50;box-shadow:0 4px 18px #193c5029;font:600 12px system-ui; }
    button { font:inherit;color:inherit;background:#e3f3f8;border:0;border-radius:999px;padding:6px 8px;cursor:pointer;white-space:nowrap; }
    button:focus-visible { outline:2px solid #28738f;outline-offset:2px; }
    .grip { cursor:grab;touch-action:none;display:flex;align-items:center;gap:3px; }
    .grip[aria-pressed=true] { cursor:grabbing; }
    .ice { width:13px;height:13px;border:1px solid #6baabd;border-radius:4px;overflow:hidden;background:#fff;position:relative; }
    .ice i { background:#9dd9ea;position:absolute;inset:auto 0 0; }
    [hidden] { display:none !important; }
  `
  const pill = document.createElement('div')
  pill.className = 'pill'
  pill.setAttribute('role', 'group')
  pill.setAttribute('aria-label', 'Penny focus status')
  const grip = document.createElement('button')
  grip.className = 'grip'
  grip.title = 'Drag Penny or use the arrow keys to move it'
  grip.setAttribute('aria-label', 'Move Penny widget')
  const icon = document.createElement('img')
  icon.src = chrome.runtime.getURL('igloo.png')
  icon.width = icon.height = 19
  icon.alt = ''
  const balance = document.createElement('span')
  grip.append(icon, balance)
  const phase = document.createElement('span')
  phase.textContent = 'Focus'
  const ice = document.createElement('span')
  ice.className = 'ice'
  ice.setAttribute('role', 'progressbar')
  ice.setAttribute('aria-label', 'Time remaining until Care Pause')
  const fill = document.createElement('i')
  ice.append(fill)
  const fog = document.createElement('button')
  fog.textContent = 'Brain Fog / Stuck'
  const toggle = document.createElement('button')
  pill.append(grip, phase, ice, fog, toggle)
  shadow.append(style, pill)

  function place(left: number, top: number) {
    x = Math.max(0, Math.min(left, innerWidth - host.offsetWidth))
    y = Math.max(0, Math.min(top, innerHeight - host.offsetHeight))
    Object.assign(host.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' })
  }

  function refresh() {
    if (state?.phase !== 'FOCUS' || state.deadline === null || state.deadline <= Date.now()) {
      host.remove()
      if (tick !== undefined) window.clearInterval(tick)
      tick = undefined
      return
    }
    if (!host.isConnected) {
      document.documentElement.append(host)
      tick = window.setInterval(refresh, 1000)
    }
    const remaining = state.deadline - Date.now()
    const progress = Math.max(0, Math.ceil(remaining / (state.minutes * 60_000) * 100))
    ice.setAttribute('aria-valuenow', String(progress))
    ice.title = `Care Pause in ${Math.ceil(remaining / 1000)}s`
    fill.style.height = `${progress}%`
    balance.textContent = String(state.balance)
    grip.setAttribute('aria-label', `Move Penny widget, ${state.balance} pennies`)
    phase.hidden = ice.hidden = minimized
    fog.hidden = minimized || !state.brainFog
    toggle.textContent = minimized ? '+' : '−'
    toggle.setAttribute('aria-label', minimized ? 'Expand Penny' : 'Minimize Penny')
    toggle.setAttribute('aria-expanded', String(!minimized))
    if (x !== undefined && y !== undefined) place(x, y)
  }

  toggle.onclick = () => { minimized = !minimized; refresh() }
  fog.onclick = async () => {
    if (!state) return
    fog.disabled = true
    try {
      const result = await chrome.runtime.sendMessage({
        channel: key, action: { type: 'FOG' }, view: { step: state.step, deadline: state.deadline },
      })
      if (result?.state) { state = result.state; refresh() }
    } catch {
      fog.title = 'Penny could not start the Care Pause. Try again.'
    } finally {
      fog.disabled = false
    }
  }

  let drag: { pointer: number; dx: number; dy: number } | undefined
  grip.onpointerdown = event => {
    if (event.button !== 0) return
    const rect = host.getBoundingClientRect()
    drag = { pointer: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top }
    grip.setPointerCapture(event.pointerId)
    grip.setAttribute('aria-pressed', 'true')
  }
  grip.onpointermove = event => {
    if (drag?.pointer === event.pointerId) place(event.clientX - drag.dx, event.clientY - drag.dy)
  }
  grip.onlostpointercapture = () => { drag = undefined; grip.removeAttribute('aria-pressed') }
  grip.onkeydown = event => {
    const delta = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key]
    if (!delta) return
    event.preventDefault()
    const rect = host.getBoundingClientRect()
    place(rect.left + delta[0], rect.top + delta[1])
  }
  addEventListener('resize', () => { if (host.isConnected && x !== undefined && y !== undefined) place(x, y) })
  function sync(next?: WidgetState) {
    if (!next || (state && next.step < state.step)) return
    state = next
    refresh()
  }

  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id === chrome.runtime.id && message?.channel === key) sync(message.state)
  })
  void chrome.runtime.sendMessage({ channel: key }).then(reply => sync(reply?.state)).catch(() => {})
})()
