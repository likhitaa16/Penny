import type { WidgetState } from './session'

(() => {
  const version = 'horizontal-v4'
  const scope = globalThis as typeof globalThis & { pennyWidget?: { version: string; dispose: () => void } }
  if (scope.pennyWidget?.version === version) return
  let pennyUrl: string
  try {
    if (!globalThis.chrome?.runtime?.id) return
    pennyUrl = chrome.runtime.getURL('penny-48.png')
  } catch {
    return
  }
  scope.pennyWidget?.dispose()
  document.querySelectorAll('[data-penny-widget], [data-penny-care-pause]').forEach(node => node.remove())
  scope.pennyWidget = { version, dispose }

  const lifetime = new AbortController()
  const removeListeners: (() => void)[] = []
  const key = 'pennySession'
  let state: WidgetState | undefined
  let tick: number | undefined
  let timer: number | undefined
  let armedFor: number | null = null
  let syncedPhaseEnd: number | undefined
  let minimized = false
  // Offsets from the nearest screen edges, so a corner stays a corner at any window or widget size.
  type Anchor = { fromRight: boolean; dx: number; fromBottom: boolean; dy: number }
  type Layout = { anchor?: Anchor; minimized?: boolean }
  const layoutKey = 'pennyWidgetLayout'
  const defaultInset = 'auto 18px 18px auto'
  let anchor: Anchor | undefined
  let drag: { pointer: number; dx: number; dy: number; moved?: boolean } | undefined
  let layoutReady = false
  const host = document.createElement('div')
  host.dataset.pennyWidget = version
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
    .sprite { aspect-ratio:1;object-fit:contain;image-rendering:pixelated; }
    .phase { font-variant-numeric:tabular-nums; font-weight:750; }
    .pill:has(.track-viewport:not([hidden])) { width:min(340px,calc(100vw - 44px));box-sizing:border-box;border-radius:12px; }
    .track-viewport { flex:0 0 100%;overflow:auto;scrollbar-width:thin; }
    .track { --cell:66px; position:relative;display:flex;width:max-content;margin:0;padding:0;list-style:none; }
    .track::before { content:'';position:absolute;inset:11px calc(var(--cell) / 2) auto;height:2px;background:#b7d2df; }
    .track li:not(.traveler) { flex:0 0 var(--cell);min-width:0;text-align:center; }
    .node { display:block;position:relative;margin:8px auto 4px;width:7px;height:7px;border:1px solid #648496;border-radius:50%;background:#e3eef3; }
    [data-kind=task] .node { border-color:#985578;border-radius:2px;background:#f6b8d6;transform:rotate(45deg); }
    [data-status=completed] .node { border-color:#39757b;background:#6ba4a4; }
    .track-label { display:block;padding:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px; }
    [data-status=active] .track-label { border-radius:5px;background:#d8eef4; }
    .traveler { position:absolute;top:1px;left:calc((var(--position) + .5) * var(--cell));transform:translateX(-50%);transition:left 1s linear;pointer-events:none; }
    @media (prefers-reduced-motion:reduce) { .traveler { transition:none; } }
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
  icon.className = 'sprite'
  icon.src = pennyUrl
  icon.width = icon.height = 20
  icon.alt = ''
  // A native image drag can cancel the pointer drag partway.
  icon.draggable = false
  grip.append(icon)
  const phase = document.createElement('span')
  phase.className = 'phase'
  const fog = document.createElement('button')
  fog.textContent = 'Brain Fog / Stuck'
  const pause = document.createElement('button')
  const toggle = document.createElement('button')
  const trackViewport = document.createElement('div')
  trackViewport.className = 'track-viewport'
  trackViewport.id = 'penny-widget-track'
  trackViewport.tabIndex = 0
  trackViewport.setAttribute('aria-label', 'Session blocks')
  toggle.setAttribute('aria-controls', trackViewport.id)
  const track = document.createElement('ol')
  track.className = 'track'
  const traveler = document.createElement('li')
  traveler.className = 'traveler'
  traveler.setAttribute('aria-hidden', 'true')
  const marker = icon.cloneNode() as HTMLImageElement
  traveler.append(marker)
  trackViewport.append(track)
  pill.append(grip, phase, pause, fog, toggle, trackViewport)
  let renderedPath: WidgetState['path']

  function renderPath(path: NonNullable<WidgetState['path']>, fraction: number) {
    const changed = renderedPath !== path
    if (changed) {
      renderedPath = path
      track.replaceChildren(...path.blocks.map((block, index) => {
        const row = document.createElement('li')
        row.dataset.kind = block.kind
        row.dataset.status = index < path.activeIndex ? 'completed' : index === path.activeIndex ? 'active' : 'upcoming'
        if (index === path.activeIndex) row.setAttribute('aria-current', 'step')
        row.setAttribute('aria-label', `${block.kind}: ${block.label}, ${row.dataset.status}`)
        const node = document.createElement('span')
        node.className = 'node'
        const label = document.createElement('span')
        label.className = 'track-label'
        label.textContent = block.label
        row.title = block.label
        row.append(node, label)
        return row
      }), traveler)
    }
    track.style.setProperty('--position', String(Math.min(path.activeIndex + fraction, path.blocks.length - 1)))
    if (!changed) return
    const active = track.children[path.activeIndex]
    const next = active?.nextElementSibling
    if (!active) return
    const view = trackViewport.getBoundingClientRect()
    const row = active.getBoundingClientRect()
    const edge = next === traveler ? row.right : next?.getBoundingClientRect().right ?? row.right
    if (edge > view.right) trackViewport.scrollLeft += edge - view.right
    else if (row.left < view.left) trackViewport.scrollLeft += row.left - view.left
  }
  shadow.append(pill)

  function applyAnchor() {
    if (!anchor) {
      host.style.setProperty('inset', defaultInset, 'important')
      return
    }
    const maxX = Math.max(0, innerWidth - host.offsetWidth)
    const maxY = Math.max(0, innerHeight - host.offsetHeight)
    const left = Math.max(0, Math.min(anchor.fromRight ? maxX - anchor.dx : anchor.dx, maxX))
    const top = Math.max(0, Math.min(anchor.fromBottom ? maxY - anchor.dy : anchor.dy, maxY))
    host.style.setProperty('inset', `${top}px auto auto ${left}px`, 'important')
  }

  function place(left: number, top: number) {
    const maxX = Math.max(0, innerWidth - host.offsetWidth)
    const maxY = Math.max(0, innerHeight - host.offsetHeight)
    const x = Math.max(0, Math.min(left, maxX))
    const y = Math.max(0, Math.min(top, maxY))
    const fromRight = x > maxX / 2
    const fromBottom = y > maxY / 2
    anchor = { fromRight, dx: fromRight ? maxX - x : x, fromBottom, dy: fromBottom ? maxY - y : y }
    applyAnchor()
  }

  function applyLayout(layout?: Layout) {
    if (drag) return
    anchor = layout?.anchor
    const nextMinimized = layout?.minimized === true
    if (minimized && !nextMinimized) renderedPath = undefined
    minimized = nextMinimized
  }

  async function loadLayout() {
    if (!runtime()) return
    try {
      const saved = await chrome.storage.session.get(layoutKey)
      applyLayout(saved[layoutKey] as Layout | undefined)
    } catch {
      runtime()
    }
    layoutReady = true
  }

  function saveLayout() {
    if (!runtime()) return
    const layout: Layout = { anchor, minimized }
    void chrome.storage.session.set({ [layoutKey]: layout }).catch(() => { runtime() })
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
    img { width:48px;height:48px;aspect-ratio:1;object-fit:contain;image-rendering:pixelated; }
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
  const openCare = document.createElement('button')
  openCare.type = 'button'
  openCare.textContent = 'Open Penny'
  openCare.onclick = () => {
    void send({ openCare: true })
  }
  card.append(careIcon, heading, taskTitle, careTime, openCare)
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
    if (scope.pennyWidget?.dispose === dispose) delete scope.pennyWidget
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

  async function send(payload: { openCare?: boolean; action?: { type: 'FOG' | 'PAUSE' | 'RESUME' }; view?: Pick<WidgetState, 'step' | 'phaseEndsAt'> } = {}) {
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
    if (!runtime() || !layoutReady) return
    const visible = state && (state.phase === 'FOCUS' || state.phase === 'BUFFER_5M' ||
      state.phase === 'CARE_LOCK' || (state.phase === 'IDLE' && state.previewWidget))
    if (!state || !visible) {
      unmount()
      schedule(null)
      return
    }
    const paused = state.pausedAt !== undefined
    const now = state.pausedAt ?? Date.now()
    schedule(paused ? null : state.phaseEndsAt)
    const remaining = state.phaseEndsAt === null ? 0 : Math.max(0, state.phaseEndsAt - now)
    if (!paused && state.phaseEndsAt !== null && !remaining && syncedPhaseEnd !== state.phaseEndsAt) {
      syncedPhaseEnd = state.phaseEndsAt
      void requestState()
    }

    if (state.phase === 'CARE_LOCK') {
      host.remove()
      heading.textContent = paused ? 'Care Pause · Timer paused' : 'Care Pause'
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
      ? Math.max(0, state.focusEndsAt - now) : remaining
    const status = {
      IDLE: ['Idle preview', 'Demo preview', 0],
      FOCUS: ['Focus', 'Focus time remaining', state.path?.durationMs ?? state.minutes * 60_000],
      BUFFER_5M: state.checkpointRest ? (['Care break', 'Time until focus resumes', 3_000] as const) : (['5 more mins', 'Time remaining before Care Pause', 300_000] as const),
    } as const
    const [phaseLabel, timerLabel, duration] = status[state.phase as keyof typeof status]
    const label = paused ? 'Paused' : phaseLabel
    phase.textContent = duration && state.phaseEndsAt !== null
      ? minimized && !paused ? formatTime(displayRemaining) : `${label} · ${formatTime(displayRemaining)}`
      : label
    phase.setAttribute('aria-label', duration ? `${paused ? 'Paused. ' : ''}${timerLabel}: ${formatTime(displayRemaining)}` : label)
    const path = state.phase === 'FOCUS' ? state.path : undefined
    trackViewport.hidden = minimized || !path
    if (path && !minimized) renderPath(path, Math.min(1, Math.max(0, 1 - remaining / path.durationMs)))
    pause.hidden = minimized || !duration
    pause.textContent = paused ? 'Resume' : 'Pause'
    pause.setAttribute('aria-label', paused ? 'Resume timer' : 'Pause timer')
    fog.hidden = minimized || paused || state.phase !== 'FOCUS' || !state.brainFog
    toggle.textContent = minimized ? '+' : '−'
    toggle.setAttribute('aria-label', minimized ? 'Expand Penny' : 'Minimize Penny')
    toggle.setAttribute('aria-expanded', String(!minimized))
    applyAnchor()
  }

  toggle.onclick = () => {
    minimized = !minimized
    if (!minimized) renderedPath = undefined
    refresh()
    saveLayout()
  }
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

  pause.onclick = async () => {
    if (!state) return
    pause.disabled = true
    const reply = await send({
      action: { type: state.pausedAt === undefined ? 'PAUSE' : 'RESUME' },
      view: { step: state.step, phaseEndsAt: state.phaseEndsAt },
    })
    if (reply?.state) sync(reply.state)
    pause.disabled = false
  }

  grip.onpointerdown = event => {
    if (event.button !== 0) return
    const rect = host.getBoundingClientRect()
    drag = { pointer: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top }
    grip.setPointerCapture(event.pointerId)
    grip.setAttribute('aria-pressed', 'true')
  }
  grip.onpointermove = event => {
    if (drag?.pointer !== event.pointerId) return
    drag.moved = true
    place(event.clientX - drag.dx, event.clientY - drag.dy)
  }
  grip.onpointerup = event => {
    // Settle at the release point even if the last move event was dropped.
    if (drag?.pointer === event.pointerId && drag.moved) place(event.clientX - drag.dx, event.clientY - drag.dy)
  }
  grip.onlostpointercapture = () => {
    const moved = drag?.moved
    drag = undefined
    grip.removeAttribute('aria-pressed')
    if (moved) saveLayout()
  }
  grip.onkeydown = event => {
    const delta = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key]
    if (!delta) return
    event.preventDefault()
    const rect = host.getBoundingClientRect()
    place(rect.left + delta[0], rect.top + delta[1])
    saveLayout()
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
    if (!runtime() || area !== 'session') return
    if (changes[layoutKey]) {
      applyLayout(changes[layoutKey].newValue as Layout | undefined)
      refresh()
    }
    if (changes.pennyWidgetState) {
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
    if (runtime() && host.isConnected) applyAnchor()
  }, { signal })
  addEventListener('pagehide', event => { if (!event.persisted) dispose() }, { signal })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void loadLayout().then(requestState)
  }, { signal })
  // Chrome provides no reliable invalidation event to old content scripts. This
  // also checks idle tabs whose widget is currently offscreen.
  tick = window.setInterval(refresh, 1000)
  void loadLayout().then(requestState)
})()
