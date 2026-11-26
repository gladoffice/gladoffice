// SPDX-License-Identifier: Apache-2.0
import type { ElementAnimation } from '../types'
import { effectLabelKey } from './catalogue'
import { animationKind, type AnimationKind } from './effects'
import { parseKeyframes } from './effects/keyframes'
import { peakTurn } from './turn3d'

/** The name of a step in the Animate panel's element and page lists. */
export function stepName(anim: Pick<ElementAnimation, 'effect' | 'params'>): {
  kind: AnimationKind
  label: string
} {
  if (anim.effect !== 'keyframes') {
    return { kind: animationKind(anim.effect), label: effectLabelKey(anim.effect) }
  }
  const keys = parseKeyframes(anim.params?.kf)
  const opacities = keys.flatMap((k) => (k.opacity === undefined ? [] : [k.opacity]))
  const start = opacities[0] ?? 1
  const end = opacities.at(-1) ?? 1
  let kind: AnimationKind = 'emphasis'
  if (start <= 0.1 && end >= 0.9) kind = 'entrance'
  else if (start >= 0.9 && end <= 0.1) kind = 'exit'
  return { kind, label: peakTurn(keys) > 0 ? '3D turn' : 'Custom motion' }
}
