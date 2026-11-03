// SPDX-License-Identifier: Apache-2.0
// Which clip plays in the editor, and its player (docs/spec/editors.md, Video and audio).
import { getContext, setContext } from 'svelte'

export const mediaUi = $state({ playing: null as string | null })

export const STILL = Symbol('artboard-media-still')
/** pages drawn below here are pictures (thumbnails, exports, print): their clips never play */
export const provideStillMedia = () => setContext(STILL, true)
export const mediaIsStill = (): boolean => getContext(STILL) === true

/** the players on the canvas, by element id */
export const players = new Map<string, HTMLMediaElement>()

/** the frame a video shows now, as a JPEG poster */
export function currentFrame(id: string): string | null {
  const video = players.get(id)
  if (!(video instanceof HTMLVideoElement) || !video.videoWidth) return null
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 1280 / video.videoWidth)
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}
