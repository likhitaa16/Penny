import { localTheme, noteLimit, reflectionTags, type Reflection, type ReflectionTag } from './reflection'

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
export const durations = [15, 25, 45, 60] as const
export const setupMs = 20_000
export const thawMs = 60_000
const bufferMs = 300_000
const rewardMs = 3_000

export interface Session {
  phase: Phase
  step: number
  phaseEndsAt: number | null
  finishUsed?: boolean
  setupStarted: boolean
  minutes: number
  brainFog: boolean
  customTasks?: CustomTask[]
  selected: Task[]
  queue: Task[]
  balance: number
  power: boolean
  completed: number
  earned: number
  lost: number
  spent: number
  reward: number
  rewardNote?: string
  previewWidget?: boolean
  focusRemaining?: number
  focusBlocks?: number
  reflectionPending?: number
  reflections?: Reflection[]
  thawChoices?: Partial<Record<'lose' | 'redo' | 'pivot', number>>
}

export type WidgetState = Pick<Session, 'phase' | 'phaseEndsAt' | 'minutes' | 'balance' | 'brainFog' | 'step' | 'previewWidget'> & { task?: string }

export type CheckMethod = 'local' | 'gemini' | 'quick'
export type Action =
  | { type: 'REFLECT'; tag?: ReflectionTag; note: string }
  | { type: 'REFINE'; id: number; theme: ReflectionTag }
  | { type: 'VERIFIED'; method: CheckMethod; demo?: boolean }
  | { type: 'ADD_TASK'; name: string }
  | { type: 'REMOVE_TASK'; task: Task }
  | { type: 'SETUP' | 'START' | 'FOG' | 'LOSE' | 'REDO' | 'OVERRIDE' | 'POWER' | 'END' | 'NEW' | 'SKIP' | 'BLOCKED' | 'FINISH_BUFFER' | 'SKIP_BUFFER' | 'SKIP_REFLECTION' | 'DEMO_FOG' | 'THAW_NOW' | 'RESET_BALANCE' }
  | { type: 'MINUTES'; minutes: number }
  | { type: 'BRAIN_FOG' | 'PREVIEW_WIDGET'; enabled: boolean }
  | { type: 'TASK' | 'PIVOT'; task: Task }

export const initial: Session = {
  phase: 'IDLE', step: 0, phaseEndsAt: null, setupStarted: false, minutes: 25, brainFog: true,
  selected: ['water', 'stretch', 'outside'], queue: [], balance: 100,
  power: false, completed: 0, earned: 0, lost: 0, spent: 0, reward: 0,
}

function enter(state: Session, phase: Phase, phaseEndsAt: number | null): Session {
  return { ...state, phase, phaseEndsAt, step: state.step + 1 }
}

function focus(state: Session, now: number) {
  return enter(state, 'FOCUS', now + (state.focusRemaining ?? state.minutes * 60_000))
}

function care(state: Session, now: number, focusRemaining: number) {
  return enter({
    ...state, finishUsed: false, reflectionPending: undefined,
    focusRemaining,
    queue: state.queue.length ? state.queue : [...state.selected],
  }, 'CARE_LOCK', now + thawMs)
}

function recap(state: Session) {
  return enter({ ...state, queue: [], reflectionPending: undefined, power: false }, 'RECAP', null)
}

function recordThaw(state: Session, choice: 'lose' | 'redo' | 'pivot') {
  return { ...state, thawChoices: { ...state.thawChoices, [choice]: (state.thawChoices?.[choice] ?? 0) + 1 } }
}

function buffer(state: Session, now: number) {
  return enter({ ...state, queue: [] }, 'BUFFER_5M', now + bufferMs)
}

function nextTask(state: Session, now: number) {
  const queue = state.queue.slice(1)
  return queue.length
    ? enter({ ...state, queue }, 'CARE_LOCK', now + thawMs)
    : state.focusRemaining === 0 ? recap(state) : buffer(state, now)
}

function override(state: Session, now: number) {
  const spent = { ...state, balance: state.balance - 5, spent: state.spent + 5 }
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
        state = care({ ...state, focusBlocks: (state.focusBlocks ?? 0) + 1 }, at, 0)
        break
      case 'REWARD_SLIDE':
        state = state.focusRemaining === 0
          ? nextTask(state, at)
          : focus({ ...state, queue: state.queue.slice(1), reflectionPending: state.step + 1 }, at)
        break
      case 'BUFFER_5M':
        state = enter({ ...state, queue: state.queue.length ? state.queue : [...state.selected] }, 'CARE_LOCK', at + thawMs)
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
      return state.phase === 'IDLE' && durations.some(value => value === action.minutes)
        ? { ...state, minutes: action.minutes } : state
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
        ? { ...state, customTasks: state.customTasks.filter(task => task.id !== action.task), selected: state.selected.filter(id => id !== action.task) }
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
        ? focus({ ...state, previewWidget: false }, now) : state
    case 'FOG':
      return state.phase === 'FOCUS' && state.brainFog ? care(state, now, (state.phaseEndsAt ?? now) - now) : state
    case 'FINISH_BUFFER':
      return canFinish(state) ? enter({ ...state, finishUsed: true }, 'BUFFER_5M', now + bufferMs) : state
    case 'SKIP_BUFFER':
      return state.phase === 'BUFFER_5M' ? advance({ ...state, phaseEndsAt: now }, now) : state
    case 'DEMO_FOG':
    case 'BLOCKED':
      return state.phase === 'FOCUS' ? care(state, now, (state.phaseEndsAt ?? now) - now) : state
    case 'VERIFIED': {
      if (state.phase !== 'CARE_LOCK' || state.phaseEndsAt === null ||
          !['local', 'gemini', 'quick'].includes(action.method)) return state
      const task = careTasks(state).find(item => item.id === state.queue[0])
      if (task?.isCustom && action.method === 'local') return state
      const rewardNote = action.method === 'gemini' && action.demo && task
        ? `Demo check: the image shows evidence of “${task.name}”.` : undefined
      const reward = state.power ? 2 : 1
      return enter({
        ...state, reward, rewardNote, power: false, balance: state.balance + reward,
        earned: state.earned + reward, completed: state.completed + 1,
      }, 'REWARD_SLIDE', now + rewardMs)
    }
    case 'SKIP_REFLECTION':
      return state.phase === 'FOCUS' && state.reflectionPending !== undefined
        ? { ...state, reflectionPending: undefined } : state
    case 'REFLECT': {
      if (state.phase !== 'FOCUS' || state.reflectionPending === undefined || typeof action.note !== 'string') return state
      const note = action.note.trim().slice(0, noteLimit)
      const tag = action.tag && reflectionTags.includes(action.tag) ? action.tag : undefined
      if (!note && !tag) return state
      const reflection = { id: state.reflectionPending, tag, note, theme: tag ?? localTheme(note) }
      return { ...state, reflectionPending: undefined, reflections: [...(state.reflections ?? []), reflection] }
    }
    case 'REFINE':
      return reflectionTags.includes(action.theme) && state.reflections?.some(item => item.id === action.id)
        ? { ...state, reflections: state.reflections.map(item => item.id === action.id ? { ...item, theme: action.theme } : item) }
        : state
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
    case 'POWER':
      return ['FOCUS', 'CARE_LOCK', 'BUFFER_5M'].includes(state.phase) && state.balance >= 5 && !state.power
        ? { ...state, power: true, balance: state.balance - 5, spent: state.spent + 5 } : state
    case 'END':
      return state.phase !== 'IDLE' && state.phase !== 'RECAP'
        ? recap(state) : state
    case 'NEW':
      return state.phase === 'RECAP' ? {
        ...initial, step: state.step + 1, balance: state.balance, minutes: state.minutes,
        brainFog: state.brainFog, customTasks: state.customTasks, selected: state.selected, setupStarted: true, phaseEndsAt: now + setupMs,
      } : state
    case 'SKIP':
      return state.phaseEndsAt === null ? state : advance({ ...state, phaseEndsAt: now }, now)
  }
}
