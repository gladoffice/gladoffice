// SPDX-License-Identifier: Apache-2.0
// Filter › Smooth Skin (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the pixels are
// `src/photo/smooth-skin.ts`'s. OK and the op take them as a layer with the skin as its mask.
import { smoothedSkin } from '../photo/smooth-skin'
import { within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'smoothSkin',
  defaults: () => ({ amount: 60, size: 0.8 }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'size', kind: 'range', min: 0.2, max: 2, step: 0.1, unit: '%' },
  ],
  framed: () => true,
  layered: true,
  render: (values) => (src, dst) => {
    const smooth = smoothedSkin(src, within(values.size, 0.2, 2)).data
    dst.data.set(smooth)
    if ((values as Record<string, unknown>).asLayer) return
    const amount = within(values.amount, 0, 100) / 100 / 255
    for (let i = 0; i < smooth.length; i += 4) {
      const k = src.data[i + 3] === 255 ? smooth[i + 3]! * amount : 0
      for (let c = 0; c < 3; c++)
        dst.data[i + c] = src.data[i + c]! + (smooth[i + c]! - src.data[i + c]!) * k
      dst.data[i + 3] = src.data[i + 3]!
    }
  },
})
