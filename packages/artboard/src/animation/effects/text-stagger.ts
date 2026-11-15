// SPDX-License-Identifier: Apache-2.0
// The stagger's default of text rise, text focus and text pop (docs/spec/motion.md, 9.35):
// it depends on the step's split, so the registry holds none; the Animate panel shows this.
import type { EffectContext } from '../registry'
import { blurStagger } from './text-blur'
import { popStagger } from './text-pop'
import { riseStagger } from './text-rise'

const STAGGER: Record<string, (by: EffectContext['split']) => number> = {
  'text-rise': riseStagger,
  'text-blur': blurStagger,
  'text-pop': popStagger,
}

/** the ms between segments `effect` plays with by `split` when its step sets none */
export const staggerDefault = (effect: string, split: EffectContext['split']): number | undefined =>
  STAGGER[effect]?.(split)
