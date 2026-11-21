import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { geminiApiKey, geminiDiagnostic, generateRecap, localRecap } from './gemini'
import { CheckpointEditor } from './CheckpointEditor'
import { PixelScene } from './PixelScene'
import { Verification } from './Verification'
import { advance, canFinish, durations, maxSessionMinutes, scheduledCheckpoints, careTasks, taskNameLimit, thawMs, rewardMs, type Action, type CheckMethod, type Session } from './session'
import './styles.css'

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
      const view = action && action.type !== 'END' && action.type !== 'MINUTES' && state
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

  const phaseEndsAt = saved?.phaseEndsAt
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
  const { state, now, busy, error, send } = useSession()
  const [demoOpen, setDemoOpen] = useState(false)
  const [customMinutes, setCustomMinutes] = useState<string | null>(null)
  const [taskDraft, setTaskDraft] = useState('')
  const [pivot, setPivot] = useState('')
  const [check, setCheck] = useState<{ step: number; demo: boolean; scheduled?: boolean }>()
  const act = (action: Action) => () => void send(action)
  const button = (label: string, action: Action, style = '', disabled = false) =>
    <button type="button" className={style} disabled={busy || disabled} onClick={act(action)}>{label}</button>

  const remaining = state?.phaseEndsAt == null ? 0 : Math.max(0, state.phaseEndsAt - now)
  const focusRemaining = state?.focusEndsAt === undefined ? remaining : Math.max(0, state.focusEndsAt - now)
  const tasks = careTasks(state)
  const taskName = taskDraft.trim()
  const duplicateTask = Boolean(taskName) && tasks.some(item => item.name.toLowerCase() === taskName.toLowerCase())
  const task = tasks.find(item => item.id === state?.queue[0])
  const canVerify = state?.phase === 'CARE_LOCK' && state.phaseEndsAt !== null
  const scheduledStep = canVerify && state.checkpointResumeQueue ? state.step : undefined
  useEffect(() => {
    if (scheduledStep !== undefined) setCheck({ step: scheduledStep, demo: false, scheduled: true })
  }, [scheduledStep])
  const nextCheckpoint = state?.nextCheckpoint === undefined ? undefined : scheduledCheckpoints(state)[state.nextCheckpoint]
  const nextTask = tasks.find(item => item.id === nextCheckpoint?.task)
  const net = state ? state.earned - state.lost - state.spent : 0
  const thawChoices = state?.thawChoices
  const verify = (method: CheckMethod) => send({ type: 'VERIFIED', method })
  const pivotTask = tasks.find(item => item.id === pivot && !state?.queue.includes(item.id))
  return <main className="shell mx-auto w-full">
    <header className="brand flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <img className="brand-icon" src="./penny-32.png" width="32" height="32" alt="" />
        <div><strong>Penny</strong><p>A penny for your thoughts</p></div>
      </div>
      <div className="header-actions">
        {state && <div className="wallet" aria-label={`${state.balance} pennies`}><span aria-hidden="true">●</span> {state.balance} pennies</div>}
        {state && <button className="demo-toggle" aria-expanded={demoOpen} aria-controls="demo-tools"
          onClick={() => {
            if (demoOpen && state.previewWidget) void send({ type: 'PREVIEW_WIDGET', enabled: false })
            setDemoOpen(!demoOpen)
          }}>Demo</button>}
      </div>
    </header>

    <section className="panel">
      {error && <p role="alert" className="notice">{error}</p>}
      {!state && (error ? button('Try again', { type: 'SETUP' }) : <p>Opening your session…</p>)}
      {state?.phase === 'IDLE' && <>
        <div className="intro">
          <div><p className="eyebrow">Session setup {remaining > 0 && `· ${clock(remaining)}`}</p>
          <h1>Make time to focus.</h1>
          <p>Set your total study time and when to pause for care.</p></div>
        </div>
        <PixelScene scene="home" />
        <fieldset>
          <legend>Total Study Session Time</legend>
          <div className="duration-options">
            {durations.map(minutes => <button key={minutes} disabled={busy}
              aria-pressed={customMinutes === null && state.minutes === minutes} onClick={() => {
                setCustomMinutes(null)
                void send({ type: 'MINUTES', minutes })
              }}>{minutes / 60}hr</button>)}
            <label className="total-time-custom">
              <input aria-label="Custom total minutes" placeholder="Minutes" type="number"
                min={1} max={maxSessionMinutes} step={1}
                data-active={customMinutes !== null || !durations.some(minutes => minutes === state.minutes)}
                value={customMinutes ?? (durations.some(minutes => minutes === state.minutes) ? '' : state.minutes)}
                onChange={event => {
                  setCustomMinutes(event.currentTarget.value)
                  const minutes = event.currentTarget.valueAsNumber
                  if (Number.isInteger(minutes) && minutes >= 1 && minutes <= maxSessionMinutes) {
                    void send({ type: 'MINUTES', minutes })
                  }
                }}
                onBlur={event => {
                  const value = event.currentTarget.valueAsNumber
                  if (!Number.isFinite(value)) {
                    setCustomMinutes(null)
                  } else if (!Number.isInteger(value) || value < 1 || value > maxSessionMinutes) {
                    const minutes = Math.max(1, Math.min(maxSessionMinutes, Math.round(value)))
                    setCustomMinutes(String(minutes))
                    void send({ type: 'MINUTES', minutes })
                  }
                }} />
              <span>min</span>
            </label>
          </div>
          <small>Total for this session: {state.minutes} min</small>
        </fieldset>
        <label className="switch">
          <input type="checkbox" checked={state.brainFog} disabled={busy}
            onChange={event => void send({ type: 'BRAIN_FOG', enabled: event.target.checked })} />
          <span><strong>Brain Fog / Stuck</strong><small>Take an early care pause whenever you need one.</small></span>
        </label>
        <fieldset>
          <legend>Care tasks <small>Choose 3–5 · {state.selected.length} selected</small></legend>
          <div className="task-grid">{tasks.map(item => {
            const selected = state.selected.includes(item.id)
            return <div key={item.id} className="task-choice">
              <button disabled={busy || (!selected && state.selected.length >= 5)}
                aria-pressed={selected} onClick={act({ type: 'TASK', task: item.id })}>
                {!item.isCustom && <span aria-hidden="true">{item.icon} </span>}{item.name}
              </button>
              {item.isCustom && <button type="button" disabled={busy} className="remove-task"
                aria-label={`Remove ${item.name}`} onClick={act({ type: 'REMOVE_TASK', task: item.id })}>×</button>}
            </div>
          })}</div>
          <form className="custom-task" onSubmit={async event => {
            event.preventDefault()
            if (taskName && !duplicateTask && state.selected.length < 5 && await send({ type: 'ADD_TASK', name: taskName })) {
              setTaskDraft('')
            }
          }}>
            <label htmlFor="custom-task">Custom care task</label>
            <div>
              <input id="custom-task" value={taskDraft} maxLength={taskNameLimit} placeholder="Hold up a book"
                onChange={event => setTaskDraft(event.target.value)} />
              <button disabled={busy || !taskName || duplicateTask || state.selected.length >= 5}>Add</button>
            </div>
            {state.selected.length >= 5 ? <small>Deselect a task to add another.</small>
              : duplicateTask && <small>This task is already in your list.</small>}
          </form>
        </fieldset>
        <CheckpointEditor state={state} tasks={tasks} busy={busy}
          onChange={checkpoints => void send({ type: 'SAVE_CHECKPOINTS', checkpoints })}
          onNameTask={(minute, name) => void send({ type: 'NAME_CHECKPOINT_TASK', minute, name })} />
        {button('Start task', { type: 'START' }, 'primary', state.selected.length < 3)}
      </>}

      {state?.phase === 'FOCUS' && <div className="center">
        <PixelScene scene="focus" startedAt={state.focusStartedAt} progress={focusRemaining / (state.minutes * 60_000)} balance={state.balance} />
        <p className="eyebrow">{state.minutes}-minute study session</p><h1>One thing at a time.</h1>
        <p className="timer" aria-label="Focus time remaining">{clock(focusRemaining)}</p>
        <p>{clock(state.minutes * 60_000 - focusRemaining)} elapsed</p>
        {nextTask && <p>Next reminder: {nextTask.name} · {nextCheckpoint?.minute} mins in</p>}
        {state.brainFog && button('Brain Fog / Stuck', { type: 'FOG' }, 'primary')}
      </div>}

      {state?.phase === 'CARE_LOCK' && task && <div className="center">
        <PixelScene scene="care" />
        <p className="eyebrow">{state.checkpointResumeQueue ? 'Scheduled care reminder' : 'Care Pause'} · {state.queue.length} {state.queue.length === 1 ? 'task' : 'tasks'} left</p>
        <h1>{task.name}</h1>
        <div className="ice-wrap" style={{ '--ice': `${remaining / thawMs * 100}%` } as CSSProperties} aria-hidden="true">
          <div className="ice" /><span className="coin">1</span>
        </div>
        {state.phaseEndsAt !== null ? <>
          <p className="timer" aria-label="Thaw time remaining">{clock(remaining)}</p>
          <p>Finish before the ice thaws to earn a penny.</p>
          <div className="options justify-center care-actions">
            <button className="primary" disabled={busy} onClick={() => setCheck({ step: state.step, demo: false })}>
              Complete Care Task
            </button>
            {canFinish(state) && button('5 more mins', { type: 'FINISH_BUFFER' }, 'finish')}
          </div>
        </> : <>
          <p>The ice thawed. What feels right for you now?</p>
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

      {state?.phase === 'REWARD_SLIDE' && <div className="center">
        <p className="eyebrow">Care task complete</p>
        {state.rewardCheck === 'gemini' && !state.rewardDemo &&
          <PixelScene scene="reward" startedAt={(state.phaseEndsAt ?? now) - rewardMs} balance={state.balance} />}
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
        <PixelScene scene="break" pancake={(state.breaks ?? 0) > 1} />
        <p className="eyebrow">{state.checkpointRest ? 'Care break' : '5 more mins'}</p>
        <h1>{state.queue.length && !state.checkpointRest ? 'Wrap up what you’re doing.' : 'Take a breath.'}</h1>
        <p>{state.checkpointRest ? 'Focus resumes in a moment.' : 'Care Pause starts when these five minutes end.'}</p>
        <p className="timer" aria-label={state.checkpointRest ? 'Time until focus resumes' : 'Time remaining before Care Pause'}>{clock(remaining)}</p>
      </div>}

      {state?.phase === 'RECAP' && <div className="center">
        <div className="recap-igloo"><span className="recap-igloo-icon" aria-hidden="true" data-stash={state.balance === 0 ? 'empty' : state.balance < 100 ? 'small' : state.balance > 100 ? 'large' : 'full'}>
          <img src="./igloo.png" alt="" width="48" height="48" /><i />
        </span><strong>{state.balance} pennies in your stash</strong></div>
        <p className="eyebrow">Session recap</p><h1>That’s a wrap.</h1>
        <dl className="stats">
          <div><dt>Focus blocks completed</dt><dd>{state.focusBlocks ?? 0}</dd></div>
          <div><dt>Care tasks verified</dt><dd>{state.completed}</dd></div>
          <div><dt>Net pennies earned</dt><dd>{net > 0 ? `+${net}` : net}</dd></div>
        </dl>
        <div className="thaw-summary">
          <strong>Thaw choices</strong>
          {thawChoices && Object.values(thawChoices).some(Boolean) ? <ul>
            {Boolean(thawChoices.lose) && <li>Let go · {thawChoices.lose}</li>}
            {Boolean(thawChoices.redo) && <li>Redid · {thawChoices.redo}</li>}
            {Boolean(thawChoices.pivot) && <li>Pivoted · {thawChoices.pivot}</li>}
          </ul> : <p>None this session</p>}
        </div>
        <RecapNote state={state} apiKey={geminiApiKey} />
        {button('Start New Session', { type: 'NEW' }, 'primary')}
      </div>}

      {state && state.phase !== 'IDLE' && state.phase !== 'RECAP' && <div className="session-tools">
        {state.phase === 'CARE_LOCK' && button('Override · 5 pennies', { type: 'OVERRIDE' }, '', state.balance < 5)}
        {button('End session', { type: 'END' }, 'quiet')}
      </div>}
    </section>

    {canVerify && task && check?.step === state.step &&
      <Verification key={state.step} task={task} time={clock(remaining)} lightingDemo={check.demo}
        apiKey={geminiApiKey} waitForCamera={check.scheduled}
        onDefer={check.scheduled && canFinish(state) ? act({ type: 'FINISH_BUFFER' }) : undefined} onClose={() => setCheck(undefined)} onPass={verify} />}

    {state && <footer id="demo-tools" className="demo" hidden={!demoOpen}>
      <strong>Demo controls</strong>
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
      <button disabled={busy || !canVerify} onClick={() => setCheck({ step: state.step, demo: true })}>
        Low Confidence / Lighting Fallback
      </button>
    </footer>}
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
