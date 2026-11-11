// SPDX-License-Identifier: Apache-2.0
// Invert colours (docs/spec/picture-editor.md, Adjustments): no values, acts at once.
import { invertColors } from './maths'
import { defineAdjustment } from './registry'

export default defineAdjustment({
  id: 'invertColors',
  name: 'invertColors',
  order: 40,
  defaults: () => ({}),
  apply: (_, src, dst) => invertColors(src, dst),
  psd: { type: 'invert', read: () => ({}), write: () => ({ type: 'invert' }) },
})
