const presets = [
  { id: 'water', name: 'Drink water', icon: '💧' },
  { id: 'stretch', name: 'Stretch', icon: '🙆' },
  { id: 'outside', name: 'Step outside', icon: '🌲' },
  { id: 'teeth', name: 'Brush teeth', icon: '🪥' },
  { id: 'eyes', name: 'Rest your eyes', icon: '🌙' },
  { id: 'walk', name: 'Take a short walk', icon: '👣' },
] as const

type CustomTask = { id: `custom:${string}`; name: string; isCustom: true }
export type CareTask = (typeof presets[number] & { isCustom: false }) | CustomTask
type Task = CareTask['id']
export const taskNameLimit = 80
const presetTasks = presets.map(task => ({ ...task, isCustom: false as const }))

export function careTasks(state?: Pick<Session, 'customTasks'>): CareTask[] {
  return [...presetTasks, ...(state?.customTasks ?? [])]
}
export type Phase = 'IDLE' | 'FOCUS' | 'CARE_LOCK' | 'BUFFER_5M' | 'REWARD_SLIDE' | 'RECAP'
export const durations = [60, 120, 180] as const
export const maxSessionMinutes = 480
const minuteMs = 60_000
export interface Checkpoint { minute: number; task: Task }

export function defaultCheckpoints(minutes: number): Checkpoint[] {
  if (minutes <= 1) return []
  const offsets = minutes < 30
    ? [Math.floor(minutes / 2)]
    : Array.from({ length: Math.floor((minutes - 1) / 15) }, (_, index) => (index + 1) * 15)
  const suggestions = ['eyes', 'stretch', 'outside'] as const
  return offsets.map((minute, index) => ({ minute, task: suggestions[index % suggestions.length] }))
}

export function scheduledCheckpoints(state: Pick<Session, 'minutes' | 'checkpoints'>) {
  if (!state.checkpoints) return defaultCheckpoints(state.minutes)
  const keep = state.checkpoints.filter(item => item.minute < state.minutes)
  const overflow = state.checkpoints.filter(item => item.minute >= state.minutes)
  if (!overflow.length) return keep
  const occupied = new Set(keep.map(item => item.minute))
  const slots: number[] = []
  for (let minute = state.minutes - 1; minute >= 1 && slots.length < overflow.length; minute--) {
    if (!occupied.has(minute)) slots.push(minute)
  }
  slots.reverse()
  return [...keep, ...slots.map((minute, index) => ({ ...overflow[index], minute }))]
    .sort((a, b) => a.minute - b.minute)
}

export const setupMs = 20_000
export const thawMs = 60_000
const bufferMs = 300_000
export const rewardMs = 3_000

export interface Session {
  phase: Phase
  step: number
  phaseEndsAt: number | null
  finishUsed?: boolean
  checkpoints?: Checkpoint[]
  nextCheckpoint?: number
  checkpointResumeQueue?: Task[]
  checkpointRest?: boolean
  focusEndsAt?: number
  setupStarted: boolean
  minutes: number
  brainFog: boolean
  customTasks?: CustomTask[]
  selected: Task[]
  queue: Task[]
  balance: number
  completed: number
  earned: number
  lost: number
  spent: number
  reward: number
  rewardNote?: string
  rewardCheck?: CheckMethod
  rewardDemo?: boolean
  previewWidget?: boolean
  focusRemaining?: number
  focusStartedAt?: number
  breaks?: number
  focusBlocks?: number
  thawChoices?: Partial<Record<'lose' | 'redo' | 'pivot', number>>
}

export type WidgetState = Pick<Session, 'phase' | 'phaseEndsAt' | 'focusEndsAt' | 'checkpointRest' | 'minutes' | 'balance' | 'brainFog' | 'step' | 'previewWidget'> & { task?: string }

export type CheckMethod = 'local' | 'gemini' | 'quick'
export type Action =
  | { type: 'NAME_CHECKPOINT_TASK'; minute: number; name: string }
  | { type: 'SAVE_CHECKPOINTS'; checkpoints: Checkpoint[] }
  | { type: 'VERIFIED'; method: CheckMethod; demo?: boolean }
  | { type: 'ADD_TASK'; name: string }
  | { type: 'REMOVE_TASK'; task: Task }
  | { type: 'SETUP' | 'START' | 'FOG' | 'LOSE' | 'REDO' | 'OVERRIDE' | 'END' | 'NEW' | 'SKIP' | 'FINISH_BUFFER' | 'SKIP_BUFFER' | 'DEMO_FOG' | 'THAW_NOW' | 'RESET_BALANCE' }
  | { type: 'MINUTES'; minutes: number }
  | { type: 'BRAIN_FOG' | 'PREVIEW_WIDGET'; enabled: boolean }
  | { type: 'TASK' | 'PIVOT'; task: Task }

export const initial: Session = {
  phase: 'IDLE', step: 0, phaseEndsAt: null, setupStarted: false, minutes: 60, brainFog: true,
  selected: ['water', 'stretch', 'outside'], queue: [], balance: 100,
  completed: 0, earned: 0, lost: 0, spent: 0, reward: 0,
}

function enter(state: Session, phase: Phase, phaseEndsAt: number | null): Session {
  return { ...state, phase, phaseEndsAt, step: state.step + 1 }
}

function focus(state: Session, now: number) {
  const total = state.minutes * minuteMs
  const remaining = state.focusRemaining ?? total
  const focusEndsAt = now + remaining
  const checkpoint = state.nextCheckpoint === undefined ? undefined : scheduledCheckpoints(state)[state.nextCheckpoint]
  const phaseEndsAt = checkpoint
    ? Math.max(now, focusEndsAt - (total - checkpoint.minute * minuteMs))
    : focusEndsAt
  return enter({ ...state, focusStartedAt: now, focusEndsAt, checkpointRest: undefined }, 'FOCUS', phaseEndsAt)
}

function finishFocus(state: Session, at: number, now: number) {
  const index = state.nextCheckpoint ?? 0
  const checkpoint = state.nextCheckpoint === undefined ? undefined : scheduledCheckpoints(state)[index]
  if (checkpoint) {
    return care({
      ...state, nextCheckpoint: index + 1, checkpointResumeQueue: state.queue,
      queue: [checkpoint.task],
    }, now >= at + thawMs ? now : at, (state.minutes - checkpoint.minute) * minuteMs)
  }
  return recap({ ...state, focusBlocks: (state.focusBlocks ?? 0) + 1 })
}

function finishCheckpoint(state: Session, now: number, rested = false) {
  const queue = state.checkpointResumeQueue ?? []
  const resumed = { ...state, queue, checkpointResumeQueue: undefined }
  if (rested && (state.breaks ?? 0) > 1) {
    return enter({ ...resumed, checkpointRest: true }, 'BUFFER_5M', now + 3_000)
  }
  return focus(resumed, now)
}

function care(state: Session, now: number, focusRemaining: number) {
  return enter({
    ...state, finishUsed: false, breaks: (state.breaks ?? 0) + 1,
    focusRemaining,
    queue: state.queue.length ? state.queue : [...state.selected],
  }, 'CARE_LOCK', now + thawMs)
}

function recap(state: Session) {
  return enter({ ...state, queue: [], checkpointResumeQueue: undefined, checkpointRest: undefined }, 'RECAP', null)
}

function recordThaw(state: Session, choice: 'lose' | 'redo' | 'pivot') {
  return { ...state, thawChoices: { ...state.thawChoices, [choice]: (state.thawChoices?.[choice] ?? 0) + 1 } }
}

function buffer(state: Session, now: number) {
  return enter({ ...state, queue: [] }, 'BUFFER_5M', now + bufferMs)
}

function nextTask(state: Session, now: number) {
  if (state.checkpointResumeQueue) return finishCheckpoint(state, now)
  const queue = state.queue.slice(1)
  return queue.length
    ? enter({ ...state, queue }, 'CARE_LOCK', now + thawMs)
    : state.focusRemaining === 0 ? recap(state) : buffer(state, now)
}

function override(state: Session, now: number) {
  const spent = { ...state, balance: state.balance - 5, spent: state.spent + 5 }
  if (state.checkpointResumeQueue) return finishCheckpoint(spent, now)
  return state.focusRemaining === 0 ? recap(spent) : buffer(spent, now)
}

export function advance(state: Session, now: number): Session {
  while (state.phaseEndsAt !== null && state.phaseEndsAt <= now) {
    const at = state.phaseEndsAt
    switch (state.phase) {
      case 'IDLE':
      case 'CARE_LOCK':
      case 'RECAP':
        return enter(state.phase === 'CARE_LOCK' ? { ...state, finishUsed: true } : state, state.phase, null)
      case 'FOCUS':
        state = finishFocus(state, at, now)
        break
      case 'REWARD_SLIDE':
        state = state.checkpointResumeQueue ? finishCheckpoint(state, at, true) : state.focusRemaining === 0
          ? recap(state)
          : focus({ ...state, queue: state.queue.slice(1) }, at)
        break
      case 'BUFFER_5M':
        state = state.checkpointRest ? focus(state, at)
          : enter({ ...state, queue: state.queue.length ? state.queue : [...state.selected] }, 'CARE_LOCK',
            (state.checkpointResumeQueue && now >= at + thawMs ? now : at) + thawMs)
        break
    }
  }
  return state
}

export function canFinish(state: Session) {
  return state.phase === 'CARE_LOCK' && state.phaseEndsAt !== null &&
    !state.finishUsed
}

export function reduce(saved: Session, action: Action, now: number): Session {
  const state = advance(saved, now)
  // A command from a timed-out view cannot act on the newly entered screen.
  if (saved !== state && action.type !== 'END') return state
  switch (action.type) {
    case 'SETUP':
      return state.phase === 'IDLE' && !state.setupStarted
        ? { ...state, setupStarted: true, phaseEndsAt: now + setupMs } : state
    case 'MINUTES':
      return state.phase === 'IDLE' && Number.isInteger(action.minutes) && action.minutes >= 1 && action.minutes <= maxSessionMinutes
        ? { ...state, minutes: action.minutes } : state
    case 'NAME_CHECKPOINT_TASK': {
      if (state.phase !== 'IDLE' || typeof action.name !== 'string') return state
      const checkpoints = scheduledCheckpoints(state)
      const name = action.name.trim()
      if (!name || name.length > taskNameLimit || /[\r\n]/.test(name) ||
          !checkpoints.some(item => item.minute === action.minute)) return state
      const existing = careTasks(state).find(task => task.name.toLowerCase() === name.toLowerCase())
      const custom: CustomTask = { id: `custom:${name.toLowerCase()}`, name, isCustom: true }
      return {
        ...state,
        customTasks: existing ? state.customTasks : [...(state.customTasks ?? []), custom],
        checkpoints: checkpoints.map(item => item.minute === action.minute ? { ...item, task: existing?.id ?? custom.id } : item),
      }
    }
    case 'SAVE_CHECKPOINTS': {
      if (state.phase !== 'IDLE' || !Array.isArray(action.checkpoints) || state.minutes <= 1) return state
      const checkpoints: Checkpoint[] = []
      for (const checkpoint of action.checkpoints) {
        if (!checkpoint || !Number.isFinite(checkpoint.minute) || !careTasks(state).some(task => task.id === checkpoint.task)) return state
        const minute = Math.max(1, Math.min(state.minutes - 1, Math.round(checkpoint.minute)))
        if (checkpoints.some(item => item.minute === minute)) return state
        checkpoints.push({ minute, task: checkpoint.task })
      }
      return { ...state, checkpoints: checkpoints.sort((a, b) => a.minute - b.minute) }
    }
    case 'BRAIN_FOG':
      return state.phase === 'IDLE' ? { ...state, brainFog: action.enabled } : state
    case 'ADD_TASK': {
      if (state.phase !== 'IDLE' || state.selected.length >= 5 || typeof action.name !== 'string') return state
      const name = action.name.trim()
      if (!name || name.length > taskNameLimit || /[\r\n]/.test(name)) return state
      if (careTasks(state).some(task => task.name.toLowerCase() === name.toLowerCase())) return state
      const task: CustomTask = { id: `custom:${name.toLowerCase()}`, name, isCustom: true }
      return { ...state, customTasks: [...(state.customTasks ?? []), task], selected: [...state.selected, task.id] }
    }
    case 'REMOVE_TASK':
      return state.phase === 'IDLE' && state.customTasks?.some(task => task.id === action.task)
        ? { ...state, customTasks: state.customTasks.filter(task => task.id !== action.task), selected: state.selected.filter(id => id !== action.task),
            checkpoints: state.checkpoints?.map(item => item.task === action.task ? { ...item, task: 'eyes' } : item) }
        : state
    case 'TASK':
      if (state.phase !== 'IDLE' || !careTasks(state).some(task => task.id === action.task)) return state
      return state.selected.includes(action.task)
        ? { ...state, selected: state.selected.filter(task => task !== action.task) }
        : state.selected.length < 5 ? { ...state, selected: [...state.selected, action.task] } : state
    case 'PREVIEW_WIDGET':
      return typeof action.enabled === 'boolean' && (!action.enabled || state.phase === 'IDLE')
        ? { ...state, previewWidget: action.enabled, step: state.step + 1 } : state
    case 'START':
      return state.phase === 'IDLE' && state.selected.length >= 3 && state.selected.length <= 5
        ? focus({ ...state, previewWidget: false, nextCheckpoint: 0 }, now) : state
    case 'FOG':
      return state.phase === 'FOCUS' && state.brainFog ? care(state, now, (state.focusEndsAt ?? state.phaseEndsAt ?? now) - now) : state
    case 'FINISH_BUFFER':
      return canFinish(state) ? enter({ ...state, finishUsed: true }, 'BUFFER_5M', now + bufferMs) : state
    case 'SKIP_BUFFER':
      return state.phase === 'BUFFER_5M' ? advance({ ...state, phaseEndsAt: now }, now) : state
    case 'DEMO_FOG':
      return state.phase === 'FOCUS' ? care(state, now, (state.focusEndsAt ?? state.phaseEndsAt ?? now) - now) : state
    case 'VERIFIED': {
      if (state.phase !== 'CARE_LOCK' || state.phaseEndsAt === null ||
          !['local', 'gemini', 'quick'].includes(action.method)) return state
      const task = careTasks(state).find(item => item.id === state.queue[0])
      if (action.method === 'local' && !action.demo) return state
      const rewardNote = action.method === 'gemini' && action.demo && task
        ? `Demo check: the image shows evidence of “${task.name}”.` : undefined
      const reward = 1
      return enter({
        ...state, reward, rewardNote, rewardCheck: action.method, rewardDemo: action.demo === true, balance: state.balance + reward,
        earned: state.earned + reward, completed: state.completed + 1,
      }, 'REWARD_SLIDE', now + rewardMs)
    }
    case 'THAW_NOW':
      return state.phase === 'CARE_LOCK' && state.phaseEndsAt !== null
        ? advance({ ...state, phaseEndsAt: now }, now) : state
    case 'RESET_BALANCE':
      return { ...state, balance: 100 }
    case 'LOSE': {
      if (state.phase !== 'CARE_LOCK' || state.phaseEndsAt !== null) return state
      const loss = Math.min(1, state.balance)
      return nextTask({ ...recordThaw(state, 'lose'), balance: state.balance - loss, lost: state.lost + loss }, now)
    }
    case 'REDO':
      return state.phase === 'CARE_LOCK' && state.phaseEndsAt === null
        ? enter(recordThaw(state, 'redo'), 'CARE_LOCK', now + thawMs) : state
    case 'PIVOT':
      return state.phase === 'CARE_LOCK' && state.phaseEndsAt === null &&
        careTasks(state).some(task => task.id === action.task) && !state.queue.includes(action.task)
        ? enter({ ...recordThaw(state, 'pivot'), queue: [action.task, ...state.queue.slice(1)] }, 'CARE_LOCK', now + thawMs) : state
    case 'OVERRIDE':
      return state.phase === 'CARE_LOCK' && state.balance >= 5
        ? override(state, now) : state
    case 'END':
      return state.phase !== 'IDLE' && state.phase !== 'RECAP'
        ? recap(state) : state
    case 'NEW':
      return state.phase === 'RECAP' ? {
        ...initial, step: state.step + 1, balance: state.balance, minutes: state.minutes, checkpoints: state.checkpoints,
        brainFog: state.brainFog, customTasks: state.customTasks, selected: state.selected, setupStarted: true, phaseEndsAt: now + setupMs,
      } : state
    case 'SKIP':
      return state.phaseEndsAt === null ? state : advance({ ...state, phaseEndsAt: now }, now)
  }
}
