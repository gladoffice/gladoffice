// SPDX-License-Identifier: Apache-2.0
// The ready motion of a placed SVG asset (docs/spec/svg-asset-library.md, 10, The Motion menu):
// told from its parts' Custom motion steps, and written to them. Loaded with the swatch controls.
import { effectsOf, setEffects } from '../animation/effects'
import type { ElementAnimation, GroupElement } from '../types'

/** a ready motion: the Custom motion step of each part that moves, by the part's name */
export interface AssetMotion {
  id: string
  steps: ReadonlyMap<string, ElementAnimation>
}

/** the asset group's parts a motion plays on: a bone's, with the pivot it turns about */
export const motionParts = (group: GroupElement): GroupElement[] =>
  group.children.filter(
    (el): el is GroupElement =>
      el.type === 'group' && !!el.pivot && !!group.assetRig?.bones[el.name ?? ''],
  )

const isMotion = (a: ElementAnimation) => a.effect === 'keyframes'

/** The id of the motion the parts have, '' for none, undefined when that cannot be told. */
export function motionOf(group: GroupElement, motions: readonly AssetMotion[]): string | undefined {
  const parts = motionParts(group).map((el) => ({
    name: el.name!,
    own: effectsOf(el).filter(isMotion),
  }))
  if (parts.every(({ own }) => !own.length)) return ''
  const fits = motions.filter(({ steps }) =>
    parts.every(({ name, own }) => {
      const step = steps.get(name)
      if (!step) return !own.length
      return (
        own.length === 1 && own[0]!.duration === step.duration && own[0]!.trigger === step.trigger
      )
    }),
  )
  return fits.length === 1 ? fits[0]!.id : undefined
}

/** Give the asset group (an immer draft) `motion` in place of the one it has, or none. */
export function setAssetMotion(group: GroupElement, motion?: AssetMotion): void {
  for (const part of motionParts(group)) {
    const step = motion?.steps.get(part.name!)
    const rest = effectsOf(part).filter((a) => !isMotion(a))
    setEffects(part, step ? [...rest, { ...step }] : rest)
  }
}
