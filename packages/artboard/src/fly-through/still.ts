// SPDX-License-Identifier: Apache-2.0
// A fly-through's still at a driver value (docs/spec/fly-through.md, 2.2): made by its kind once,
// cached by the fly-through's content hash, the stops, t, the size and the slide pictures.
import { escapeMarkup } from '@gladoffice/platform/escape'
import { fnv1a } from '../animation/random'
import { perspectiveOf, planeMatrix } from '../export/video/fly-through-frames'
import type { FlyThrough } from '../types-fly-through'
import { svgDataUrl } from '../utils/generated-icon'
import { restPlanes } from './kind'
import { loadFlyThroughKindWithArt as loadFlyThroughKind } from './load-art'
import { canvasOf, slidesOf } from './slides'
import type { FlyThroughShot } from './shot'
import { flyThroughTrack, type Track } from './track'

const hashes = new WeakMap<FlyThrough, number>()
const faceKeys = new WeakMap<NonNullable<FlyThroughShot['faces']>, number>()
let nextFaceKey = 0
const stills = new Map<string, Promise<string>>()
/** stills kept at most (a deck of thumbnails, its exports at a few sizes) */
const KEEP = 400

/** the fly-through's content hash, once per fly-through object (the model's data stays in memory) */
function flyThroughHash(flyThrough: FlyThrough): number {
  let h = hashes.get(flyThrough)
  if (h === undefined) hashes.set(flyThrough, (h = fnv1a(JSON.stringify(flyThrough))))
  return h
}

/** the shot's track over its frame */
export function shotTrack(shot: FlyThroughShot, size: { width: number; height: number }): Track {
  return flyThroughTrack(shot.flyThrough, shot.stops, shot.frame ?? size)
}

/**
 * Draw a still using the supplied track when the output is smaller than the design frame;
 * `moving`: a frame inside a move and its way, so the world is drawn moving (a strip's hero walks, 3.1)
 */
export async function drawStill(
  shot: FlyThroughShot,
  frame: { width: number; height: number },
  track = shotTrack(shot, frame),
  moving?: -1 | 1,
): Promise<string> {
  const { flyThrough, t, faces } = shot
  const front = slidesOf(flyThrough) === 'canvas' ? canvasOf(flyThrough) : undefined
  const [world, canvas] = await Promise.all([
    loadFlyThroughKind(flyThrough.kind),
    front && loadFlyThroughKind('canvas'),
  ])
  const faceTrack = front ? flyThroughTrack(front, shot.stops, track) : track
  const [background, foreground] = await Promise.all([
    world.still(flyThrough, track, t, frame, moving),
    front && canvas?.still(front, faceTrack, t, frame, moving),
  ])
  const planes = faces ? restPlanes(canvas ?? world, faceTrack, t) : []
  if (!foreground && !planes.length) return background

  const { width, height } = frame
  const size = `width="${width}" height="${height}"`
  const imageSize = `${size} preserveAspectRatio="none"`
  const perspective = perspectiveOf({ flyThrough: front ?? flyThrough, track: faceTrack })
  const pictures = await Promise.all(
    planes
      .sort((a, b) => a.z - b.z)
      .map(async (plane) => {
        const src = await faces?.(plane.index)
        if (!src) return ''
        const matrix = planeMatrix(plane.transform, width, height, perspective).join(' ')
        return `<image href="${escapeMarkup(src)}" ${imageSize} transform="matrix(${matrix})" opacity="${plane.opacity}"/>`
      }),
  )
  if (!foreground && !pictures.some(Boolean)) return background
  const image = (src: string) => `<image href="${escapeMarkup(src)}" ${imageSize}/>`
  const layers = image(background) + (foreground ? image(foreground) : '')
  return svgDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 ${width} ${height}">${layers}${pictures.join('')}</svg>`,
  )
}

/** the picture of the shot's fly-through at its t, `size` the frame's CSS px */
export function flyThroughStill(
  shot: FlyThroughShot,
  size: { width: number; height: number },
): Promise<string> {
  const frame = shot.frame ?? size
  const { faces } = shot
  if (faces && !faceKeys.has(faces)) faceKeys.set(faces, ++nextFaceKey)
  const key = [
    flyThroughHash(shot.flyThrough),
    shot.stops.map((s) => s.id).join(','),
    shot.t,
    frame.width,
    frame.height,
    faces && faceKeys.get(faces),
  ].join('|')
  let still = stills.get(key)
  if (!still) {
    still = drawStill(shot, frame)
    // a failed still is made again next time
    still.catch(() => stills.delete(key))
    if (stills.size >= KEEP) stills.delete(stills.keys().next().value!)
    stills.set(key, still)
  }
  return still
}

/** the shot with its still made (the exports: drawn at once when the page mounts) */
export async function withStill(
  shot: FlyThroughShot,
  size: { width: number; height: number },
): Promise<FlyThroughShot> {
  return shot.still ? shot : { ...shot, still: await flyThroughStill(shot, size) }
}
