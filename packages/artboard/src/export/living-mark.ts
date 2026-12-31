// SPDX-License-Identifier: Apache-2.0
// What a .pptx keeps of a living picture beside its photo and masks, so that it opens as one
// again (docs/spec/living-photo.md, 5, PowerPoint): its layers, its clock, and for a clip the look
// of the picture it was drawn from.
import { cleanLiving, PERIOD } from '@gladoffice/living-photo'
import { freshEffect, nextOrder, setEffects, effectsOf } from '../animation/effects'
import { livingStep } from '../animation/living'
import type { CanvasElement, ImageElement } from '../types'

/** where a clip made of a living picture holds that picture (`CanvasElement.extensions`) */
export const LIVING_SOURCE_KEY = 'com.gladoffice.living'

/** the living picture a clip was made of */
export const livingSource = (el: CanvasElement) =>
  el.extensions?.[LIVING_SOURCE_KEY] as ImageElement | undefined

const NUMBERS = ['cropX', 'cropY', 'cropScale', 'naturalAspect', 'borderWidth'] as const
const FLAGS = ['flipH', 'flipV'] as const

/** the picture's settings as text, without photo, masks, place and label; undefined: none */
export function livingMark(el: ImageElement): string | undefined {
  if (!el.living) return undefined
  const { masks: _masks, ...living } = el.living
  const { duration, delay, params } = livingStep(el) ?? {}
  const look = Object.fromEntries(
    [...NUMBERS, ...FLAGS, 'borderColor', 'filters'].map((k) => [k, el[k as keyof ImageElement]]),
  )
  return JSON.stringify({ living, step: { duration, delay, still: params?.still }, look })
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/**
 * Makes `el` the living picture that `text` (`livingMark`'s) describes; false, and `el` as it was,
 * when it describes none. `look`: also how the photo lies in its box.
 */
export function readLivingMark(
  el: ImageElement,
  text: string,
  masks: string | undefined,
  look: boolean,
): boolean {
  let read: Record<'living' | 'step' | 'look', Record<string, unknown> | undefined>
  try {
    read = JSON.parse(text)
  } catch {
    return false
  }
  const living = cleanLiving({ ...read?.living, masks })
  if (!living) return false
  el.living = living
  const { duration, delay, still } = read.step ?? {}
  const step = freshEffect('living-photo', nextOrder([el]), 'loop')
  if (finite(duration)) step.duration = Math.min(PERIOD.max, Math.max(PERIOD.min, duration))
  if (finite(delay) && delay > 0) step.delay = delay
  if (finite(still)) step.params = { still }
  setEffects(el, [...effectsOf(el), step])
  if (!look || !read.look) return true
  const from = read.look
  for (const k of NUMBERS) if (finite(from[k])) el[k] = from[k]
  for (const k of FLAGS) if (typeof from[k] === 'boolean') el[k] = from[k]
  if (typeof from.borderColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(from.borderColor))
    el.borderColor = from.borderColor
  const filters = Object.entries(from.filters ?? {}).filter(([, v]) => finite(v))
  if (filters.length) el.filters = { ...el.filters, ...Object.fromEntries(filters) }
  return true
}
