// SPDX-License-Identifier: Apache-2.0
// Desaturate (docs/spec/picture-editor.md, Adjustments): no values, acts at once. PSD has no
// such adjustment layer, so a PSD keeps its result as pixels.
import { desaturate } from './maths'
import { defineAdjustment } from './registry'

export default defineAdjustment({
  id: 'desaturate',
  name: 'desaturate',
  order: 50,
  defaults: () => ({}),
  apply: (_, src, dst) => desaturate(src, dst),
})
