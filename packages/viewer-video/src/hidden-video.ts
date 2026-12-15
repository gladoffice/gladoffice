// SPDX-License-Identifier: Apache-2.0
/**
 * A muted, unseen copy of the video for Save As (docs/spec/viewers.md, Video): the GIF seeks
 * it frame by frame, MediaRecorder records it as it plays. The CLI's page uses it too.
 */

/** a hidden `<video>` on `url`, its first frame loaded */
export async function hiddenVideo(url: string): Promise<HTMLVideoElement> {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve()
    video.onerror = () => reject(new Error('This video cannot be played in this browser'))
  })
  return video
}

/** `video`'s duration made finite: a recorded WebM may first say Infinity */
export async function finiteDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration)) return video.duration
  // the browser finds the length once asked to play from far beyond it
  await new Promise<void>((resolve) => {
    video.ondurationchange = () => {
      if (Number.isFinite(video.duration)) resolve()
    }
    video.ontimeupdate = () => resolve()
    video.currentTime = Number.MAX_SAFE_INTEGER
  })
  video.ondurationchange = video.ontimeupdate = null
  video.currentTime = 0
  return video.duration
}

/** `video` at `t`, its frame ready to draw */
export function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - t) < 1e-6 && video.readyState >= 2) return resolve()
    video.addEventListener('seeked', () => resolve(), { once: true })
    video.currentTime = t
  })
}

/** lets the hidden video go */
export function release(video: HTMLVideoElement): void {
  video.removeAttribute('src')
  video.load()
}
