import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { geminiApiKey, geminiDiagnostic, generateRecap, localRecap } from './gemini'
import { BlockBuilder } from './BlockBuilder'
import { PixelScene } from './PixelScene'
import { SessionTimeline } from './SessionTimeline'
import { Verification } from './Verification'
import { advance, canFinish, canPause, canStartBlocks, focusPath, scheduledCare, setupBlocks, careTasks, thawMs, photoRewardMs, type Action, type CheckMethod, type Session } from './session'
import './styles.css'

const flow = ['Block', 'Dive', 'Care', 'Catch'] as const
const phaseStep = { IDLE: 0, FOCUS: 1, CARE_LOCK: 2, BUFFER_5M: 2, REWARD_SLIDE: 3, RECAP: 3 } as const

const key = 'pennySession'

function clock(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function useSession() {
  const [saved, setSaved] = useState<Session>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(0)
  const [now, setNow] = useState(Date.now)

  const state = saved && advance(saved, now)

  async function send(action?: Action) {
    pending.current++
    setBusy(true)
    try {
      const view = action && action.type !== 'END' && action.type !== 'FULL_RESET' && state
        ? { step: state.step, phaseEndsAt: state.phaseEndsAt }
        : undefined
      const result = await chrome.runtime.sendMessage({ channel: key, action, view })
      if (!result?.state) throw new Error(result?.error)
      setSaved(result.state)
      setNow(Date.now())
      setError('')
      return true
    } catch (error) {
      setError(error instanceof Error && error.message ? error.message : 'Penny could not save your session.')
      return false
    } finally {
      if (!--pending.current) setBusy(false)
    }
  }

  useEffect(() => {
    const changed: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== 'local') return
      if (changes[key]?.newValue) setSaved(changes[key].newValue as Session)
    }
    chrome.storage.onChanged.addListener(changed)
    void send({ type: 'SETUP' })
    const timer = window.setInterval(() => setNow(Date.now()), 200)
    return () => {
      chrome.storage.onChanged.removeListener(changed)
      window.clearInterval(timer)
    }
  }, [])

  const phaseEndsAt = saved?.pausedAt === undefined ? saved?.phaseEndsAt : null
  useEffect(() => {
    if (phaseEndsAt == null) return
    const timer = window.setTimeout(() => void send(), Math.max(0, phaseEndsAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [phaseEndsAt])

  return { state, now, busy, error, send }
}

function RecapNote({ state, apiKey }: { state: Session; apiKey: string }) {
  const [text, setText] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [apiKey])

  async function summarize() {
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setStatus('')
    try {
      const recap = await generateRecap(apiKey, state, AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]))
      if (!controller.signal.aborted) setText(recap)
    } catch (error) {
      if (!controller.signal.aborted) setStatus(`${geminiDiagnostic(error, 'recap')} Your local recap is ready below.`)
    } finally {
      setBusy(false)
    }
  }

  return <div className="recap-note">
    {status && <p role="status">{status}</p>}
    <p>{text || localRecap(state)}</p>
    {apiKey && !text && <button disabled={busy} onClick={() => void summarize()}>
      {busy ? 'Summarizing…' : 'Summarize with Gemini'}
    </button>}
  </div>
}

function App() {
  const { state, now: wallClock, busy, error, send } = useSession()
  const paused = state?.pausedAt !== undefined
  const now = state?.pausedAt ?? wallClock
  const [demoOpen, setDemoOpen] = useState(false)
  const [pivot, setPivot] = useState('')
  const [check, setCheck] = useState<{ step: number; demo: boolean; scheduled?: boolean }>()
  const act = (action: Action) => () => void send(action)
  const button = (label: string, action: Action, style = '', disabled = false) =>
    <button type="button" className={style} disabled={busy || disabled} onClick={act(action)}>{label}</button>

  async function fullReset() {
    if (!await send({ type: 'FULL_RESET' })) return
    try { window.localStorage.clear() } catch (error) { console.error('Penny could not clear local storage.', error) }
    setCheck(undefined)
    setPivot('')
    setDemoOpen(false)
  }

  const remaining = state?.phaseEndsAt == null ? 0 : Math.max(0, state.phaseEndsAt - now)
  const focusRemaining = state?.focusEndsAt === undefined ? remaining : Math.max(0, state.focusEndsAt - now)
  const tasks = careTasks(state)
  const blocks = state ? setupBlocks(state) : []
  const path = state ? focusPath(state) : undefined
  const focusDurationMs = path?.durationMs ?? (state?.minutes ?? 1) * 60_000
  const segmentProgress = 1 - remaining / focusDurationMs
  const currentStep = state?.checkpointRest ? 3 : phaseStep[state?.phase ?? 'IDLE']
  const task = tasks.find(item => item.id === state?.queue[0])
  const canVerify = state?.phase === 'CARE_LOCK' && state.phaseEndsAt !== null && !paused
  const scheduledStep = canVerify && scheduledCare(state) ? state.step : undefined
  useEffect(() => {
    if (scheduledStep !== undefined) setCheck({ step: scheduledStep, demo: false, scheduled: true })
  }, [scheduledStep])
  const photoReward = state?.rewardCheck === 'gemini' && !state.rewardDemo
  const net = state ? state.earned - state.lost - state.spent : 0
  const thawChoices = state?.thawChoices
  const verify = (method: CheckMethod) => send({ type: 'VERIFIED', method })
  const pivotTask = tasks.find(item => item.id === pivot && !state?.queue.includes(item.id))
  return <main className="shell mx-auto w-full">
    <header className="brand flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <img className="brand-icon aspect-square object-contain" src="./penny-32.png" width="32" height="32" alt="" />
        <strong>Penny</strong>
      </div>
      <div className="header-actions">
        {state && state.phase !== 'FOCUS' && <div className="wallet" aria-label={`${state.balance} pennies`}><span aria-hidden="true">●</span> {state.balance} pennies</div>}
        {state && <button className="demo-toggle" aria-expanded={demoOpen} aria-controls="demo-tools"
          onClick={() => {
            if (demoOpen && state.previewWidget) void send({ type: 'PREVIEW_WIDGET', enabled: false })
            setDemoOpen(!demoOpen)
          }}>Demo</button>}
      </div>
    </header>

    <ol className="session-flow" aria-label="Session flow">
      {flow.map((step, index) => <li key={step} aria-current={index === currentStep ? 'step' : undefined}>
        <span aria-hidden="true">{index + 1}</span>{step}
      </li>)}
    </ol>
    <div className="session-layout">
      <section className="panel">
        {error && <p role="alert" className="notice">{error}</p>}
        {!state && (error ? button('Try again', { type: 'SETUP' }) : <p>Opening your session…</p>)}
        {state?.phase === 'IDLE' && <>
          <div className="section-heading">
            <h1>Set your block</h1>
            {remaining > 0 && <span className="chip" aria-label="Setup time remaining">{clock(remaining)}</span>}
          </div>
          <PixelScene scene="home" />
          <BlockBuilder key={state.setupStarted ? 'setup' : state.step} blocks={blocks} tasks={tasks} busy={busy} send={action => void send(action)} />
          {button('Start', { type: 'START' }, 'primary', !canStartBlocks(blocks))}
          {!canStartBlocks(blocks) && <small className="block-hint">One session + one task</small>}
        </>}

        {state?.phase === 'FOCUS' && <div className="focus-layout">
          {path && <SessionTimeline blocks={path.blocks} tasks={tasks} activeIndex={path.activeIndex}
            progress={segmentProgress} remaining={clock(focusRemaining)} />}
          <div className="center focus-main">
            <PixelScene scene={paused ? 'break' : 'focus'} startedAt={state.focusStartedAt} progress={1 - segmentProgress} />
            <h1>{paused ? 'Paused' : 'Deep work'}</h1>
            {path && <span className="chip">Block {path.activeIndex + 1}/{path.blocks.length}</span>}
            {!path && <p className="timer" aria-label="Focus time remaining">{clock(focusRemaining)}</p>}
            <div className="status-chips">
              <span className="chip">{clock(focusDurationMs - remaining)} elapsed</span>
            </div>
            {state.brainFog && !paused && button('Brain Fog / Stuck', { type: 'FOG' }, 'primary')}
          </div>
        </div>}

        {state?.phase === 'CARE_LOCK' && task && <div className="center">
          <PixelScene scene="care" />
          <p className="eyebrow">{paused ? 'Paused' : scheduledCare(state) ? 'Task block' : 'Care Pause'} · {state.queue.length} {state.queue.length === 1 ? 'task' : 'tasks'} left</p>
          <h1>{task.name}</h1>
          <div className="ice-wrap" style={{ '--ice': `${remaining / thawMs * 100}%` } as CSSProperties} aria-hidden="true">
            <div className="ice" /><span className="coin">1</span>
          </div>
          {state.phaseEndsAt !== null ? <>
            <p className="timer" aria-label="Thaw time remaining">{clock(remaining)}</p>
            {!paused && <div className="options justify-center care-actions">
              <button className="primary" disabled={busy} onClick={() => setCheck({ step: state.step, demo: false })}>
                Complete Care Task
              </button>
              {canFinish(state) && button('5 more mins', { type: 'FINISH_BUFFER' }, 'finish')}
            </div>}
          </> : <>
            <p>Ice thawed</p>
            <div className="options justify-center">
              {button(state.balance ? 'Lose 1 penny' : 'Skip task', { type: 'LOSE' })}
              {button('Redo task', { type: 'REDO' })}
            </div>
            <div className="options justify-center">
              <select aria-label="Choose a different care task" value={pivotTask?.id ?? ''} onChange={event => setPivot(event.target.value)}>
                <option value="">Choose another task</option>
                {tasks.filter(item => !state.queue.includes(item.id)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <button disabled={busy || !pivotTask} onClick={() => {
                if (pivotTask) void send({ type: 'PIVOT', task: pivotTask.id })
                setPivot('')
              }}>Pivot</button>
            </div>
          </>}
        </div>}

        {state?.phase === 'REWARD_SLIDE' && <div className={`center${photoReward ? ' reward-celebration' : ''}`}>
          {photoReward && <>
            <p className="reward-banner">Care complete!</p>
            <PixelScene scene="reward" startedAt={(state.phaseEndsAt ?? now) - photoRewardMs} balance={state.balance} />
          </>}
          <h1>+{state.reward} {state.reward === 1 ? 'penny' : 'pennies'}</h1>
          {state.rewardCheck && <p className="verification-source">
            {state.rewardDemo
              ? state.rewardCheck === 'gemini' ? 'Demo · Gemini pass simulated' : 'Demo · Local pass simulated'
              : state.rewardCheck === 'gemini'
                ? 'Verified by Gemini'
                : 'Quick Check-In · Self-reported'}
          </p>}
          {state.rewardNote && <p>{state.rewardNote}</p>}
          {button('Continue', { type: 'SKIP' }, 'primary')}
        </div>}

        {state?.phase === 'BUFFER_5M' && <div className="center">
          <PixelScene scene="break" pancake={state.checkpointRest || (state.breaks ?? 0) > 1} />
          <h1>{paused ? 'Paused' : state.checkpointRest ? 'Care break' : '5 more mins'}</h1>
          <p className="timer" aria-label={state.checkpointRest ? 'Time until focus resumes' : 'Time remaining before Care Pause'}>{clock(remaining)}</p>
        </div>}

        {state?.phase === 'RECAP' && <div className="center">
          <div className="recap-igloo"><span className="recap-igloo-icon" aria-hidden="true" data-stash={state.balance === 0 ? 'empty' : state.balance < 100 ? 'small' : state.balance > 100 ? 'large' : 'full'}>
            <img src="./igloo.png" alt="" width="48" height="48" /><i />
          </span><strong>{state.balance} pennies in your stash</strong></div>
          <h1>Session recap</h1>
          <dl className="stats">
            <div><dt>Focus blocks</dt><dd>{state.focusBlocks ?? 0}</dd></div>
            <div><dt>Care tasks</dt><dd>{state.completed}</dd></div>
            <div><dt>Net pennies</dt><dd>{net > 0 ? `+${net}` : net}</dd></div>
          </dl>
          <div className="thaw-summary">
            <strong>Thaw choices</strong>
            {thawChoices && Object.values(thawChoices).some(Boolean) ? <ul>
              {Boolean(thawChoices.lose) && <li>Let go · {thawChoices.lose}</li>}
              {Boolean(thawChoices.redo) && <li>Redid · {thawChoices.redo}</li>}
              {Boolean(thawChoices.pivot) && <li>Pivoted · {thawChoices.pivot}</li>}
            </ul> : <p>None</p>}
          </div>
          <RecapNote state={state} apiKey={geminiApiKey} />
          {button('Start New Session', { type: 'NEW' }, 'primary')}
        </div>}

        {state && state.phase !== 'IDLE' && state.phase !== 'RECAP' && <div className="session-tools">
          {paused ? button('Resume timer', { type: 'RESUME' })
            : canPause(state) && button('Pause timer', { type: 'PAUSE' })}
          {state.phase === 'CARE_LOCK' && button('Override · 5 pennies', { type: 'OVERRIDE' }, '', state.balance < 5)}
          {button('End session', { type: 'END' }, 'quiet')}
        </div>}
      </section>

      {state && <aside id="demo-tools" className="demo" aria-labelledby="demo-title" hidden={!demoOpen}>
        <strong id="demo-title">Demo controls</strong>
        {state.phase === 'IDLE' && <label className="demo-widget-toggle">
          <input type="checkbox" checked={Boolean(state.previewWidget)} disabled={busy}
            onChange={event => void send({ type: 'PREVIEW_WIDGET', enabled: event.target.checked })} />
          Preview widget in Idle
        </label>}
        {button('Fast-Forward Timer', { type: 'SKIP' }, '', state.phaseEndsAt === null)}
        {button('End 5 more mins now', { type: 'SKIP_BUFFER' }, '', state.phase !== 'BUFFER_5M' || state.checkpointRest)}
        {button('Trigger Brain Fog', { type: 'DEMO_FOG' }, '', state.phase !== 'FOCUS')}
        {button('Simulate Thaw Expiry', { type: 'THAW_NOW' }, '', !canVerify)}
        {button('Verify Pass (Local)', { type: 'VERIFIED', method: 'local', demo: true }, '', !canVerify || task?.isCustom)}
        {button('Pass Verification (Gemini)', { type: 'VERIFIED', method: 'gemini', demo: true }, '', !canVerify)}
        {button('Reset to 100 Pennies', { type: 'RESET_BALANCE' })}
        <button type="button" disabled={busy} onClick={() => void fullReset()}>Full Reset</button>
        <button disabled={busy || !canVerify} onClick={() => setCheck({ step: state.step, demo: true })}>
          Low Confidence / Lighting Fallback
        </button>
      </aside>}
    </div>

    {canVerify && task && check?.step === state.step &&
      <Verification key={state.step} task={task} time={clock(remaining)} lightingDemo={check.demo}
        apiKey={geminiApiKey} waitForCamera={check.scheduled}
        onDefer={check.scheduled && canFinish(state) ? act({ type: 'FINISH_BUFFER' }) : undefined} onPause={act({ type: 'PAUSE' })} onClose={() => setCheck(undefined)} onPass={verify} />}
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
