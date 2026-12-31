// SPDX-License-Identifier: Apache-2.0
// Invert colours (docs/spec/image-editor.md, Adjustments): no values, acts at once.
import { everyChannel } from './maps'
import { defineAdjustment } from './registry'

export default defineAdjustment({
  id: 'invertColors',
  name: 'invertColors',
  order: 40,
  defaults: () => ({}),
  tones: () => [everyChannel((v) => 255 - v)],
  psd: { type: 'invert', read: () => ({}), write: () => ({ type: 'invert' }) },
})
