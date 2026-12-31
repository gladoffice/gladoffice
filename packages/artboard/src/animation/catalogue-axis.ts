// SPDX-License-Identifier: Apache-2.0
// The catalogue's rows of the effects on a variable font's axes (docs/spec/motion.md, 9.14).
import type { CatalogueRow } from './catalogue'
import { color, percent, range } from './catalogue-params'

export const AXIS_LENS: CatalogueRow = {
  id: 'axis-lens',
  group: 'web',
  label: 'Axis lens',
  description: 'Letters near the pointer swell, like a lens over the text.',
  preview: 'text',
  only: ['text'],
  triggers: ['hover', 'loop'],
  categories: ['website', 'app'],
  params: [
    { key: 'axes', label: 'Lens axes', control: 'text', placeholder: 'wght 900, wdth 125' },
    percent('radius', 'Lens size', 0.05, 0.4),
    range('lift', 'Lift', 0, 0.2, 0.01, 'em'),
    color('color'),
  ],
}

export const AXIS_MORPH: CatalogueRow = {
  id: 'axis-morph',
  group: 'text',
  label: 'Axis morph',
  description: 'The font’s weight and width move to their own while it fades in.',
  preview: 'text',
  only: ['text'],
  triggers: ['auto', 'click', 'loop'],
  params: [{ key: 'from', label: 'Start axes', control: 'text', placeholder: 'wght 200, wdth 75' }],
}

export const AXIS_WAVE: CatalogueRow = {
  id: 'axis-wave',
  group: 'loop',
  label: 'Axis wave',
  description: 'A wave passes through the letters: each swells in turn and settles.',
  preview: 'text',
  only: ['text'],
  params: [{ key: 'axes', label: 'Crest axes', control: 'text', placeholder: 'wght 900' }],
}
