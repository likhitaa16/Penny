function sample(video: HTMLVideoElement, width: number) {
  if (!video.videoWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    throw new Error('Waiting for a camera frame.')
  }
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, width / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('The camera frame could not be checked.')
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return { canvas, ctx }
}

function luminance(video: HTMLVideoElement) {
  const { canvas, ctx } = sample(video, 48)
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const values = new Float32Array(data.length / 4)
  for (let i = 0; i < values.length; i++) {
    const pixel = i * 4
    values[i] = .2126 * data[pixel] + .7152 * data[pixel + 1] + .0722 * data[pixel + 2]
  }
  canvas.width = 0
  return values
}

export function captureFrame(video: HTMLVideoElement) {
  return sample(video, 640).canvas
}

export async function checkCamera(video: HTMLVideoElement, signal: AbortSignal) {
  const first = luminance(video)
  await new Promise(resolve => window.setTimeout(resolve, 240))
  signal.throwIfAborted()
  const second = luminance(video)
  if (first.length !== second.length) throw new Error('The camera changed during capture.')
  let total = 0
  let changed = 0
  let usable = 0
  for (let i = 0; i < second.length; i++) {
    const light = second[i]
    total += light
    if (light > 22 && light < 235) usable++
    if (Math.abs(light - first[i]) >= 20) changed++
  }
  const average = total / second.length
  const lit = average >= 38 && average <= 218 && usable / second.length >= .55
  const verified = lit && changed / second.length >= .035
  return {
    verified,
    note: lit ? 'The local check didn’t see enough movement.' : 'The lighting was hard to read.',
    frame: verified ? null : captureFrame(video),
  }
}
