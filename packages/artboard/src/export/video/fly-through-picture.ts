// SPDX-License-Identifier: Apache-2.0
// The fly-through's picture in a video export, drawn on the page (docs/spec/fly-through.md,
// 5): the kind's still, with a canvas fly-through's decorations (`loadFlyThroughKindWithArt`); in a
// move drawn moving (a strip's hero walks), at rest with the boards in view as the stills draw
// them (11.4, 11.5). The worker only lays the slides out by the kind's planes (./fly-through.ts).
import type { ArtboardDocument } from '../../types'
import { loadFlyThroughKindWithArt } from '../../fly-through/load-art'
import { pageShot, type FlyThroughShot } from '../../fly-through/shot'
import type { Picture } from './draw'
import type { VideoFlyThrough } from './fly-through-frames'

/** how the picture at a moment is drawn: a move's way, and the document for a rest's boards */
export interface StillAt {
  moving?: -1 | 1
  doc?: ArtboardDocument
}

/**
 * The still's shot at rest at stop `t` of `doc`: the fly-through of the export with the other
 * boards' slides as faces (11.5); undefined between stops or where no slide can be drawn
 */
export function restShot(
  doc: ArtboardDocument,
  vs: VideoFlyThrough,
  t: number,
): FlyThroughShot | undefined {
  if (!Number.isInteger(t)) return undefined
  const page = doc.pages.find((p) => p.id === vs.track.stops[t]?.id)
  const shot = page && pageShot(doc, page, 'still')
  return shot?.faces ? { ...shot, flyThrough: vs.flyThrough, t } : undefined
}

/** the fly-through at `t` as a data URL of the page's frame: in a move moving, at rest with its boards */
export async function flyThroughStillUrl(
  vs: VideoFlyThrough,
  t: number,
  { moving, doc }: StillAt = {},
): Promise<string> {
  const size = { width: vs.track.width, height: vs.track.height }
  const shot = !moving && doc ? restShot(doc, vs, t) : undefined
  if (shot) return (await import('../../fly-through/still')).flyThroughStill(shot, size)
  const kind = await loadFlyThroughKindWithArt(vs.flyThrough.kind)
  return kind.still(vs.flyThrough, vs.track, t, size, moving)
}

/**
 * The fly-through at `t` as a picture of the page's frame (page px) at `scale` output px per page
 * px: the kind's still, drawn on the page (a still may need the DOM or WebGL)
 */
export async function flyThroughPicture(
  vs: VideoFlyThrough,
  t: number,
  scale: number,
  at: StillAt = {},
): Promise<Picture> {
  const { width, height } = vs.track
  const image = new Image()
  image.src = await flyThroughStillUrl(vs, t, at)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { image: await createImageBitmap(canvas), rect: { x: 0, y: 0, w: width, h: height } }
}
