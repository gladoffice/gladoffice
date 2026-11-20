// SPDX-License-Identifier: Apache-2.0
// Living Photo in the artboard (docs/spec/living-photo.md, 2 and 3.2): which pictures are
// living, the crop and the plan the runtime draws. Pure and light: no runtime here (the
// runtime loads on use, living-runtime.ts).
import { cleanLiving, livingPlan, PERIOD, type LivingPlan } from '@gladoffice/living-photo'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import type { CanvasElement, ElementAnimation, ImageElement } from '../types'
import { cropGeometry } from '../utils/crop'
import { effectsOf } from './effects'
import { fnv1a } from './random'

/** the picture as the `living-photo` effect sees it (registry.ts EffectContext.image) */
export interface LivingContext {
  src: string
  /** the part of the photo the box shows, uncropped photo coordinates 0–1: x, y, w, h */
  crop: [number, number, number, number]
  living?: ImageElement['living']
}

/** `.glad` reading (gladoffice-file.ts): a picture's `living` cleaned, or dropped */
export function sanitizeLiving(e: Record<string, unknown>): void {
  if (e.living === undefined) return
  const living = cleanLiving(e.living)
  if (living) e.living = living
  else delete e.living
}

/** the picture's `living-photo` step, if it has one */
export const livingStep = (el: CanvasElement): ElementAnimation | undefined =>
  effectsOf(el).find((a) => a.effect === 'living-photo')

/**
 * Whether the picture is living here: Living Photo is on, it shows a photo, and it has
 * `living` or a `living-photo` step. Off, a picture with `living` is a plain picture.
 */
export const isLiving = (el: CanvasElement, on = FEATURE_LIVING): el is ImageElement =>
  on && el.type === 'image' && !!el.src && (!!el.living || !!livingStep(el))

/**
 * The part of the photo the box shows (uncropped photo coordinates 0–1), mirrored with the
 * picture's flips: the live canvas and the still sit in the box under the same flip
 * transform as the photo.
 */
export function livingCrop(el: ImageElement): [number, number, number, number] {
  const g = cropGeometry(el)
  const w = Math.min(1, el.width / g.imgW)
  const h = Math.min(1, el.height / g.imgH)
  let x = Math.max(0, -g.left / g.imgW)
  let y = Math.max(0, -g.top / g.imgH)
  if (el.flipH) x = Math.max(0, 1 - x - w)
  if (el.flipV) y = Math.max(0, 1 - y - h)
  return [x, y, w, h]
}

/** the effect context's picture (timeline-compile.ts): only on an image */
export const livingContext = (el: { type: string }): { image?: LivingContext } => {
  if (el.type !== 'image') return {}
  const img = el as ImageElement
  return {
    image: { src: img.src, crop: livingCrop(img), ...(img.living ? { living: img.living } : {}) },
  }
}

/** the seed of a picture without its own: FNV-1a of its id (living-photo.md, 3.1) */
export const livingSeed = (id: string) => fnv1a(id)

/**
 * The plan of a picture (its `living-photo` step's period and still, else the defaults):
 * what the still, the video export and the panel's preview hand the runtime.
 */
export function elementLivingPlan(el: ImageElement, repeat?: number): LivingPlan {
  const step = livingStep(el)
  const still = Number(step?.params?.still ?? 0)
  return livingPlan(el.living, {
    src: el.src,
    crop: livingCrop(el),
    period: step?.duration ?? PERIOD.default,
    still: Number.isFinite(still) ? still : 0,
    seed: livingSeed(el.id),
    ...(repeat ? { repeat } : {}),
  })
}
