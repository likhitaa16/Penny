function sample(video: HTMLVideoElement, width: number) {
  if (!video.videoWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    throw new Error('Waiting for a camera frame.')
  }
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, width / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The camera frame could not be checked.')
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas
}

export function captureFrame(video: HTMLVideoElement) {
  const canvas = sample(video, 640)
  try {
    const jpeg = canvas.toDataURL('image/jpeg', .72)
    if (!jpeg.startsWith('data:image/jpeg;base64,') || jpeg.endsWith(',')) {
      throw new Error('The camera frame could not be encoded as JPEG.')
    }
    return jpeg
  } finally {
    canvas.width = 0
  }
}
