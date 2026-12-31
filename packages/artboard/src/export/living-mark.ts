// SPDX-License-Identifier: Apache-2.0
// What a .pptx keeps of a living picture, so that it opens as one again and a save knows whether
// its clip still shows it (docs/spec/living-photo.md, 5, PowerPoint).
import { cleanLiving, PERIOD } from '@gladoffice/living-photo'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { effectsOf, freshEffect, nextOrder, setEffects } from '../animation/effects'
import { livingStep } from '../animation/living'
import type { ArtboardDocument, CanvasElement, ImageElement, MediaElement } from '../types'
import { validStretch } from '../utils/crop'

interface LivingMark {
  /** JSON in Base64 */
  settings: string
  photo: string
  masks?: string
}

/** an element as a .pptx is written: a living picture, as its clip or photo there, has its mark */
export type InFile = CanvasElement & { livingMark?: LivingMark }

/** what is no setting: the shape has it, the canvas measures it, or the mark has it by itself */
const APART = new Set(
  (
    'id type x y width height rotation name alt link hidden locked animation animations ' +
    'naturalAspect extensions src living'
  ).split(' '),
)

/** the mark of a living picture, made from all of it; undefined for one that does not move */
export function livingMark(el: ImageElement): LivingMark | undefined {
  const step = el.src && livingStep(el)
  if (!step) return undefined
  const { masks, ...living } = cleanLiving(el.living) ?? {}
  const { duration, delay, params } = step
  const look = Object.entries(el).filter(([key]) => !APART.has(key))
  const settings = JSON.stringify({
    ...(el.living ? { living } : {}),
    step: { duration, delay, params },
    look: Object.fromEntries(look.sort(([a], [b]) => (a < b ? -1 : 1))),
    // a clip stretches to a box of another shape, the photo is cut to it
    aspect: Math.round((100 * el.width) / el.height),
  })
  return { settings: toBase64(new TextEncoder().encode(settings)), photo: el.src, masks }
}

/** `el` as it is in the file: the film and playback of `clip`, if it is one, all else its own */
export function inFile(el: ImageElement, livingMark: LivingMark, clip?: CanvasElement): InFile {
  if (clip?.type !== 'media') return { ...el, livingMark } as InFile
  const { id, x, y, width, height, rotation, name, alt, link, hidden } = el
  const own = { id, x, y, width, height, rotation, name, alt, link, hidden, livingMark }
  const out: InFile = { ...clip, ...own }
  const play = effectsOf(clip).filter((a) => a.effect === 'play')
  setEffects(out, [...play, ...effectsOf(el).filter((a) => a.effect !== 'living-photo')])
  return out
}

/** `doc` with each picture as `as` has it, where it has one */
export function withPictures(
  doc: ArtboardDocument,
  as: (el: ImageElement) => CanvasElement | undefined,
): ArtboardDocument {
  const each = (el: CanvasElement): CanvasElement =>
    el.type === 'group'
      ? { ...el, children: el.children.map(each) }
      : (el.type === 'image' && as(el)) || el
  return { ...doc, pages: doc.pages.map((p) => ({ ...p, elements: p.elements.map(each) })) }
}

/** an opened deck as its file has it, with `clips` (`PptxSource.living`) for their pictures */
export const livingInFile = (doc: ArtboardDocument, clips: Record<string, MediaElement>) =>
  withPictures(doc, (el) => {
    const mark = livingMark(el)
    return mark && inFile(el, mark, clips[el.id])
  })

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * Makes `el` the living picture that `settings` (a mark's) describes; false, and `el` as it was,
 * when it describes none. `look`: also how the photo lies in its box, which a clip does not say.
 */
export function readLivingMark(
  el: ImageElement,
  settings: string,
  masks: string | undefined,
  look: boolean,
): boolean {
  let read: Partial<Record<'living' | 'step' | 'look', Record<string, unknown>>>
  try {
    read = JSON.parse(new TextDecoder().decode(fromBase64(settings)))
  } catch {
    return false
  }
  const living = cleanLiving({ ...read?.living, masks })
  if (!read?.step || (read.living && !living)) return false
  if (living) el.living = living
  const { duration, delay, params } = read.step
  const still = (params as Record<string, unknown> | undefined)?.still
  const step = freshEffect('living-photo', nextOrder([el]), 'loop')
  if (finite(duration)) step.duration = Math.min(PERIOD.max, Math.max(PERIOD.min, duration))
  if (finite(delay) && delay > 0) step.delay = delay
  if (finite(still)) step.params = { still }
  setEffects(el, [...effectsOf(el), step])
  if (!look || !read.look) return true
  const from = read.look
  for (const k of ['cropX', 'cropY', 'cropScale', 'borderWidth'] as const)
    if (finite(from[k])) el[k] = from[k]
  for (const k of ['flipH', 'flipV'] as const) if (typeof from[k] === 'boolean') el[k] = from[k]
  if (validStretch(from.stretch)) el.stretch = from.stretch
  if (typeof from.borderColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(from.borderColor))
    el.borderColor = from.borderColor
  const filters = Object.entries(from.filters ?? {}).filter(([, v]) => finite(v))
  if (filters.length) el.filters = { ...el.filters, ...Object.fromEntries(filters) }
  return true
}
