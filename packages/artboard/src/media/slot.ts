// SPDX-License-Identifier: Apache-2.0
// Slots for the user's material (docs/spec/video.md, 11, Slots): a picture frame marked
// `slot`, empty or holding a sample, filled in place by a picture or a video. Pure, no DOM.
import type { CanvasElement, ImageElement, MediaElement } from '../types'
import { dropGeneratedMark, dropLibraryAlt } from '../utils/crop'

type SlotKind = NonNullable<ImageElement['slot']>
const KINDS = new Set<unknown>(['picture', 'video', 'screenshot'] satisfies SlotKind[])

/** a frame left for the user's material: empty, or holding a sample picture */
export const isSlot = (
  el: CanvasElement | null | undefined,
): el is ImageElement & { slot: SlotKind } => el?.type === 'image' && KINDS.has(el.slot)

/** a slot as `design read` shows it: empty, or its sample (its library picture's name) */
export const slotSummary = (el: ImageElement & { slot: SlotKind }, src: string): string =>
  el.src ? `(${el.slot} slot, sample: ${el.picture ?? src})` : `(empty ${el.slot} slot)`

/** the reader's rule: a slot only on a picture, of a known kind; a fit only 'cover' */
export function sanitizeSlot(el: CanvasElement): void {
  const e = el as unknown as Record<string, unknown>
  if (e.slot !== undefined && !isSlot(el)) delete e.slot
  if (e.fit !== undefined && !(el.type === 'media' && e.fit === 'cover')) delete e.fit
}

/** a picture's own fields, which a video does not have */
const PICTURE_ONLY = [
  'src',
  'slot',
  'picture',
  'pictureOrigin',
  'zoom',
  'equation',
  'naturalAspect',
  'cropX',
  'cropY',
  'cropScale',
  'stretch',
  'radius',
  'mask',
  'flipH',
  'flipV',
  'filters',
  'recolor',
  'shadow',
  'borderColor',
  'borderWidth',
  'generated',
  'glow',
  'softEdge',
  'reflection',
] as const

/** the video a frame becomes: its file's fields */
export type VideoSource = Pick<MediaElement, 'src' | 'mimeType' | 'poster' | 'duration'>

/**
 * The frame turned into a video element in place (the same object, so it keeps its place
 * in its list): its id, box, effects, time, layout and own clip stay; a corner radius
 * becomes its clip shape; the clip covers its box.
 */
export function becomeVideo(frame: ImageElement, video: VideoSource): MediaElement {
  const { radius } = frame
  const el = frame as unknown as Record<string, unknown>
  for (const key of PICTURE_ONLY) delete el[key]
  const media = el as unknown as MediaElement
  Object.assign(media, { type: 'media', kind: 'video', src: video.src, mimeType: video.mimeType })
  if (video.poster) media.poster = video.poster
  if (video.duration) media.duration = video.duration
  media.fit = 'cover'
  if (!media.clipShape && radius === 'circle') media.clipShape = { ellipse: [50, 50, 50, 50] }
  else if (!media.clipShape && typeof radius === 'number' && radius > 0)
    media.clipShape = { inset: [0, 0, 0, 0], round: radius }
  return media
}

/**
 * The frame turned into an audio element in place, as Insert › Audio makes one: its id,
 * box, effects, time and layout stay (docs/spec/agent-editors.md, The user's files).
 */
function becomeAudio(frame: ImageElement, src: string, mimeType: string): MediaElement {
  const el = frame as unknown as Record<string, unknown>
  for (const key of PICTURE_ONLY) delete el[key]
  Object.assign(el, { type: 'media', kind: 'audio', src, mimeType })
  return el as unknown as MediaElement
}

/** the video or audio type of a `data:video/…` or `data:audio/…` URL, else null */
const mediaMime = (src: string): string | null =>
  /^data:((?:video|audio)\/[a-z0-9.+-]+)[;,]/i.exec(src)?.[1]?.toLowerCase() ?? null

/**
 * An image's new source as `updateElement` writes it (docs/spec/agent-editors.md): it is no
 * longer the library or generated picture it showed, nor a slot; a video makes it a video
 * element, a sound an audio element. `described`: the same edit gave it its `alt`.
 */
export function newImageSource(el: ImageElement, described = false): void {
  if (!described) dropLibraryAlt(el)
  delete el.picture
  delete el.pictureOrigin
  delete el.slot
  dropGeneratedMark(el)
  const mime = mediaMime(el.src)
  if (mime?.startsWith('audio/')) becomeAudio(el, el.src, mime)
  else if (mime) becomeVideo(el, { src: el.src, mimeType: mime })
}
