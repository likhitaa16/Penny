import { useState } from 'react'
import { noteLimit, reflectionTags, type ReflectionTag } from './reflection'

interface Props {
  busy: boolean
  cloudAvailable: boolean
  onSkip: () => void
  onSave: (note: string, tag?: ReflectionTag, cloud?: boolean) => void
}

export function ReflectionCard({ busy, cloudAvailable, onSkip, onSave }: Props) {
  const [tag, setTag] = useState<ReflectionTag>()
  const [note, setNote] = useState('')
  const [cloud, setCloud] = useState(false)
  return <form className="reflection" onSubmit={event => {
    event.preventDefault()
    if (tag || note.trim()) onSave(note.trim(), tag, cloudAvailable && cloud)
  }}>
    <p className="eyebrow">Optional reflection</p>
    <h1>What shifted after that reset?</h1>
    <div className="options" role="group" aria-label="Reflection tags">
      {reflectionTags.map(option => <button key={option} type="button" aria-pressed={tag === option}
        onClick={() => setTag(tag === option ? undefined : option)}>{option}</button>)}
    </div>
    <label className="reflection-note">
      <span>Optional note</span>
      <input type="text" maxLength={noteLimit} value={note} onChange={event => setNote(event.target.value)}
        placeholder="A thought to take with you" />
    </label>
    {cloudAvailable && !tag && Boolean(note.trim()) && <label className="cloud-opt">
      <input type="checkbox" checked={cloud} onChange={event => setCloud(event.target.checked)} />
      Send this note to Gemini to suggest a theme
    </label>}
    <div className="options reflection-actions">
      <button type="button" className="primary" disabled={busy} onClick={onSkip}>Skip &amp; Return to Focus</button>
      <button type="submit" disabled={busy || (!tag && !note.trim())}>Save reflection</button>
    </div>
  </form>
}
