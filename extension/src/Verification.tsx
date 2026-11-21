import { useEffect, useRef, useState } from 'react'
import { geminiDiagnostic, missingGeminiKey, verifyWithGemini } from './gemini'
import type { CareTask, CheckMethod } from './session'
import { captureFrame, checkCamera } from './vision'

interface Props {
  task: CareTask
  time: string
  lightingDemo: boolean
  apiKey: string
  apiKeySource: string
  onClose: () => void
  onPass: (method: CheckMethod) => Promise<boolean>
}

export function Verification({ task, time, lightingDemo, apiKey, apiKeySource, onClose, onPass }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const frame = useRef<HTMLCanvasElement | null>(null)
  const operation = useRef<AbortController | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [canSend, setCanSend] = useState(false)
  const [retake, setRetake] = useState(false)
  const offline = task.isCustom && !apiKey
  const showCamera = !lightingDemo && !offline
  const [note, setNote] = useState(lightingDemo ? 'The lighting was hard to read. Try a quick check-in.' : 'Opening the camera…')

  function releaseFrame() {
    if (frame.current) frame.current.width = 0
    frame.current = null
  }

  useEffect(() => {
    dialog.current?.showModal()
    let stream: MediaStream | undefined
    let closed = false
    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        })
        if (closed || !video.current) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        video.current.srcObject = stream
        setNote(task.isCustom ? 'Show the task or clear evidence of it in the frame.' : 'Move naturally as you capture the check.')
      } catch {
        if (!closed) setNote('The camera is unavailable. You can still use Quick Check-In.')
      }
    }
    if (showCamera) {
      setReady(false)
      void startCamera()
    }
    return () => {
      closed = true
      operation.current?.abort()
      stream?.getTracks().forEach(track => track.stop())
      releaseFrame()
    }
  }, [showCamera, task.isCustom])

  async function accept(method: CheckMethod) {
    operation.current?.abort()
    releaseFrame()
    setCanSend(false)
    setBusy(false)
    setCommitting(true)
    if (!await onPass(method)) {
      setCommitting(false)
      setNote('The check-in could not be saved. Try again.')
    }
  }

  async function runCheck(kind: 'custom' | 'local' | 'fallback') {
    const cloud = kind !== 'local'
    if (cloud && !apiKey) return
    if (kind === 'fallback' ? !frame.current : !video.current) return
    const controller = new AbortController()
    operation.current?.abort()
    operation.current = controller
    setBusy(true)
    setCanSend(false)
    setRetake(false)
    setNote(cloud ? 'Checking one frame with Gemini…' : 'Checking lighting and movement on your device…')
    try {
      if (kind === 'custom' && video.current) {
        releaseFrame()
        frame.current = captureFrame(video.current)
      }
      if (cloud && frame.current) {
        const captured = frame.current
        const result = await verifyWithGemini(apiKey, task, captured, AbortSignal.any([
          controller.signal, AbortSignal.timeout(12_000),
        ]))
        if (controller.signal.aborted) return
        if (result.verified && result.confidence >= .75) await accept('gemini')
        else {
          setRetake(true)
          setNote(!result.verified && result.note.trim()
            ? result.note
            : 'The evidence wasn’t clear enough. Try showing the task more clearly.')
        }
      } else if (video.current) {
        releaseFrame()
        const result = await checkCamera(video.current, controller.signal)
        frame.current = result.frame
        if (result.verified) await accept('local')
        else {
          setCanSend(Boolean(apiKey && result.frame))
          setNote(`${result.note} Try again or use Quick Check-In.`)
          if (!apiKey) releaseFrame()
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setRetake(task.isCustom)
        setNote(cloud
          ? `${geminiDiagnostic(error, apiKeySource)} Quick Check-In is available.`
          : 'A camera frame wasn’t ready. Try again or use Quick Check-In.')
      }
    } finally {
      if (cloud) releaseFrame()
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <dialog className="verification" ref={dialog} aria-labelledby="verify-title"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="flex items-start justify-between gap-3">
      <div><p className="eyebrow">Care task check-in · {time}</p><h2 id="verify-title">{task.name}</h2></div>
      <button type="button" aria-label="Close check-in" onClick={onClose}>Close</button>
    </div>
    {showCamera && <video ref={video} onLoadedData={() => setReady(true)} autoPlay muted playsInline aria-label="Live webcam preview" />}
    <p role="status">{offline ? missingGeminiKey : note}</p>
    {showCamera && task.isCustom && <p className="capture-privacy">Capture sends one photo and the task label to Gemini.</p>}
    <div className="options">
      {showCamera && <button type="button" disabled={!ready || busy || committing}
        onClick={() => void runCheck(task.isCustom ? 'custom' : 'local')}>{retake ? 'Retake Photo' : 'Capture Check'}</button>}
      <button className="check-primary" type="button" disabled={committing} onClick={() => void accept('quick')}>No Camera / Quick Check-In</button>
    </div>
    {canSend && <div className="cloud-check">
      <p>This sends one captured frame and the task name to Gemini.</p>
      <button type="button" disabled={busy || committing} onClick={() => void runCheck('fallback')}>Send one frame to Gemini</button>
    </div>}
  </dialog>
}
