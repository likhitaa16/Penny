import { useEffect, useRef, useState } from 'react'
import { geminiDiagnostic, visionUnavailable, verifyWithGemini } from './gemini'
import type { CareTask, CheckMethod } from './session'
import { captureFrame } from './vision'

interface Props {
  task: CareTask
  time: string
  lightingDemo: boolean
  apiKey: string
  waitForCamera?: boolean
  onDefer?: () => void
  onPause: () => void
  onClose: () => void
  onPass: (method: CheckMethod) => Promise<boolean>
}

function stopCamera(video: HTMLVideoElement) {
  const stream = video.srcObject
  video.srcObject = null
  if (stream instanceof MediaStream) stream.getTracks().forEach(track => track.stop())
}

export function Verification({ task, time, lightingDemo, apiKey, waitForCamera, onDefer, onPause, onClose, onPass }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const operation = useRef<AbortController | null>(null)
  const captureInterval = useRef<number | undefined>(undefined)
  const [delay, setDelay] = useState(0)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const offline = !apiKey
  const [cameraEnabled, setCameraEnabled] = useState(!waitForCamera)
  const showCamera = cameraEnabled && !lightingDemo && !offline
  const [note, setNote] = useState(lightingDemo ? 'The lighting was hard to read. Try a quick check-in.' : waitForCamera ? 'Ready to check in.' : 'Opening the camera…')

  useEffect(() => {
    dialog.current?.showModal()
    return () => {
      window.clearInterval(captureInterval.current)
      operation.current?.abort()
    }
  }, [])

  useEffect(() => {
    const target = video.current
    if (!showCamera || preview || !target) return
    let closed = false
    async function startCamera(target: HTMLVideoElement) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        })
        if (closed) {
          stream.getTracks().forEach(track => track.stop())
          return
        }
        target.srcObject = stream
        setNote('Show the task in frame.')
      } catch {
        if (!closed) setNote('The camera is unavailable. You can still use Quick Check-In.')
      }
    }
    setReady(false)
    setNote('Opening the camera…')
    void startCamera(target)
    return () => {
      closed = true
      stopCamera(target)
    }
  }, [showCamera, preview])

  function cancelCountdown() {
    window.clearInterval(captureInterval.current)
    captureInterval.current = undefined
    setCountdown(null)
  }

  function startCapture() {
    if (!ready || busy || committing || captureInterval.current !== undefined) return
    if (!delay) {
      void runCheck()
      return
    }
    const target = performance.now() + delay * 1000
    setCountdown(delay)
    captureInterval.current = window.setInterval(() => {
      const seconds = Math.ceil((target - performance.now()) / 1000)
      if (seconds > 0) {
        setCountdown(seconds)
        return
      }
      cancelCountdown()
      void runCheck()
    }, 100)
  }

  async function accept(method: CheckMethod) {
    cancelCountdown()
    operation.current?.abort()
    setBusy(false)
    setCommitting(true)
    if (!await onPass(method)) {
      setCommitting(false)
      setNote('The check-in could not be saved. Try again.')
    }
  }

  async function runCheck() {
    if (!apiKey || !video.current) return
    const controller = new AbortController()
    operation.current?.abort()
    operation.current = controller
    setBusy(true)
    setNote('Checking photo…')
    let jpeg: string | undefined
    try {
      jpeg = captureFrame(video.current)
      setPreview(jpeg)
      stopCamera(video.current)
      const result = await verifyWithGemini(apiKey, task, jpeg, AbortSignal.any([
        controller.signal, AbortSignal.timeout(12_000),
      ]))
      if (controller.signal.aborted) return
      if (result.verified) {
        await accept('gemini')
      } else {
        setNote(result.note.trim() || 'This photo didn’t show enough of the task. Try another angle or use Quick Check-In.')
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setNote(jpeg
          ? `${geminiDiagnostic(error, 'vision')} Quick Check-In is available.`
          : 'A camera frame wasn’t ready. Try again or use Quick Check-In.')
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <dialog className="verification" ref={dialog} aria-labelledby="verify-title"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="flex items-start justify-between gap-3">
      <div><p className="eyebrow">Check-in · {time}</p><h2 id="verify-title">{task.name}</h2></div>
      <button type="button" aria-label="Close check-in" onClick={onClose}>Close</button>
    </div>
    {showCamera && task.id === 'eyes' && !preview &&
      <p className="capture-instruction">Please close your eyes or cover them to show resting your eyes.</p>}
    <p className="capture-status" role="status">{offline && !lightingDemo ? visionUnavailable : note}</p>
    {showCamera && <div className="capture-preview">
      {preview
        ? <img src={preview} alt="Captured photo for this check-in" />
        : <video ref={video} onLoadedData={() => setReady(true)} autoPlay muted playsInline aria-label="Live webcam preview" />}
      {countdown !== null && <span className="capture-countdown" role="timer" aria-label="Seconds until capture">{countdown}s</span>}
    </div>}
    {showCamera && !preview && <label className="capture-timer-control">
      Capture timer
      <select value={delay} disabled={countdown !== null || busy || committing}
        onChange={event => setDelay(Number(event.target.value))}>
        <option value={0}>Off (instant)</option>
        <option value={5}>5 seconds</option>
        <option value={10}>10 seconds</option>
      </select>
    </label>}
    <div className="options">
      {showCamera && (preview
        ? <button type="button" disabled={busy || committing} onClick={() => {
          setReady(false)
          setPreview(null)
        }}>Retake Photo</button>
        : countdown !== null
          ? <button type="button" onClick={cancelCountdown}>Cancel timer</button>
          : <button type="button" disabled={!ready || busy || committing} onClick={startCapture}>Capture Check</button>)}
      {!cameraEnabled && !offline && <button type="button" onClick={() => setCameraEnabled(true)}>Open camera</button>}
      {onDefer && <button type="button" disabled={committing} onClick={onDefer}>5 more mins</button>}
      <button type="button" disabled={busy || committing} onClick={onPause}>Pause timer</button>
      <button className="check-primary" type="button" disabled={committing} onClick={() => void accept('quick')}>No Camera / Quick Check-In</button>
    </div>
  </dialog>
}
