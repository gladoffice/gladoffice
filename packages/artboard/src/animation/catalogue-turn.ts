// SPDX-License-Identifier: Apache-2.0
import type { CatalogueRow } from './catalogue'
import { angle, choice, range } from './catalogue-params'
import { KEYFRAME_REST } from './effects/keyframes'
import { HINGES } from './turn3d'

export const CARD_FLIP_AXES = [
  { value: 'y', label: 'Vertical axis' },
  { value: 'x', label: 'Horizontal axis' },
]

export const CUSTOM_MOTION: CatalogueRow = {
  id: 'keyframes',
  group: 'emphasis',
  label: 'Custom motion',
  description: 'Plays its own keyframes: moves, scales, turns and fades.',
}

export const TURN_DEFAULTS = { depth: KEYFRAME_REST.perspective, hinge: HINGES[0].value }

export function turnRow(hinge: string): CatalogueRow {
  const options = HINGES.some((o) => o.value === hinge)
    ? HINGES
    : [...HINGES, { value: hinge, label: 'Custom' }]
  return {
    ...CUSTOM_MOTION,
    label: '3D turn',
    params: [
      angle('turn', 'Turn', 5, 360),
      range('depth', 'Depth', 300, 5000, 50, 'px'),
      choice('hinge', 'Hinge', options),
    ],
  }
}
