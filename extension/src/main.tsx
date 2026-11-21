import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { defaultDomains, domainKey } from './blocker'
import { geminiKey, generateRecap, localRecap } from './gemini'
import { Verification } from './Verification'
import { advance, canFinish, durations, tasks, thawMs, type Action, type CheckMethod, type Session } from './session'
import './styles.css'

const key = 'pennySession'

function initialAction() {
  return new URLSearchParams(location.search).has('pause') ? 'BLOCKED' : 'SETUP'
}

function clock(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function useSession() {
  const [saved, setSaved] = useState<Session>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [domains, setDomains] = useState(defaultDomains)

  const state = saved && advance(saved, now)

  async function send(action?: Action, domainInput?: string) {
    setBusy(true)
    try {
      const view = action && action.type !== 'END' && state
        ? { step: state.step, deadline: state.deadline }
        : undefined
      const result = await chrome.runtime.sendMessage({ channel: key, action, view, domainInput })
      if (!result?.state) throw new Error(result?.error)
      setSaved(result.state)
      setDomains(result.domains)
      if (action?.type === 'BLOCKED' && location.search) history.replaceState(null, '', location.pathname)
      setNow(Date.now())
      setError('')
      return true
    } catch (error) {
      setError(error instanceof Error && error.message ? error.message : 'Penny could not save your session.')
      return false
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    const changed: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== 'local') return
      if (changes[key]?.newValue) setSaved(changes[key].newValue as Session)
      if (changes[domainKey]) setDomains((changes[domainKey].newValue as string[] | undefined) ?? defaultDomains)
    }
    chrome.storage.onChanged.addListener(changed)
    void send({ type: initialAction() })
    const timer = window.setInterval(() => setNow(Date.now()), 200)
    return () => {
      chrome.storage.onChanged.removeListener(changed)
      window.clearInterval(timer)
    }
  }, [])

  const deadline = saved?.deadline
  useEffect(() => {
    if (deadline == null) return
    const timer = window.setTimeout(() => void send(), Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [deadline])

  return { state, domains, now, busy, error, send }
}

function Penguin({ sliding = false }: { sliding?: boolean }) {
  return <div className={`penguin-scene ${sliding ? 'sliding' : ''}`} aria-hidden="true">
    <div className="floe" />
    <div className="penguin"><i /><b /><span /></div>
  </div>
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
    } catch {
      if (!controller.signal.aborted) setStatus('Gemini is unavailable. Your local recap is ready below.')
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
  const { state, domains, now, busy, error, send } = useSession()
  const [domainDraft, setDomainDraft] = useState<string | null>(null)
  const [pivot, setPivot] = useState('')
  const [check, setCheck] = useState<{ step: number; demo: boolean }>()
  const [apiKey, setApiKey] = useState('')
  const [keyDraft, setKeyDraft] = useState('')
  const [keyStatus, setKeyStatus] = useState('')
  useEffect(() => {
    if (!state) return
    void chrome.storage.local.get(geminiKey).then(saved => setApiKey(typeof saved[geminiKey] === 'string' ? saved[geminiKey] : '')).catch(() => {})
  }, [Boolean(state)])

  async function saveKey(value: string) {
    try {
      await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
      if (value) await chrome.storage.local.set({ [geminiKey]: value })
      else await chrome.storage.local.remove(geminiKey)
      setApiKey(value)
      setKeyDraft('')
      setKeyStatus(value ? 'Gemini key saved locally.' : 'Gemini key removed.')
    } catch {
      setKeyStatus('The Gemini settings could not be saved.')
    }
  }
  const act = (action: Action) => () => void send(action)
  const button = (label: string, action: Action, style = '', disabled = false) =>
    <button type="button" className={style} disabled={busy || disabled} onClick={act(action)}>{label}</button>

  const remaining = state?.deadline == null ? 0 : Math.max(0, state.deadline - now)
  const task = tasks.find(item => item.id === state?.queue[0])
  const canVerify = state?.phase === 'CARE_LOCK' && state.deadline !== null
  const verify = (method: CheckMethod) => send({ type: 'VERIFIED', method })
  const pivotTask = tasks.find(item => item.id === pivot && !state?.queue.includes(item.id))
  return <main className="shell mx-auto w-full">
    <header className="brand flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <img src="./igloo.png" width="32" height="32" alt="" />
        <div><strong>Penny</strong><p>A penny for your thoughts</p></div>
      </div>
      {state && <div className="wallet" aria-label={`${state.balance} pennies`}><span aria-hidden="true">●</span> {state.balance} pennies</div>}
    </header>

    <section className="panel">
      {error && <p role="alert" className="notice">{error}</p>}
      {!state && (error ? button('Try again', { type: initialAction() }) : <p>Opening your session…</p>)}
      {state?.phase === 'IDLE' && <>
        <div className="intro">
          <div><p className="eyebrow">Session setup {remaining > 0 && `· ${clock(remaining)}`}</p>
          <h1>Make time to focus.</h1>
          <p>Choose a study interval and a few small ways to care for yourself. Start when you’re ready.</p></div>
          <Penguin />
        </div>
        <fieldset>
          <legend>Study interval</legend>
          <div className="options">{durations.map(minutes =>
            <button key={minutes} disabled={busy} aria-pressed={state.minutes === minutes}
              onClick={act({ type: 'MINUTES', minutes })}>{minutes} min</button>)}</div>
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
            return <button key={item.id} disabled={busy || (!selected && state.selected.length >= 5)}
              aria-pressed={selected} onClick={act({ type: 'TASK', task: item.id })}>
              <span aria-hidden="true">{item.icon}</span> {item.name}
            </button>
          })}</div>
        </fieldset>
        {button('Start focusing', { type: 'START' }, 'primary', state.selected.length < 3)}
      </>}

      {state?.phase === 'FOCUS' && <div className="center">
        <Penguin />
        <p className="eyebrow">Focus interval</p><h1>One thing at a time.</h1>
        <p className="timer" aria-label="Focus time remaining">{clock(remaining)}</p>
        {state.brainFog && button('Brain Fog / Stuck', { type: 'FOG' }, 'primary')}
      </div>}

      {state?.phase === 'CARE_LOCK' && task && <div className="center">
        <Penguin />
        <p className="eyebrow">Care Pause · {state.queue.length} {state.queue.length === 1 ? 'task' : 'tasks'} left</p>
        <h1>{task.name}</h1>
        <div className="ice-wrap" style={{ '--ice': `${remaining / thawMs * 100}%` } as CSSProperties} aria-hidden="true">
          <div className="ice" /><span className="coin">1</span>
        </div>
        {state.deadline !== null ? <>
          <p className="timer" aria-label="Thaw time remaining">{clock(remaining)}</p>
          <p>Finish before the ice thaws to earn {state.power ? '2 pennies' : 'a penny'}.</p>
          <div className="options justify-center">
            <button className="primary" disabled={busy} onClick={() => setCheck({ step: state.step, demo: false })}>
              Complete Care Task
            </button>
            {canFinish(state) && button('5-Min Finish Buffer', { type: 'FINISH_BUFFER' }, 'finish')}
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
        <div className="reward-scene">
          <div className="reward-ice" aria-hidden="true" />
          <Penguin sliding />
        </div>
        <h1>+{state.reward} {state.reward === 1 ? 'penny' : 'pennies'}</h1>
        {button('Continue', { type: 'SKIP' }, 'primary')}
      </div>}

      {state?.phase === 'BUFFER_5M' && <div className="center">
        <Penguin />
        <p className="eyebrow">{state.queue.length ? '5-Min Finish Buffer' : 'Five-minute buffer'}</p>
        <h1>{state.queue.length ? 'Wrap up what you’re doing.' : 'Take a breath.'}</h1>
        <p>{state.queue.length ? 'Care Pause starts when the buffer ends.' : 'Focus resumes when the buffer ends.'}</p>
        <p className="timer" aria-label="Buffer time remaining">{clock(remaining)}</p>
      </div>}

      {state?.phase === 'RECAP' && <div className="center">
        <Penguin />
        <p className="eyebrow">Session recap</p><h1>That’s a wrap.</h1>
        <dl className="stats">
          <div><dt>Tasks done</dt><dd>{state.completed}</dd></div>
          <div><dt>Pennies earned</dt><dd>{state.earned}</dd></div>
          <div><dt>Pennies lost</dt><dd>{state.lost}</dd></div>
          <div><dt>Pennies spent</dt><dd>{state.spent}</dd></div>
        </dl>
        <RecapNote state={state} apiKey={apiKey} />
        {button('Set up another session', { type: 'NEW' }, 'primary')}
      </div>}

      {state && state.phase !== 'IDLE' && state.phase !== 'RECAP' && <div className="session-tools">
        {state.phase === 'CARE_LOCK' && button('Override · 5 pennies', { type: 'OVERRIDE' }, '', state.balance < 5)}
        {state.power && <span className="armed">2× reward ready</span>}
        {!state.power && state.phase !== 'REWARD_SLIDE' &&
          button('2× Power-Up · 5 pennies', { type: 'POWER' }, '', state.balance < 5)}
        {button('End session', { type: 'END' }, 'quiet')}
      </div>}
    </section>

    {state && <details className="domain-settings">
      <summary>Distracting domains</summary>
      <form onSubmit={async event => {
        event.preventDefault()
        if (domainDraft !== null && await send(undefined, domainDraft)) setDomainDraft(null)
      }}>
        <label htmlFor="domains">One domain per line. Subdomains are included.</label>
        <textarea id="domains" rows={4} value={domainDraft ?? domains.join('\n')}
          onChange={event => setDomainDraft(event.target.value)} />
        <button disabled={busy || domainDraft === null}>Save domains</button>
      </form>
    </details>}

    {state && <details className="domain-settings">
      <summary>Gemini settings</summary>
      <form onSubmit={event => { event.preventDefault(); if (keyDraft.trim()) void saveKey(keyDraft.trim()) }}>
        <label htmlFor="gemini-key">Gemini API key for local testing</label>
        <input id="gemini-key" type="password" autoComplete="off" value={keyDraft} onChange={event => setKeyDraft(event.target.value)} placeholder={apiKey ? 'Key saved' : 'Optional'} />
        <p>Penny checks the camera locally first. You choose when to send a frame or recap totals to Gemini.</p>
        <div className="options">
          <button disabled={!keyDraft.trim()}>Save key</button>
          {apiKey && <button type="button" onClick={() => void saveKey('')}>Remove key</button>}
        </div>
        {keyStatus && <p role="status">{keyStatus}</p>}
      </form>
    </details>}

    {canVerify && task && check?.step === state.step &&
      <Verification key={state.step} task={task.name} time={clock(remaining)} lightingDemo={check.demo}
        apiKey={apiKey} onClose={() => setCheck(undefined)} onPass={verify} />}

    {state && <footer className="demo flex flex-wrap items-center gap-2">
      <strong>Demo Mode</strong>
      {button('Fast-forward timer', { type: 'SKIP' }, '', state.deadline === null)}
      {button('Simulate blocked site', { type: 'BLOCKED' }, '', state.phase !== 'FOCUS')}
      {button('Finish buffer now', { type: 'SKIP_BUFFER' }, '', state.phase !== 'BUFFER_5M')}
      {button('Brain Fog / Stuck', { type: 'FOG' }, '', state.phase !== 'FOCUS' || !state.brainFog)}
      {button('Verify Pass (Local)', { type: 'VERIFIED', method: 'local' }, '', !canVerify)}
      {button('Verify Pass (Gemini)', { type: 'VERIFIED', method: 'gemini' }, '', !canVerify)}
      <button disabled={busy || !canVerify} onClick={() => setCheck({ step: state.step, demo: true })}>
        Low Confidence / Lighting Fallback
      </button>
    </footer>}
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
