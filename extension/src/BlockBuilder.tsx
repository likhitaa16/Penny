import { useState, type DragEvent } from 'react'
import { blockDuration, blockTotal, durationLimit, durations, maxSessionMinutes, taskNameLimit, type Action, type CareTask, type DurationUnit, type SessionBlock } from './session'

interface Props {
  blocks: SessionBlock[]
  tasks: CareTask[]
  busy: boolean
  send: (action: Action) => void
}

export function BlockBuilder({ blocks, tasks, busy, send }: Props) {
  const [dragged, setDragged] = useState<number>()
  const [drop, setDrop] = useState<{ id: number; after: boolean }>()
  const [writing, setWriting] = useState<number>()
  const [custom, setCustom] = useState('')
  const save = (next: SessionBlock[]) => send({ type: 'SET_BLOCKS', blocks: next })
  const edit = (updated: SessionBlock) => save(blocks.map(block => block.id === updated.id ? updated : block))

  function add(kind: SessionBlock['kind']) {
    const id = Math.max(0, ...blocks.map(block => block.id)) + 1
    save([...blocks, kind === 'session' ? { id, kind, value: 10, unit: 'mins' } : { id, kind, task: 'eyes' }])
  }

  function move(from: number, to: number) {
    if (from < 0 || to < 0 || from >= blocks.length || to >= blocks.length || from === to) return
    const next = [...blocks]
    const [block] = next.splice(from, 1)
    next.splice(to, 0, block)
    save(next)
  }

  function stopDrag() {
    setDragged(undefined)
    setDrop(undefined)
  }

  function target(event: DragEvent, id: number) {
    if (dragged === undefined || dragged === id || busy) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    setDrop({ id, after: event.clientY > rect.top + rect.height / 2 })
  }

  const total = blockTotal(blocks)
  const totalLabel = [total >= 60 ? `${Math.floor(total / 60)} min` : '', total % 60 ? `${total % 60} sec` : '']
    .filter(Boolean).join(' ') || '0 min'
  return <fieldset className="block-builder" disabled={busy}>
    <legend>Block stack <span className="chip">{totalLabel} total</span></legend>
    <div className="block-templates">
      {durations.map(minutes => <button key={minutes} type="button"
        onClick={() => send({ type: 'BLOCK_TEMPLATE', minutes })}>{minutes / 60}hr</button>)}
      <form onSubmit={event => {
        event.preventDefault()
        const input = event.currentTarget.elements.namedItem('minutes') as HTMLInputElement
        const value = input.valueAsNumber
        if (!Number.isFinite(value)) return
        send({ type: 'BLOCK_TEMPLATE', minutes: Math.max(1, Math.min(maxSessionMinutes, Math.round(value))) })
      }} noValidate>
        <input name="minutes" type="number" min={1} max={maxSessionMinutes} aria-label="Custom template minutes" placeholder="Minutes" />
        <button>Template</button>
      </form>
    </div>

    <ol className="snap-stack" aria-label="Session blocks" onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDrop(undefined)
    }}>
      {blocks.map((block, index) => {
        const duration = block.kind === 'session' ? blockDuration(block) : undefined
        return <li key={block.id} className={`snap-block ${block.kind}`}
          data-dragging={dragged === block.id}
          data-drop={drop?.id === block.id ? drop.after ? 'after' : 'before' : undefined}
          onDragOver={event => target(event, block.id)}
          onDrop={event => {
            if (dragged === undefined || dragged === block.id || busy) return
            event.preventDefault()
            const from = blocks.findIndex(item => item.id === dragged)
            const rect = event.currentTarget.getBoundingClientRect()
            const insertion = index + Number(event.clientY > rect.top + rect.height / 2)
            move(from, insertion - Number(from < insertion))
            stopDrag()
          }}>
          <span className="block-grip" draggable={!busy} title="Drag to reorder" aria-hidden="true"
            onDragStart={event => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', String(block.id))
              setDragged(block.id)
            }} onDragEnd={stopDrag}>⠿</span>
          <div className="block-value">
            <strong>{block.kind === 'session' ? 'Session' : 'Task'}</strong>
            {duration
              ? <div className="block-minutes">
                <input aria-label={`Duration for block ${index + 1}`} type="number" min={1} max={durationLimit(duration.unit)}
                  key={`${duration.value}:${duration.unit}`} defaultValue={duration.value}
                  onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
                  onBlur={event => {
                    const input = event.currentTarget
                    const value = Number.isFinite(input.valueAsNumber)
                      ? Math.max(1, Math.min(durationLimit(duration.unit), Math.round(input.valueAsNumber))) : duration.value
                    input.value = String(value)
                    if (value !== duration.value) edit({ id: block.id, kind: 'session', value, unit: duration.unit })
                  }} />
                <select aria-label={`Unit for block ${index + 1}`} value={duration.unit}
                  onChange={event => {
                    const unit = event.currentTarget.value as DurationUnit
                    edit({ id: block.id, kind: 'session', value: Math.min(duration.value, durationLimit(unit)), unit })
                  }}>
                  <option value="mins">mins</option>
                  <option value="secs">secs</option>
                </select>
              </div>            : <select aria-label={`Task for block ${index + 1}`} value={writing === block.id ? 'write' : block.kind === 'task' ? block.task : undefined}
                onChange={event => {
                  setCustom('')
                  setWriting(event.currentTarget.value === 'write' ? block.id : undefined)
                  const task = tasks.find(item => item.id === event.currentTarget.value)
                  if (task && block.kind === 'task') edit({ ...block, task: task.id })
                }}>
                {tasks.map(task => <option key={task.id} value={task.id}>{task.id === 'eyes' ? 'Rest eyes' : task.name}</option>)}
                <option value="write">Write a task…</option>
              </select>}
          </div>
          <div className="block-actions">
            <button type="button" disabled={index === 0} aria-label={`Move block ${index + 1} up`} onClick={() => move(index, index - 1)}>↑</button>
            <button type="button" disabled={index === blocks.length - 1} aria-label={`Move block ${index + 1} down`} onClick={() => move(index, index + 1)}>↓</button>
            <button type="button" aria-label={`Remove block ${index + 1}`} onClick={() => {
              if (writing === block.id) setWriting(undefined)
              save(blocks.filter(item => item.id !== block.id))
            }}>×</button>
          </div>
          {block.kind === 'task' && writing === block.id && <form className="block-custom-task" onSubmit={event => {
            event.preventDefault()
            if (!custom.trim()) return
            send({ type: 'NAME_BLOCK_TASK', id: block.id, name: custom.trim() })
            setWriting(undefined)
          }}>
            <input maxLength={taskNameLimit} aria-label="Custom block task" placeholder="Your care task"
              value={custom} onChange={event => setCustom(event.target.value)} />
            <button disabled={!custom.trim()}>Set task</button>
          </form>}
        </li>
      })}
    </ol>

    <div className="options block-add">
      <button type="button" onClick={() => add('session')}>+ Add Session</button>
      <button type="button" onClick={() => add('task')}>+ Add Task</button>
    </div>
  </fieldset>
}
