// SPDX-License-Identifier: Apache-2.0
// What of a recorded talk is played, and the presenter's camera picture in it
// (docs/spec/editors/design-slide-tools.md, Record a talk): what is recorded, and where it stands
// on a slide.
import type { ClipShape } from '../animation/clip-shape'
import type { ArtboardDocument } from '../types'
import type { TalkCameraLook, TalkRecording, TalkSlide } from '../types-show'
import { SCENE_MIN } from '../video/model'

/** a slide on show from `from` to `to`, ms on the recording's clock */
export interface Visit {
  slide: TalkSlide
  index: number
  from: number
  to: number
}

/**
 * The times of the talk that are played, one after another. One too short for a scene is covered
 * by the one before it; that of a slide deleted since is left out, with what was said then.
 */
export function visits(doc: ArtboardDocument, { slides, duration }: TalkRecording): Visit[] {
  const found = slides.map((slide, k) => ({
    slide,
    index: doc.pages.findIndex((p) => p.id === slide.page),
    length: (slides[k + 1]?.at ?? duration) - slide.at,
  }))
  const long = found.filter((v) => v.index < 0 || v.length >= SCENE_MIN)
  const kept = long.length ? long : found.slice(-1)
  return kept
    .map(({ slide, index }, k) => ({
      slide,
      index,
      from: k ? slide.at : 0,
      to: kept[k + 1]?.slide.at ?? duration,
    }))
    .filter((v) => v.index >= 0)
}

/** ms of the talk that are played */
export const talkLength = (doc: ArtboardDocument, talk: TalkRecording): number =>
  visits(doc, talk).reduce((sum, { from, to }) => sum + to - from, 0)

/** a corner's worth of picture, small enough to keep in the presentation */
export const CAMERA_VIDEO: MediaTrackConstraints = {
  width: { ideal: 640 },
  height: { ideal: 360 },
  frameRate: { ideal: 24, max: 30 },
}
export const CAMERA_BITS = 500_000
/** ms: a scene's camera file begins at a key frame, at most this long before the scene does */
export const CAMERA_KEYS = 1000
/** what a minute of it adds, in MB as shown */
export const CAMERA_MB_A_MINUTE = 4
/** bytes of picture a talk keeps: about 50 minutes */
export const CAMERA_MAX_BYTES = 200 * 1024 * 1024

/** how it stands when the file says nothing */
export const CAMERA_LOOK = { corner: 'bottom-right', size: 'medium', shape: 'rectangle' } as const

/** the picture's width as a share of the slide's, its distance from the edges too */
const WIDTH = { small: 0.15, medium: 0.22, large: 0.3 }
const MARGIN = 0.02

/**
 * Its clips without what was recorded on the slides it is hidden on and those deleted since,
 * `offset` ms into the source: a slide too short for a scene is part of the one before it, where
 * the picture is shown, and a clip's last picture may stand for a moment after it.
 */
export function cameraClips(
  { pages }: Pick<ArtboardDocument, 'pages'>,
  { camera, slides, duration }: TalkRecording,
) {
  const shown = new Set(pages.map((p) => p.id).filter((id) => !camera?.hidden?.includes(id)))
  const gone = slides.flatMap(({ page, at }, k) =>
    shown.has(page) ? [] : [{ from: at, to: slides[k + 1]?.at ?? duration }],
  )
  return gone.reduce(
    (clips, { from, to }) =>
      clips.flatMap((clip) => {
        const end = clip.at + clip.duration
        const at = Math.max(clip.at, to)
        return [
          from < end ? { ...clip, duration: from - clip.at, cut: true } : clip,
          { ...clip, at, offset: clip.offset + at - clip.at, duration: end - at },
        ].filter((part) => part.duration > 0)
      }),
    (camera?.clips ?? []).map((clip) => ({ ...clip, offset: 0, cut: false })),
  )
}

/** height over width of the shapes that are no rectangle: a hexagon's sides are equal */
const TALL = { round: 1, hexagon: Math.sqrt(3) / 2, heart: 1 }

const HEXAGON = [25, 0, 75, 0, 100, 50, 75, 100, 25, 100, 0, 50]
/** the right half of PowerPoint's heart, from its notch to its tip */
const HEART = [
  ...[50, 25, 60.4, 8.2, 71.9, 1.8, 83.4, 2.3, 93.4, 8.8, 99.6, 21.5, 98.7, 40.8, 84.2, 67.9],
  ...[50, 100],
]
/** its left half, from the tip back up */
const MIRRORED = HEART.flatMap((x, k) => (k % 2 ? [] : [[100 - x, HEART[k + 1]!]]))
  .slice(1, -1)
  .reverse()
  .flat()

/** the picture's outline in a box of this height, px */
export function cameraOutline({ shape }: TalkCameraLook, height: number): ClipShape {
  if (shape === 'round') return { circle: [50, 50, 50] }
  if (shape === 'hexagon') return { polygon: HEXAGON }
  if (shape === 'heart') return { polygon: [...HEART, ...MIRRORED] }
  return { inset: [0, 0, 0, 0], round: Math.round(height * 0.08) }
}

/** the picture's box on a slide of this size */
export function cameraBox(look: TalkCameraLook, slide: { width: number; height: number }) {
  const { corner, size, shape, place } = { ...CAMERA_LOOK, ...look }
  const wide = Math.round(WIDTH[size] * slide.width)
  const width = shape === 'rectangle' ? wide : Math.round(wide * 0.75)
  const height = Math.round(shape === 'rectangle' ? (wide * 9) / 16 : width * TALL[shape])
  if (place) {
    const [x, y] = [place[0] * (slide.width - width), place[1] * (slide.height - height)]
    return { x: Math.round(x), y: Math.round(y), width, height }
  }
  const margin = Math.round(MARGIN * slide.width)
  return {
    x: corner.endsWith('left') ? margin : slide.width - margin - width,
    y: corner.startsWith('top') ? margin : slide.height - margin - height,
    width,
    height,
  }
}

/** where a picture in its corner is, as a `place` */
export function placeOf(
  look: TalkCameraLook,
  slide: { width: number; height: number },
): [number, number] {
  const { x, y, width, height } = cameraBox(look, slide)
  const share = (at: number, room: number) => Math.round((at / room) * 100) / 100
  return [share(x, slide.width - width), share(y, slide.height - height)]
}

/** changes how the picture is shown; a value at its default is left out, as the file writes it. A
 * corner takes it from its place. */
export function setCameraLook(
  camera: NonNullable<TalkRecording['camera']>,
  look: Readonly<TalkCameraLook>,
): void {
  for (const key of ['corner', 'size', 'shape'] as const) {
    if (look[key] === undefined) continue
    if (look[key] === CAMERA_LOOK[key]) delete camera[key]
    else Object.assign(camera, { [key]: look[key] })
  }
  if (look.place) camera.place = [...look.place]
  else if (look.corner) delete camera.place
}

/** the slides shown without the picture, as page ids */
export function setCameraHidden(
  { recording }: Pick<ArtboardDocument, 'recording'>,
  pages: readonly string[],
): void {
  const camera = recording!.camera!
  if (pages.length) camera.hidden = [...pages]
  else delete camera.hidden
}

/** the bytes a recording's sound and picture take in the file */
export const recordingBytes = ({ voice = [], camera }: TalkRecording): number =>
  [...voice, ...(camera?.clips ?? [])].reduce(
    (sum, { src }) => sum + Math.floor(((src.length - src.indexOf(',') - 1) * 3) / 4),
    0,
  )

/** what the assistant and the command line read of a recording */
export const recordingSummary = (doc: ArtboardDocument, talk: TalkRecording) => {
  const { camera } = talk
  const played = { duration: talkLength(doc, talk), slides: visits(doc, talk).length }
  if (!camera) return played
  const { corner, size, shape, place, hidden = [] } = camera
  const without = hidden.map((id) => doc.pages.findIndex((page) => page.id === id))
  return {
    ...played,
    camera: {
      ...CAMERA_LOOK,
      ...(corner && { corner }),
      ...(size && { size }),
      ...(shape && { shape }),
      ...(place && { corner: undefined, place }),
      hidden: without.filter((index) => index >= 0),
    },
  }
}
