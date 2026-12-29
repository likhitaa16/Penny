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
interface Checkpoint { minute: number; task: Task }
export type DurationUnit = 'mins' | 'secs'
type StudyBlock = { id: number; kind: 'session' } & ({ minutes: number } | { value: number; unit: DurationUnit })
export type SessionBlock = StudyBlock | { id: number; kind: 'task'; task: Task }

export function blockDuration(block: StudyBlock): { value: number; unit: DurationUnit } {
  return 'minutes' in block ? { value: block.minutes, unit: 'mins' } : block
}

export function blockSeconds(block: StudyBlock) {
  const { value, unit } = blockDuration(block)
  return unit === 'secs' ? value : value * 60
}

export function durationLimit(unit: DurationUnit) {
  return unit === 'secs' ? maxSessionMinutes * 60 : maxSessionMinutes
}

export function blockTotal(blocks: SessionBlock[]) {
  return blocks.reduce((total, block) => total + (block.kind === 'session' ? blockSeconds(block) : 0), 0)
}

export function canStartBlocks(blocks: SessionBlock[]) {
  return blockTotal(blocks) > 0 && blocks.some(block => block.kind === 'task')
}

function templateBlocks(minutes: number): SessionBlock[] {
  const tasks = ['eyes', 'stretch'] as const
  const count = minutes < 45 ? 2 : 3
  const checkpoints = Array.from({ length: Math.min(count - 1, minutes - 1) }, (_, index) => ({
    minute: Math.floor((index + 1) * minutes / count), task: tasks[index],
  }))
  return blocksFromSchedule(minutes, checkpoints)
}

function blocksFromSchedule(minutes: number, checkpoints: Checkpoint[]): SessionBlock[] {
  const blocks: SessionBlock[] = []
  let previous = 0
  for (const checkpoint of checkpoints) {
    blocks.push({ id: blocks.length + 1, kind: 'session', minutes: checkpoint.minute - previous })
    blocks.push({ id: blocks.length + 1, kind: 'task', task: checkpoint.task })
    previous = checkpoint.minute
  }
  blocks.push({ id: blocks.length + 1, kind: 'session', minutes: minutes - previous })
  if (!checkpoints.length) blocks.push({ id: blocks.length + 1, kind: 'task', task: 'eyes' })
  return blocks
}

export function setupBlocks(state: Session): SessionBlock[] {
  return state.blocks ?? blocksFromSchedule(state.minutes, scheduledCheckpoints(state))
}

export function currentBlock(state?: Session) {
  return state?.blockIndex === undefined ? undefined : state.blocks?.[state.blockIndex]
}

export function focusPath(state: Session) {
  if (state.phase !== 'FOCUS') return undefined
  const current = currentBlock(state)
  if (current?.kind === 'session' && state.blocks && state.blockIndex !== undefined) {
    return { blocks: state.blocks, activeIndex: state.blockIndex, durationMs: blockSeconds(current) * 1000 }
  }
  // In-progress sessions saved before the block builder used checkpoint offsets.
  // Project those offsets onto a timeline without changing the running timer.
  const checkpoints = state.nextCheckpoint === undefined ? [] : scheduledCheckpoints(state)
  const blocks = blocksFromSchedule(state.minutes, checkpoints)
  if (!checkpoints.length && blocks.at(-1)?.kind === 'task') blocks.pop()
  const activeIndex = Math.min((state.nextCheckpoint ?? 0) * 2, blocks.length - 1)
  const block = blocks[activeIndex]
  return { blocks, activeIndex, durationMs: block.kind === 'session' ? blockSeconds(block) * 1000 : state.minutes * minuteMs }
}

export function scheduledCare(state: Session) {
  return Boolean(state.checkpointResumeQueue) || currentBlock(state)?.kind === 'task'
}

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
export const photoRewardMs = 3_700

export interface Session {
  phase: Phase
  step: number
  phaseEndsAt: number | null
  // While set, every deadline is frozen as of this moment.
  pausedAt?: number
  finishUsed?: boolean
  blocks?: SessionBlock[]
  blockIndex?: number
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

export type WidgetState = Pick<Session, 'phase' | 'phaseEndsAt' | 'pausedAt' | 'focusEndsAt' | 'checkpointRest' | 'minutes' | 'brainFog' | 'step' | 'previewWidget'> & {
  task?: string
  path?: { activeIndex: number; durationMs: number; blocks: { kind: SessionBlock['kind']; label: string }[] }
}

export type CheckMethod = 'local' | 'gemini' | 'quick'
export type Action =
  | { type: 'SET_BLOCKS'; blocks: SessionBlock[] }
  | { type: 'BLOCK_TEMPLATE'; minutes: number }
  | { type: 'NAME_BLOCK_TASK'; id: number; name: string }
  | { type: 'VERIFIED'; method: CheckMethod; demo?: boolean }
  | { type: 'SETUP' | 'START' | 'FOG' | 'LOSE' | 'REDO' | 'OVERRIDE' | 'END' | 'NEW' | 'SKIP' | 'FINISH_BUFFER' | 'SKIP_BUFFER' | 'DEMO_FOG' | 'THAW_NOW' | 'RESET_BALANCE' | 'FULL_RESET' | 'PAUSE' | 'RESUME' }
  | { type: 'BRAIN_FOG' | 'PREVIEW_WIDGET'; enabled: boolean }
  | { type: 'PIVOT'; task: Task }

export const initial: Session = {
  phase: 'IDLE', step: 0, phaseEndsAt: null, setupStarted: false, minutes: 30, brainFog: true,
  blocks: blocksFromSchedule(30, [{ minute: 10, task: 'eyes' }]),
  selected: ['water', 'stretch', 'outside'], queue: [], balance: 100,
  completed: 0, earned: 0, lost: 0, spent: 0, reward: 0,
}

function enter(state: Session, phase: Phase, phaseEndsAt: number | null): Session {
  return { ...state, phase, phaseEndsAt, pausedAt: undefined, step: state.step + 1 }
}

function focus(state: Session, now: number) {
  const block = currentBlock(state)
  const total = block?.kind === 'session' ? blockSeconds(block) * 1000 : state.minutes * minuteMs
  const remaining = state.focusRemaining ?? total
  const focusEndsAt = now + remaining
  const checkpoint = block || state.nextCheckpoint === undefined ? undefined : scheduledCheckpoints(state)[state.nextCheckpoint]
  const phaseEndsAt = checkpoint
    ? Math.max(now, focusEndsAt - (total - checkpoint.minute * minuteMs))
    : focusEndsAt
  return enter({ ...state, focusStartedAt: now, focusEndsAt, checkpointRest: undefined }, 'FOCUS', phaseEndsAt)
}

function startBlock(state: Session, index: number, at: number, now = at): Session {
  const block = state.blocks?.[index]
  if (!block) return recap(state)
  const next = { ...state, blockIndex: index, focusRemaining: undefined, queue: [], checkpointRest: undefined }
  if (block.kind === 'session') return focus(next, at)
  return care({ ...next, queue: [block.task] }, now >= at + thawMs ? now : at, 0)
}

function finishTaskBlock(state: Session, at: number, now = at, reward = false) {
  if (reward && (state.blocks?.filter(block => block.kind === 'task').length ?? 0) > 1) {
    return enter({ ...state, queue: [], checkpointRest: true }, 'BUFFER_5M', at + 3_000)
  }
  return startBlock(state, (state.blockIndex ?? 0) + 1, at, now)
}

function finishFocus(state: Session, at: number, now: number) {
  if (state.blockIndex !== undefined) {
    return startBlock({ ...state, focusBlocks: (state.focusBlocks ?? 0) + 1 }, state.blockIndex + 1, at, now)
  }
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
  return enter({ ...state, queue: [], blockIndex: undefined, checkpointResumeQueue: undefined, checkpointRest: undefined }, 'RECAP', null)
}

function recordThaw(state: Session, choice: 'lose' | 'redo' | 'pivot') {
  return { ...state, thawChoices: { ...state.thawChoices, [choice]: (state.thawChoices?.[choice] ?? 0) + 1 } }
}

function buffer(state: Session, now: number) {
  return enter({ ...state, queue: [] }, 'BUFFER_5M', now + bufferMs)
}

function nextTask(state: Session, now: number) {
  if (currentBlock(state)?.kind === 'task') return finishTaskBlock(state, now)
  if (state.checkpointResumeQueue) return finishCheckpoint(state, now)
  const queue = state.queue.slice(1)
  return queue.length
    ? enter({ ...state, queue }, 'CARE_LOCK', now + thawMs)
    : state.focusRemaining === 0 ? recap(state) : buffer(state, now)
}

function override(state: Session, now: number) {
  const spent = { ...state, balance: state.balance - 5, spent: state.spent + 5 }
  if (currentBlock(state)?.kind === 'task') return finishTaskBlock(spent, now)
  if (state.checkpointResumeQueue) return finishCheckpoint(spent, now)
  return state.focusRemaining === 0 ? recap(spent) : buffer(spent, now)
}

export function canPause(state: Session) {
  return state.pausedAt === undefined && state.phaseEndsAt !== null &&
    (state.phase === 'FOCUS' || state.phase === 'CARE_LOCK' || state.phase === 'BUFFER_5M')
}

function resume(state: Session, now: number): Session {
  const shift = Math.max(0, now - (state.pausedAt ?? now))
  return {
    ...state, pausedAt: undefined, step: state.step + 1,
    phaseEndsAt: state.phaseEndsAt === null ? null : state.phaseEndsAt + shift,
    focusEndsAt: state.focusEndsAt === undefined ? undefined : state.focusEndsAt + shift,
    focusStartedAt: state.focusStartedAt === undefined ? undefined : state.focusStartedAt + shift,
  }
}

export function advance(state: Session, now: number): Session {
  if (state.pausedAt !== undefined) return state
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
        state = currentBlock(state)?.kind === 'task' ? finishTaskBlock(state, at, now, true)
          : state.checkpointResumeQueue ? finishCheckpoint(state, at, true) : state.focusRemaining === 0
          ? recap(state)
          : focus({ ...state, queue: state.queue.slice(1) }, at)
        break
      case 'BUFFER_5M':
        state = state.checkpointRest
          ? currentBlock(state)?.kind === 'task' ? startBlock(state, (state.blockIndex ?? 0) + 1, at, now) : focus(state, at)
          : enter({ ...state, queue: state.queue.length ? state.queue : [...state.selected] }, 'CARE_LOCK',
            (scheduledCare(state) && now >= at + thawMs ? now : at) + thawMs)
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
  // A newer step lets already-open widgets discard messages from before reset.
  if (action.type === 'FULL_RESET') return { ...initial, step: saved.step + 1, blocks: [] }
  if (saved.pausedAt !== undefined && action.type !== 'RESET_BALANCE') {
    if (action.type === 'PAUSE') return saved
    // Other commands continue from the frozen time. Ones that do nothing leave the pause in place.
    const running = resume(saved, now)
    if (action.type === 'RESUME') return running
    const next = reduce(running, action, now)
    return next === running ? saved : next
  }
  const state = advance(saved, now)
  // A command from a timed-out view cannot act on the newly entered screen.
  if (saved !== state && action.type !== 'END') return state
  switch (action.type) {
    case 'SETUP':
      return state.phase === 'IDLE' && !state.setupStarted
        ? { ...state, setupStarted: true, phaseEndsAt: now + setupMs } : state
    case 'SET_BLOCKS': {
      if (state.phase !== 'IDLE' || !Array.isArray(action.blocks)) return state
      const ids = new Set<number>()
      const tasks = careTasks(state)
      for (const block of action.blocks) {
        if (!block || !Number.isInteger(block.id) || ids.has(block.id)) return state
        if (block.kind === 'session') {
          const { value, unit } = blockDuration(block)
          if ((unit !== 'mins' && unit !== 'secs') || !Number.isInteger(value) || value < 1 || value > durationLimit(unit)) return state
        } else if (block.kind !== 'task' || !tasks.some(task => task.id === block.task)) return state
        ids.add(block.id)
      }
      return { ...state, blocks: action.blocks }
    }
    case 'BLOCK_TEMPLATE':
      return state.phase === 'IDLE' && Number.isInteger(action.minutes) && action.minutes >= 1 && action.minutes <= maxSessionMinutes
        ? { ...state, blocks: templateBlocks(action.minutes) } : state
    case 'NAME_BLOCK_TASK': {
      if (state.phase !== 'IDLE' || typeof action.name !== 'string') return state
      const blocks = setupBlocks(state)
      const name = action.name.trim()
      if (!name || name.length > taskNameLimit || /[\r\n]/.test(name) ||
          !blocks.some(block => block.kind === 'task' && block.id === action.id)) return state
      const existing = careTasks(state).find(task => task.name.toLowerCase() === name.toLowerCase())
      const custom: CustomTask = { id: `custom:${name.toLowerCase()}`, name, isCustom: true }
      return {
        ...state,
        customTasks: existing ? state.customTasks : [...(state.customTasks ?? []), custom],
        blocks: blocks.map(block => block.kind === 'task' && block.id === action.id
          ? { ...block, task: existing?.id ?? custom.id } : block),
      }
    }
    case 'BRAIN_FOG':
      return state.phase === 'IDLE' ? { ...state, brainFog: action.enabled } : state
    case 'PREVIEW_WIDGET':
      return typeof action.enabled === 'boolean' && (!action.enabled || state.phase === 'IDLE')
        ? { ...state, previewWidget: action.enabled, step: state.step + 1 } : state
    case 'START': {
      if (state.phase !== 'IDLE') return state
      const blocks = setupBlocks(state)
      return canStartBlocks(blocks)
        ? startBlock({ ...state, blocks, minutes: blockTotal(blocks) / 60, previewWidget: false, nextCheckpoint: undefined }, 0, now)
        : state
    }
    case 'PAUSE':
      return canPause(state) ? { ...state, pausedAt: now, step: state.step + 1 } : state
    case 'RESUME':
      return state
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
      }, 'REWARD_SLIDE', now + (action.method === 'gemini' && !action.demo ? photoRewardMs : rewardMs))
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
        ...initial, step: state.step + 1, balance: state.balance, minutes: state.minutes, blocks: state.blocks, checkpoints: state.checkpoints,
        brainFog: state.brainFog, customTasks: state.customTasks, selected: state.selected, setupStarted: true, phaseEndsAt: now + setupMs,
      } : state
    case 'SKIP':
      return state.phaseEndsAt === null ? state : advance({ ...state, phaseEndsAt: now }, now)
  }
}
