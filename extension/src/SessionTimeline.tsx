import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { blockDuration, type CareTask, type SessionBlock } from './session'

interface Props {
  blocks: SessionBlock[]
  tasks: CareTask[]
  activeIndex: number
  progress: number
  remaining: string
}

export function SessionTimeline({ blocks, tasks, activeIndex, progress, remaining }: Props) {
  const [minimized, setMinimized] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const activeRow = useRef<HTMLLIElement>(null)

  useEffect(() => {
    const scroll = viewport.current
    const row = activeRow.current
    if (minimized || !scroll || !row) return
    const next = row.nextElementSibling
    const visible = scroll.getBoundingClientRect()
    const active = row.getBoundingClientRect()
    const right = (next ?? row).getBoundingClientRect().right
    if (active.left < visible.left) scroll.scrollLeft += active.left - visible.left
    if (right > visible.right) scroll.scrollLeft += right - visible.right
  }, [activeIndex, minimized])

  const fraction = Math.min(1, Math.max(0, progress))
  const position = Math.min(activeIndex + fraction, blocks.length - 1)
  const names = new Map(tasks.map(task => [task.id, task.name]))

  return <aside className="session-timeline" data-minimized={minimized} aria-label="Session timeline">
    <div className="timeline-heading">
      {minimized
        ? <img className="timeline-marker aspect-square object-contain" src="./penny-32.png" alt="" width="20" height="20" />
        : <h2>Session path</h2>}
      <time className="timeline-timer" aria-label="Focus time remaining">{remaining}</time>
      <button className="timeline-toggle" type="button" aria-controls="focus-session-track" aria-expanded={!minimized}
        aria-label={minimized ? 'Expand session timeline' : 'Minimize session timeline'}
        onClick={() => setMinimized(!minimized)}>{minimized ? '+' : '−'}</button>
    </div>
    <div id="focus-session-track" className="timeline-viewport" ref={viewport} tabIndex={0}
      aria-label="Session blocks" hidden={minimized}>
      <ol className="timeline-list" style={{ '--timeline-position': position } as CSSProperties}>
        {blocks.map((block, index) => {
          const status = index < activeIndex ? 'completed' : index === activeIndex ? 'active' : 'upcoming'
          const duration = block.kind === 'session' ? blockDuration(block) : undefined
          const label = block.kind === 'task' ? names.get(block.task) ?? 'Care task' : `${duration?.value} ${duration?.unit}`
          return <li key={block.id} ref={status === 'active' ? activeRow : undefined} data-status={status} data-kind={block.kind}
            aria-current={status === 'active' ? 'step' : undefined}>
            <span className="timeline-node" aria-hidden="true" />
            <div className="timeline-label" title={label}>
              <span>{block.kind === 'session' ? 'Session' : 'Task'}{status === 'completed' ? ' · Done' : ''}</span>
              <strong>{label}</strong>
            </div>
          </li>
        })}
        <li className="timeline-traveler" aria-hidden="true">
          <img className="timeline-marker aspect-square object-contain" src="./penny-32.png" alt="" width="24" height="24" />
        </li>
      </ol>
    </div>
  </aside>
}
