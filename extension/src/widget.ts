import type { WidgetState } from './session'

(() => {
  const scope = globalThis as typeof globalThis & { pennyWidgetLoaded?: boolean }
  if (scope.pennyWidgetLoaded) return
  let iglooUrl: string
  let pennyUrl: string
  try {
    if (!globalThis.chrome?.runtime?.id) return
    iglooUrl = chrome.runtime.getURL('igloo.png')
    pennyUrl = chrome.runtime.getURL('penny-48.png')
  } catch {
    return
  }
  scope.pennyWidgetLoaded = true

  const lifetime = new AbortController()
  const removeListeners: (() => void)[] = []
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
  icon.src = iglooUrl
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
    img { width:48px;height:48px;image-rendering:pixelated; }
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
  const careIcon = document.createElement('img')
  careIcon.src = pennyUrl
  careIcon.alt = ''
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
    void send({ openCare: true })
  }
  card.append(careIcon, heading, taskTitle, careTime, explanation, openCare)
  screen.append(card)
  overlayRoot.append(screen)
  overlay.addEventListener('cancel', event => event.preventDefault())

  function formatTime(remaining: number) {
    const seconds = Math.ceil(remaining / 1000)
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  }

  function dispose() {
    if (lifetime.signal.aborted) return
    lifetime.abort()
    window.clearInterval(tick)
    window.clearTimeout(timer)
    for (const remove of removeListeners) {
      try { remove() } catch { /* Chrome may have invalidated the API already. */ }
    }
    removeListeners.length = 0
    unmount()
  }

  function unmount() {
    host.remove()
    if (overlay.open) overlay.close()
    overlay.remove()
  }

  function runtime() {
    if (lifetime.signal.aborted) return
    try {
      const api = globalThis.chrome?.runtime
      const id = api?.id
      if (api && id) return { api, id }
    } catch {
      // An invalidated context may throw even while reading runtime properties.
    }
    dispose()
  }

  async function send(payload: { openCare?: boolean; action?: { type: 'FOG' }; view?: Pick<WidgetState, 'step' | 'phaseEndsAt'> } = {}) {
    const context = runtime()
    if (!context) return
    try {
      const reply = await context.api.sendMessage({ channel: key, ...payload })
      if (runtime()) return reply
    } catch (error) {
      if (error instanceof Error && /extension context invalidated/i.test(error.message)) dispose()
      else runtime()
    }
  }

  async function requestState() {
    const reply = await send()
    if (reply?.state) sync(reply.state)
    else syncedPhaseEnd = undefined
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
    if (!runtime()) return
    const visible = state && (state.phase === 'FOCUS' || state.phase === 'BUFFER_5M' ||
      state.phase === 'CARE_LOCK' || (state.phase === 'IDLE' && state.previewWidget))
    if (!state || !visible) {
      unmount()
      schedule(null)
      return
    }
    schedule(state.phaseEndsAt)
    const remaining = state.phaseEndsAt === null ? 0 : Math.max(0, state.phaseEndsAt - Date.now())
    if (state.phaseEndsAt !== null && !remaining && syncedPhaseEnd !== state.phaseEndsAt) {
      syncedPhaseEnd = state.phaseEndsAt
      void requestState()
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

    const displayRemaining = state.phase === 'FOCUS' && state.focusEndsAt !== undefined
      ? Math.max(0, state.focusEndsAt - Date.now()) : remaining
    const status = {
      IDLE: ['Idle preview', 'Demo preview', 0],
      FOCUS: ['Focus', 'Focus time remaining', state.minutes * 60_000],
      BUFFER_5M: state.checkpointRest ? (['Care break', 'Time until focus resumes', 3_000] as const) : (['5 more mins', 'Time remaining before Care Pause', 300_000] as const),
    } as const
    const [label, timerLabel, duration] = status[state.phase as keyof typeof status]
    const progress = duration ? Math.min(100, Math.ceil(displayRemaining / duration * 100)) : 0
    phase.textContent = duration && state.phaseEndsAt !== null ? `${label} · ${formatTime(displayRemaining)}` : label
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
    const reply = await send({
      action: { type: 'FOG' }, view: { step: state.step, phaseEndsAt: state.phaseEndsAt },
    })
    if (reply?.state) sync(reply.state)
    else if (!lifetime.signal.aborted) fog.title = 'Penny could not start the Care Pause. Try again.'
    fog.disabled = false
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
  function sync(next?: WidgetState) {
    if (lifetime.signal.aborted || !next || (state && next.step < state.step)) return
    state = next
    refresh()
  }

  const context = runtime()
  if (!context) return
  const onMessage: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (message, sender) => {
    const id = runtime()?.id
    if (id && sender.id === id && message?.channel === key) sync(message.state)
  }
  const onStorageChanged: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
    if (runtime() && area === 'session' && changes.pennyWidgetState) {
      sync(changes.pennyWidgetState.newValue as WidgetState | undefined)
    }
  }

  try {
    const messages = context.api.onMessage
    const storageChanges = chrome.storage.onChanged
    messages.addListener(onMessage)
    removeListeners.push(() => messages.removeListener(onMessage))
    storageChanges.addListener(onStorageChanged)
    removeListeners.push(() => storageChanges.removeListener(onStorageChanged))
  } catch {
    dispose()
    return
  }

  const { signal } = lifetime
  addEventListener('resize', () => {
    if (runtime() && host.isConnected && x !== undefined && y !== undefined) place(x, y)
  }, { signal })
  addEventListener('pagehide', event => { if (!event.persisted) dispose() }, { signal })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void requestState()
  }, { signal })
  // Chrome provides no reliable invalidation event to old content scripts. This
  // also checks idle tabs whose widget is currently offscreen.
  tick = window.setInterval(refresh, 1000)
  void requestState()
})()
