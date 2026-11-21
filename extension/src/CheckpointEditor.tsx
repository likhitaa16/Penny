import { useState } from 'react'
import { scheduledCheckpoints, taskNameLimit, type CareTask, type Checkpoint, type Session } from './session'

interface Props {
  state: Session
  tasks: CareTask[]
  busy: boolean
  onChange: (checkpoints: Checkpoint[]) => void
  onNameTask: (minute: number, name: string) => void
}

interface RowProps {
  item: Checkpoint
  index: number
  maxMinute: number
  tasks: CareTask[]
  occupied: Set<number>
  onEdit: (item: Checkpoint) => void
  onRemove: () => void
  onNameTask: (minute: number, name: string) => void
}

function ReminderRow({ item, index, maxMinute, tasks, occupied, onEdit, onRemove, onNameTask }: RowProps) {
  const [writing, setWriting] = useState(false)
  const [name, setName] = useState('')
  const [minuteNote, setMinuteNote] = useState('')
  return <li>
    <form className="reminder-minute" noValidate onSubmit={event => {
      event.preventDefault()
      const input = event.currentTarget.elements.namedItem('minute') as HTMLInputElement
      const number = input.valueAsNumber
      const minute = Number.isFinite(number)
        ? Math.max(1, Math.min(maxMinute, Math.round(number))) : item.minute
      const taken = minute !== item.minute && occupied.has(minute)
      input.value = String(taken ? item.minute : minute)
      setMinuteNote(taken ? `There’s already a reminder at ${minute} mins in.` : '')
      if (!taken && minute !== item.minute) onEdit({ ...item, minute })
    }}>
      <label>
        Minutes in
        <input name="minute" type="number" min={1} max={maxMinute} step={1} defaultValue={item.minute}
          aria-label={`Minutes in for reminder ${index + 1}`} />
      </label>
      <button aria-label={`Set minute for reminder ${index + 1}`}>Set</button>
    </form>
    <label>
      Care task
      <select aria-label={`Care task for reminder ${index + 1}`} value={writing ? 'write' : item.task}
        onChange={event => {
          setWriting(event.target.value === 'write')
          const task = tasks.find(candidate => candidate.id === event.target.value)
          if (task) onEdit({ ...item, task: task.id })
        }}>
        {tasks.map(task => <option key={task.id} value={task.id}>{task.name}</option>)}
        <option value="write">Write a task…</option>
      </select>
    </label>
    <button type="button" aria-label={`Remove reminder at minute ${item.minute}`} onClick={onRemove}>Remove</button>
    {minuteNote && <small className="reminder-detail" role="status">{minuteNote}</small>}
    {writing && <form className="reminder-detail" onSubmit={event => {
      event.preventDefault()
      if (!name.trim()) return
      onNameTask(item.minute, name.trim())
      setName('')
      setWriting(false)
    }}>
      <input aria-label={`Custom task for reminder ${index + 1}`} maxLength={taskNameLimit}
        value={name} placeholder="Describe the care task" onChange={event => setName(event.target.value)} />
      <button disabled={!name.trim()}>Set task</button>
    </form>}
  </li>
}

export function CheckpointEditor({ state, tasks, busy, onChange, onNameTask }: Props) {
  const checkpoints = scheduledCheckpoints(state)
  const occupied = new Set(checkpoints.map(item => item.minute))
  const available = Array.from({ length: state.minutes - 1 }, (_, index) => index + 1)
    .find(minute => !occupied.has(minute))
  return <fieldset className="checkpoint-editor" disabled={busy}>
    <legend>Care-task reminders</legend>
    {state.minutes === 1
      ? <p>Choose more than one minute to add a reminder.</p>
      : <p>Reminders use elapsed study time. If you shorten the session, reminders move earlier to fit.</p>}
    <ol>
      {checkpoints.map((item, index) => <ReminderRow key={item.minute} item={item} index={index}
        maxMinute={state.minutes - 1} tasks={tasks} occupied={occupied} onNameTask={onNameTask}
        onEdit={edited => onChange(checkpoints.map((candidate, position) => position === index ? edited : candidate))}
        onRemove={() => onChange(checkpoints.filter((_, position) => position !== index))} />)}
    </ol>
    {available !== undefined && <button type="button" onClick={() =>
      onChange([...checkpoints, { minute: available, task: 'eyes' }])}>Add reminder</button>}
  </fieldset>
}
