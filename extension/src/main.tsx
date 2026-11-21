import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import { defaultDomains, domainKey } from './blocker'
import { geminiDiagnostic, geminiKey, generateRecap, localRecap, missingGeminiKey, resolveGeminiKey, tagReflection } from './gemini'
import { ReflectionCard } from './ReflectionCard'
import type { ReflectionTag } from './reflection'
import { Verification } from './Verification'
import { advance, canFinish, durations, careTasks, taskNameLimit, thawMs, type Action, type CheckMethod, type Session } from './session'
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
        ? { step: state.step, phaseEndsAt: state.phaseEndsAt }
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

  const phaseEndsAt = saved?.phaseEndsAt
  useEffect(() => {
    if (phaseEndsAt == null) return
    const timer = window.setTimeout(() => void send(), Math.max(0, phaseEndsAt - Date.now()))
    return () => window.clearTimeout(timer)
  }, [phaseEndsAt])

  return { state, domains, now, busy, error, send }
}

function Penguin({ sliding = false }: { sliding?: boolean }) {
  return <div className={`penguin-scene ${sliding ? 'sliding' : ''}`} aria-hidden="true">
    <div className="floe" />
    <div className="penguin"><i /><b /><span /></div>
  </div>
}

function RecapNote({ state, apiKey, apiKeySource }: { state: Session; apiKey: string; apiKeySource: string }) {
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
      if (!controller.signal.aborted) setStatus(`${geminiDiagnostic(error, apiKeySource)} Your local recap is ready below.`)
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
  const [demoOpen, setDemoOpen] = useState(false)
  const [taskDraft, setTaskDraft] = useState('')
  const [pivot, setPivot] = useState('')
  const [check, setCheck] = useState<{ step: number; demo: boolean }>()
  const [storedKey, setStoredKey] = useState('')
  const { key: apiKey, source: apiKeySource } = resolveGeminiKey(storedKey)
  const [keyDraft, setKeyDraft] = useState('')
  const [keyStatus, setKeyStatus] = useState('')
  useEffect(() => {
    if (!state) return
    void chrome.storage.local.get(geminiKey).then(saved => setStoredKey(typeof saved[geminiKey] === 'string' ? saved[geminiKey] : '')).catch(() => setKeyStatus('Could not read Gemini settings. Penny will use the build key if configured.'))
  }, [Boolean(state)])

  async function saveKey(value: string) {
    try {
      await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
      if (value) await chrome.storage.local.set({ [geminiKey]: value })
      else await chrome.storage.local.remove(geminiKey)
      setStoredKey(value)
      setKeyDraft('')
      setKeyStatus(value ? 'Gemini key saved locally.' : 'Saved Gemini key removed.')
    } catch {
      setKeyStatus('The Gemini settings could not be saved.')
    }
  }
  const act = (action: Action) => () => void send(action)
  const button = (label: string, action: Action, style = '', disabled = false) =>
    <button type="button" className={style} disabled={busy || disabled} onClick={act(action)}>{label}</button>

  const remaining = state?.phaseEndsAt == null ? 0 : Math.max(0, state.phaseEndsAt - now)
  const tasks = careTasks(state)
  const taskName = taskDraft.trim()
  const duplicateTask = Boolean(taskName) && tasks.some(item => item.name.toLowerCase() === taskName.toLowerCase())
  const task = tasks.find(item => item.id === state?.queue[0])
  const canVerify = state?.phase === 'CARE_LOCK' && state.phaseEndsAt !== null
  const reflecting = state?.phase === 'FOCUS' && state.reflectionPending !== undefined
  const net = state ? state.earned - state.lost - state.spent : 0
  const thawChoices = state?.thawChoices
  async function saveReflection(note: string, tag?: ReflectionTag, cloud?: boolean) {
    const id = state?.reflectionPending
    if (id === undefined || !await send({ type: 'REFLECT', tag, note })) return
    if (cloud && apiKey && note && !tag) {
      try {
        const theme = await tagReflection(apiKey, note, AbortSignal.timeout(12_000))
        if (theme) await chrome.runtime.sendMessage({ channel: key, action: { type: 'REFINE', id, theme } })
      } catch (error) {
        setKeyStatus(`${geminiDiagnostic(error, apiKeySource)} The reflection was saved locally.`)
      }
    }
  }
  const verify = (method: CheckMethod) => send({ type: 'VERIFIED', method })
  const pivotTask = tasks.find(item => item.id === pivot && !state?.queue.includes(item.id))
  return <main className="shell mx-auto w-full">
    <header className="brand flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <img src="./igloo.png" width="32" height="32" alt="" />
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
      {!state && (error ? button('Try again', { type: initialAction() }) : <p>Opening your session…</p>)}
      {state?.phase === 'IDLE' && <>
        <div className="intro">
          <div><p className="eyebrow">Session setup {remaining > 0 && `· ${clock(remaining)}`}</p>
          <h1>Make time to focus.</h1>
          <p>Choose a study interval and a few care tasks.</p></div>
          <Penguin />
        </div>
        <fieldset>
          <legend>Study interval</legend>
          <div className="options duration-options">{durations.map(minutes =>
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
        {button('Start focusing', { type: 'START' }, 'primary', state.selected.length < 3)}
      </>}

      {reflecting && <ReflectionCard key={state.reflectionPending} busy={busy} cloudAvailable={Boolean(apiKey)}
        onSkip={act({ type: 'SKIP_REFLECTION' })} onSave={(note, tag, cloud) => void saveReflection(note, tag, cloud)} />}

      {state?.phase === 'FOCUS' && !reflecting && <div className="center">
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
        {state.phaseEndsAt !== null ? <>
          <p className="timer" aria-label="Thaw time remaining">{clock(remaining)}</p>
          <p>Finish before the ice thaws to earn {state.power ? '2 pennies' : 'a penny'}.</p>
          <div className="options justify-center care-actions">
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
        {state.rewardNote && <p>{state.rewardNote}</p>}
        {button('Continue', { type: 'SKIP' }, 'primary')}
      </div>}

      {state?.phase === 'BUFFER_5M' && <div className="center">
        <Penguin />
        <p className="eyebrow">{state.queue.length ? '5-Min Finish Buffer' : 'Five-minute buffer'}</p>
        <h1>{state.queue.length ? 'Wrap up what you’re doing.' : 'Take a breath.'}</h1>
        <p>Care Pause starts when the buffer ends.</p>
        <p className="timer" aria-label="Buffer time remaining">{clock(remaining)}</p>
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
        <RecapNote state={state} apiKey={apiKey} apiKeySource={apiKeySource} />
        {button('Start New Session', { type: 'NEW' }, 'primary')}
      </div>}

      {state && state.phase !== 'IDLE' && state.phase !== 'RECAP' && <div className="session-tools">
        {state.phase === 'CARE_LOCK' && button('Override · 5 pennies', { type: 'OVERRIDE' }, '', state.balance < 5)}
        {state.power && <span className="armed">2× reward ready</span>}
        {!state.power && !reflecting && state.phase !== 'REWARD_SLIDE' &&
          button('2× Power-Up · 5 pennies', { type: 'POWER' }, '', state.balance < 5)}
        {button('End session', { type: 'END' }, 'quiet')}
      </div>}
    </section>

    {state && <div className="settings">
      <details className="domain-settings">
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
      </details>
      <details className="domain-settings">
        <summary>Gemini settings</summary>
        <form onSubmit={event => { event.preventDefault(); if (keyDraft.trim()) void saveKey(keyDraft.trim()) }}>
          <label htmlFor="gemini-key">Gemini API key for local testing</label>
          <input id="gemini-key" type="password" autoComplete="off" value={keyDraft} onChange={event => setKeyDraft(event.target.value)} placeholder={storedKey ? 'Key saved' : 'Optional'} />
          <p>Penny checks the camera locally first. You choose when to send a frame or recap totals to Gemini.</p>
          <div className="options">
            <button disabled={!keyDraft.trim()}>Save key</button>
            {storedKey && <button type="button" onClick={() => void saveKey('')}>Remove key</button>}
          </div>
          <p>{apiKey ? `Credential source: ${apiKeySource}.` : missingGeminiKey}</p>
          {keyStatus && <p role="status">{keyStatus}</p>}
        </form>
      </details>
    </div>}

    {canVerify && task && check?.step === state.step &&
      <Verification key={state.step} task={task} time={clock(remaining)} lightingDemo={check.demo}
        apiKey={apiKey} apiKeySource={apiKeySource} onClose={() => setCheck(undefined)} onPass={verify} />}

    {state && <footer id="demo-tools" className="demo" hidden={!demoOpen}>
      <strong>Demo controls</strong>
      {state.phase === 'IDLE' && <label className="demo-widget-toggle">
        <input type="checkbox" checked={Boolean(state.previewWidget)} disabled={busy}
          onChange={event => void send({ type: 'PREVIEW_WIDGET', enabled: event.target.checked })} />
        Preview widget in Idle
      </label>}
      {button('Fast-Forward Timer', { type: 'SKIP' }, '', state.phaseEndsAt === null)}
      {button('Simulate blocked site', { type: 'BLOCKED' }, '', state.phase !== 'FOCUS')}
      {button('Finish buffer now', { type: 'SKIP_BUFFER' }, '', state.phase !== 'BUFFER_5M')}
      {button('Trigger Brain Fog', { type: 'DEMO_FOG' }, '', state.phase !== 'FOCUS')}
      {button('Simulate Thaw Expiry', { type: 'THAW_NOW' }, '', !canVerify)}
      {button('Verify Pass (Local)', { type: 'VERIFIED', method: 'local' }, '', !canVerify || task?.isCustom)}
      {button('Pass Verification (Gemini)', { type: 'VERIFIED', method: 'gemini', demo: true }, '', !canVerify)}
      {button('Reset to 100 Pennies', { type: 'RESET_BALANCE' })}
      <button disabled={busy || !canVerify} onClick={() => setCheck({ step: state.step, demo: true })}>
        Low Confidence / Lighting Fallback
      </button>
    </footer>}
  </main>
}

createRoot(document.getElementById('root')!).render(<App />)
