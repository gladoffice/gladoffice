// SPDX-License-Identifier: Apache-2.0
// The fly-through's picture in a video export, drawn on the page (docs/spec/fly-through.md,
// 5): the kind's still, with a canvas fly-through's decorations (`loadFlyThroughKindWithArt`). The worker
// only lays the slides out by the kind's planes (./fly-through.ts).
import { loadFlyThroughKindWithArt } from '../../fly-through/load-art'
import type { Picture } from './draw'
import type { VideoFlyThrough } from './fly-through-frames'

/**
 * The fly-through at `t` as a picture of the page's frame (page px) at `scale` output px per page
 * px: the kind's still, drawn on the page (a still may need the DOM or WebGL)
 */
export async function flyThroughPicture(
  vs: VideoFlyThrough,
  t: number,
  scale: number,
): Promise<Picture> {
  const { width, height } = vs.track
  const kind = await loadFlyThroughKindWithArt(vs.flyThrough.kind)
  const url = await kind.still(vs.flyThrough, vs.track, t, { width, height })
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { image: await createImageBitmap(canvas), rect: { x: 0, y: 0, w: width, h: height } }
}
