// SPDX-License-Identifier: Apache-2.0
import type { ScreenCaptureResult } from '../shared/desktop-api'

/**
 * Insert › Screenshot in the browser (docs/spec/editors.md, Sheets, Formats and output):
 * the browser's own picker chooses a screen, window or tab, and one frame of it comes
 * back as a PNG. Null when the user closes the picker.
 */
export async function captureDisplayFrame(): Promise<ScreenCaptureResult | null> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
  } catch (error) {
    if (error instanceof DOMException && ['NotAllowedError', 'AbortError'].includes(error.name))
      return null
    throw error
  }
  try {
    const video = document.createElement('video')
    video.muted = true
    video.srcObject = stream
    const sized = new Promise((resolve) =>
      video.addEventListener('loadeddata', resolve, { once: true }),
    )
    await video.play()
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await sized
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    const dataUrl = canvas.toDataURL('image/png')
    return {
      mediaType: 'image/png',
      base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
      width: canvas.width,
      height: canvas.height,
    }
  } finally {
    for (const track of stream.getTracks()) track.stop()
  }
}
