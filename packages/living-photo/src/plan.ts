// SPDX-License-Identifier: Apache-2.0
// The plan the runtime draws (docs/spec/living-photo.md, 3.1) and the presets' layers.
// Pure: no DOM.
import { cleanLiving } from './clean'
import {
  DEFAULT_LAYERS,
  type LivingLayer,
  type LivingPhoto,
  type LivingPlan,
  PERIOD,
  PRESET_WATER,
  PRESETS,
  type PlanInput,
  type PresetId,
} from './types'

/** a preset's layers at their defaults, the water in the preset's mode */
export function presetLayers(id: PresetId): LivingLayer[] {
  return PRESETS[id].map((kind) => {
    const layer = { ...DEFAULT_LAYERS[kind] } as LivingLayer
    if (layer.kind === 'water') layer.mode = PRESET_WATER[id] ?? layer.mode
    return layer
  })
}

const unit = (n: number) => Math.min(1, Math.max(0, n))

/**
 * The compact plan for one picture. A missing or invalid `living` (a `living-photo` step
 * on a plain image) plays the `sea` preset.
 */
export function livingPlan(living: LivingPhoto | undefined, input: PlanInput): LivingPlan {
  const clean = cleanLiving(living)
  const layers = clean ? clean.layers : presetLayers('sea')
  const l: LivingPlan['l'] = {}
  for (const layer of layers) (l as Record<string, LivingLayer>)[layer.kind] = layer
  const p = Number.isFinite(input.period) ? input.period : PERIOD.default
  const d = Math.min(PERIOD.max, Math.max(PERIOD.min, p))
  const still = input.still !== undefined && Number.isFinite(input.still) ? input.still : 0
  const c = input.crop ?? [0, 0, 1, 1]
  const x = unit(c[0])
  const y = unit(c[1])
  const ownSeed = living && typeof living.seed === 'number' && Number.isFinite(living.seed)
  const plan: LivingPlan = {
    src: input.src,
    cr: [x, y, Math.max(1e-4, Math.min(1 - x, c[2])), Math.max(1e-4, Math.min(1 - y, c[3]))],
    hz: clean?.horizon ?? 0.5,
    sun: clean?.sun ?? null,
    d,
    st: ((still % d) + d) % d,
    sd: ownSeed && clean ? clean.seed : Math.max(0, Math.floor(input.seed)) >>> 0,
    l,
  }
  if (clean?.masks) plan.m = clean.masks
  if (input.repeat !== undefined && input.repeat > 0) plan.r = input.repeat
  return plan
}
