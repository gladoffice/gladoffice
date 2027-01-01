// SPDX-License-Identifier: Apache-2.0
// Living Photo for agents (docs/spec/living-photo.md, 2.1): the picture field `living` of
// updateElement and addElement. The clock step comes and goes with it, as in the panel.
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import {
  cleanLiving,
  LAYER_ORDER,
  presetLayers,
  PRESETS,
  type LivingPhoto,
  type PresetId,
} from '@gladoffice/living-photo'
import { effectsOf, freshEffect, setEffects } from '../animation/effects'
import { livingSeed, livingStep } from '../animation/living'
import type { CanvasElement } from '../types'

const share = z.number().min(0).max(1)

export const livingField = z
  .object({
    preset: z.enum(Object.keys(PRESETS) as [PresetId, ...PresetId[]]).optional(),
    layers: z.array(z.record(z.string(), z.unknown())).min(1).optional(),
    horizon: share.optional(),
    sun: z.tuple([share, share]).nullable().optional(),
    seed: z.number().int().min(0).optional(),
  })
  .strict()
  .nullable()
export type LivingField = z.infer<typeof livingField>

export const LIVING_GUIDE =
  "  living (an image with a photo; null removes it): a Living Photo, the photo in a seamless loop. {preset: sea|lake|river|sky|night} is enough; without one, sea. horizon 0..1 of the photo's height (water below it, sky above; 0.5): look at the photo and set it. sun [x, y] 0..1 of the photo, null: none (glow and rays need it). layers replaces the preset's, one of each kind at most: {kind: water, mode waves|ripples|flow, amount, speed, scale, angle}, {kind: clouds, amount, speed, drift}, {kind: glow|rays|fog|depth|push, amount}, {kind: sparkle, amount, count}, {kind: grade, vignette, grain}; amounts 0..1, speed 0.25..4, scale 0.5..2. It adds the effect living-photo, whose duration is the loop's length (15000 ms; setAnimation changes it). depth (in no preset): near things sway more than far ones; it needs a true horizon. Masks painted in the editor stay."

/** writes `living` on a picture, over what it has; a message when it cannot */
export function writeLiving(el: CanvasElement, set: LivingField): string | null {
  if (el.type !== 'image') return 'living is for images'
  const steps = effectsOf(el).filter((a) => a.effect !== 'living-photo')
  if (!set) {
    delete el.living
    setEffects(el, steps)
    return null
  }
  if (!el.src) return 'living needs a photo (set src first)'
  const { preset, ...own } = set
  const was: LivingPhoto = el.living ?? {
    v: 1,
    seed: livingSeed(el.id),
    layers: presetLayers('sea'),
  }
  const next = { ...was, ...(preset ? { layers: presetLayers(preset) } : {}), ...own }
  const living = cleanLiving(next)
  if (!living || living.layers.length !== next.layers.length)
    return `living.layers: one layer of each kind at most, kind one of ${LAYER_ORDER.join(', ')}`
  el.living = living
  if (!livingStep(el)) setEffects(el, [...effectsOf(el), freshEffect('living-photo', 0, 'loop')])
  return null
}

/** `writeLiving` for an op */
export function setLiving(el: CanvasElement, set: LivingField): void {
  const refused = writeLiving(el, set)
  if (refused) throw new OpError(refused)
}
