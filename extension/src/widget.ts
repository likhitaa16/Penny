import type { WidgetState } from './session'

(() => {
  const scope = globalThis as typeof globalThis & { pennyWidgetLoaded?: boolean }
  if (scope.pennyWidgetLoaded) return
  scope.pennyWidgetLoaded = true

  const key = 'pennySession'
  let state: WidgetState | undefined
  let tick: number | undefined
  let timer: number | undefined
  let armedFor: number | null = null
  let syncedPhaseEnd: number | undefined
  let minimized = false
  let x: number | undefined
  let y: number | undefined
  const host = document.createElement('div')
  host.dataset.pennyWidget = ''
  host.popover = 'manual'
  host.style.cssText = 'all:initial!important;position:fixed!important;inset:auto 18px 18px auto!important;' +
    'z-index:2147483647!important;display:block!important;width:max-content!important;max-width:calc(100vw - 24px)!important;' +
    'margin:0!important;box-sizing:border-box!important;direction:ltr!important;unicode-bidi:isolate!important;'

  const shadow = host.attachShadow({ mode: 'closed' })
  const style = new CSSStyleSheet()
  style.replaceSync(`
    .pill { display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:6px 8px;border:1px solid #abc9d8;border-radius:999px;background:#f4fbfe;color:#173b50;box-shadow:0 4px 18px #193c5029;font:600 12px system-ui; }
    button { font:inherit;color:inherit;background:#e3f3f8;border:0;border-radius:999px;padding:6px 8px;cursor:pointer;white-space:nowrap; }
    button:focus-visible { outline:2px solid #28738f;outline-offset:2px; }
    .grip { cursor:grab;touch-action:none;display:flex;align-items:center;gap:3px; }
    .grip[aria-pressed=true] { cursor:grabbing; }
    .ice { width:13px;height:13px;border:1px solid #6baabd;border-radius:4px;overflow:hidden;background:#fff;position:relative; }
    .ice i { background:#9dd9ea;position:absolute;inset:auto 0 0; }
    [hidden] { display:none !important; }
  `)
  shadow.adoptedStyleSheets = [style]
  const pill = document.createElement('div')
  pill.className = 'pill'
  pill.setAttribute('role', 'group')
  pill.setAttribute('aria-label', 'Penny session status')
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
  const ice = document.createElement('span')
  ice.className = 'ice'
  ice.setAttribute('role', 'progressbar')
  const fill = document.createElement('i')
  ice.append(fill)
  const fog = document.createElement('button')
  fog.textContent = 'Brain Fog / Stuck'
  const toggle = document.createElement('button')
  pill.append(grip, phase, ice, fog, toggle)
  shadow.append(pill)

  function place(left: number, top: number) {
    x = Math.max(0, Math.min(left, innerWidth - host.offsetWidth))
    y = Math.max(0, Math.min(top, innerHeight - host.offsetHeight))
    host.style.setProperty('inset', `${y}px auto auto ${x}px`, 'important')
  }

  const overlay = document.createElement('dialog')
  overlay.dataset.pennyCarePause = ''
  overlay.setAttribute('aria-label', 'Penny Care Pause')
  overlay.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;margin:0!important;' +
    'width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;' +
    'z-index:2147483647!important;box-sizing:border-box!important;background:#eaf5fa!important;'
  const overlayHost = document.createElement('div')
  overlayHost.style.cssText = 'all:initial!important;display:block!important;height:100%!important;'
  overlay.append(overlayHost)
  const overlayRoot = overlayHost.attachShadow({ mode: 'closed' })
  const overlayStyle = new CSSStyleSheet()
  overlayStyle.replaceSync(`
    .screen { box-sizing:border-box;min-height:100%;display:grid;place-items:center;padding:16px;overflow:auto;
      background:radial-gradient(ellipse at top,#d6f1f8,#f0f8fc 65%);color:#172d3e;font:16px system-ui; }
    .card { display:grid;justify-items:center;text-align:center;gap:10px;box-sizing:border-box;
      width:min(100%,440px);padding:clamp(16px,5vw,32px);background:#fcfeff;border:1px solid #d4e4ed;
      border-radius:24px;box-shadow:0 16px 50px #26445b19; }
    img { width:56px;height:56px; }
    h1,p { margin:0; }
    h1 { font-size:clamp(24px,7vw,36px);line-height:1.1; }
    .eyebrow { color:#27637a;font-size:14px;font-weight:750; }
    .timer { color:#17475d;font-size:26px;font-weight:800;font-variant-numeric:tabular-nums; }
    button { margin-top:4px;padding:9px 14px;border:0;border-radius:10px;background:#17556f;
      color:white;font:650 15px system-ui;cursor:pointer; }
    button:focus-visible { outline:3px solid #28738f;outline-offset:3px; }
  `)
  overlayRoot.adoptedStyleSheets = [overlayStyle]
  const screen = document.createElement('div')
  screen.className = 'screen'
  const card = document.createElement('div')
  card.className = 'card'
  const careIcon = icon.cloneNode() as HTMLImageElement
  const heading = document.createElement('p')
  heading.className = 'eyebrow'
  heading.textContent = 'Care Pause'
  const taskTitle = document.createElement('h1')
  const careTime = document.createElement('p')
  careTime.className = 'timer'
  const explanation = document.createElement('p')
  explanation.textContent = 'Take a moment for yourself. Your page will be here when you’re ready.'
  const openCare = document.createElement('button')
  openCare.type = 'button'
  openCare.textContent = 'Open Penny'
  openCare.onclick = () => {
    void chrome.runtime.sendMessage({ channel: key, openCare: true }).catch(() => {})
  }
  card.append(careIcon, heading, taskTitle, careTime, explanation, openCare)
  screen.append(card)
  overlayRoot.append(screen)
  overlay.addEventListener('cancel', event => event.preventDefault())

  function formatTime(remaining: number) {
    const seconds = Math.ceil(remaining / 1000)
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  }

  function requestState() {
    return chrome.runtime.sendMessage({ channel: key }).then(reply => sync(reply?.state))
  }

  function schedule(phaseEndsAt: number | null) {
    if (phaseEndsAt === armedFor) return
    window.clearTimeout(timer)
    armedFor = phaseEndsAt
    if (phaseEndsAt !== null && phaseEndsAt > Date.now()) {
      timer = window.setTimeout(refresh, phaseEndsAt - Date.now())
    }
  }

  function refresh() {
    const visible = state && (state.phase === 'FOCUS' || state.phase === 'BUFFER_5M' ||
      state.phase === 'CARE_LOCK' || (state.phase === 'IDLE' && state.previewWidget))
    if (!state || !visible || !chrome.runtime.id) {
      host.remove()
      if (overlay.open) overlay.close()
      overlay.remove()
      schedule(null)
      if (tick !== undefined) window.clearInterval(tick)
      tick = undefined
      return
    }
    schedule(state.phaseEndsAt)
    tick ??= window.setInterval(refresh, 1000)
    const remaining = state.phaseEndsAt === null ? 0 : Math.max(0, state.phaseEndsAt - Date.now())
    if (state.phaseEndsAt !== null && !remaining && syncedPhaseEnd !== state.phaseEndsAt) {
      syncedPhaseEnd = state.phaseEndsAt
      void requestState().catch(() => { syncedPhaseEnd = undefined })
    }

    if (state.phase === 'CARE_LOCK') {
      host.remove()
      taskTitle.textContent = state.task ?? 'Time for a reset.'
      careTime.textContent = state.phaseEndsAt === null ? 'The ice has thawed' : formatTime(remaining)
      if (!overlay.isConnected) {
        if (overlay.open) overlay.close()
        document.querySelector('[data-penny-care-pause]')?.remove()
        document.documentElement.append(overlay)
      }
      if (!overlay.open) overlay.showModal()
      return
    }
    if (overlay.open) overlay.close()
    overlay.remove()
    if (!host.isConnected) {
      document.querySelector('[data-penny-widget]')?.remove()
      document.documentElement.append(host)
    }
    if (!host.matches(':popover-open')) host.showPopover()

    const status = {
      IDLE: ['Idle preview', 'Demo preview', 0],
      FOCUS: ['Focus', 'Focus time remaining', state.minutes * 60_000],
      BUFFER_5M: ['Buffer', 'Buffer time remaining', 300_000],
    } as const
    const [label, timerLabel, duration] = status[state.phase as keyof typeof status]
    const progress = duration ? Math.min(100, Math.ceil(remaining / duration * 100)) : 0
    phase.textContent = duration && state.phaseEndsAt !== null ? `${label} · ${formatTime(remaining)}` : label
    ice.setAttribute('aria-label', timerLabel)
    ice.setAttribute('aria-valuenow', String(progress))
    ice.title = timerLabel
    fill.style.height = `${progress}%`
    balance.textContent = String(state.balance)
    grip.setAttribute('aria-label', `Move Penny widget, ${state.balance} pennies`)
    phase.hidden = minimized
    ice.hidden = minimized || !duration
    fog.hidden = minimized || state.phase !== 'FOCUS' || !state.brainFog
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
        channel: key, action: { type: 'FOG' }, view: { step: state.step, phaseEndsAt: state.phaseEndsAt },
      })
      sync(result?.state)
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
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.pennyWidgetState) {
      sync(changes.pennyWidgetState.newValue as WidgetState | undefined)
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void requestState().catch(() => {})
  })
  void requestState().catch(() => {})
})()
