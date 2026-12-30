// SPDX-License-Identifier: Apache-2.0
// PowerPoint's ids of an effect this engine writes, and the effect of such ids
// (docs/spec/pptx-mapping.md, Animation presets).
import { ANIM_PRESET_KINDS, animPresetOf, animVariantsById } from '../anim-presets'
import type { SlideAnimation } from '../animation'

/** The effects animation.ts writes by hand that an editor may know by their preset only */
const HAND: Partial<Record<SlideAnimation['effect'], NonNullable<SlideAnimation['preset']>>> = {
  splitIn: { cls: 'entr', id: 16, sub: 21 },
  bounce: { cls: 'entr', id: 26, sub: 0 },
  flipIn: { cls: 'entr', id: 30, sub: 0 },
  shrink: { cls: 'exit', id: 30, sub: 0 },
}

/** The class, id and subtype of an effect; undefined for the plain ones (a fade, a wipe…). */
export function animIdsOf(a: SlideAnimation): SlideAnimation['preset'] {
  if (a.preset) return a.preset
  if (a.effect === 'motionPath') return { cls: 'path', id: a.pathPreset ?? 0, sub: 0 }
  const def = animPresetOf(a.effect, a.variant)
  return def ? { cls: def.cls, id: def.id, sub: def.sub } : HAND[a.effect]
}

/** The effect these ids are written as, or undefined when this engine writes none. A subtype it
 * has no variant for goes with the effect of the id. */
export function animOfIds(
  preset: NonNullable<SlideAnimation['preset']>,
): Pick<SlideAnimation, 'effect' | 'variant' | 'pathPreset' | 'preset'> | undefined {
  const { cls, id, sub } = preset
  if (cls === 'path') return id && !sub ? { effect: 'motionPath', pathPreset: id } : undefined
  const base = [...ANIM_PRESET_KINDS, ...(Object.keys(HAND) as SlideAnimation['effect'][])].find(
    (effect) => {
      const ids = animIdsOf({ effect } as SlideAnimation)
      return ids?.cls === cls && ids.id === id
    },
  )
  if (base && animIdsOf({ effect: base } as SlideAnimation)!.sub === sub) return { effect: base }
  const option = animVariantsById(cls, id).find(({ def }) => def.sub === sub)
  if (option) return { effect: option.kind as SlideAnimation['effect'], variant: option.variant }
  return base && { effect: base, preset }
}
