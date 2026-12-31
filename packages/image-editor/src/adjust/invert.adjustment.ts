// SPDX-License-Identifier: Apache-2.0
// Invert colours (docs/spec/image-editor.md, Adjustments): no values, acts at once.
import { invertColors } from './maps'
import { defineAdjustment } from './registry'

export default defineAdjustment({
  ...invertColors,
  name: 'invertColors',
  order: 40,
  psd: { type: 'invert', read: () => ({}), write: () => ({ type: 'invert' }) },
})
