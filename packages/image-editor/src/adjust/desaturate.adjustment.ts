// SPDX-License-Identifier: Apache-2.0
// Desaturate (docs/spec/image-editor.md, Adjustments): no values, acts at once. In a PSD it is
// a monochrome Channel mixer with luma's weights in whole percents, the same grey to within a
// level; Photoshop's Hue/Saturation at −100 has another grey (HSL's lightness).
import { desaturate } from './maths'
import { defineAdjustment } from './registry'

export default defineAdjustment({
  id: 'desaturate',
  name: 'desaturate',
  order: 50,
  defaults: () => ({}),
  apply: (_, src, dst) => desaturate(src, dst),
  psd: {
    type: 'channel mixer',
    write: () => ({
      type: 'channel mixer',
      monochrome: true,
      gray: { red: 30, green: 59, blue: 11, constant: 0 },
    }),
  },
})
