// SPDX-License-Identifier: Apache-2.0
// Filter › Smooth Skin (docs/spec/image-editor.md, Smooth Skin and Replace Sky): the pixels are
// `src/photo/smooth-skin.ts`'s.
import type { smoothedSkin } from '../photo/smooth-skin'
import { within } from './blur'
import { defineFilter } from './def'

// set only where the filter runs, as Remove Scratches & Dust's detector is
let skin: typeof smoothedSkin | undefined
export const useSkin = (smoothed: typeof smoothedSkin): void => void (skin = smoothed)

export default defineFilter({
  name: 'smoothSkin',
  defaults: () => ({ amount: 60, size: 0.8 }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'size', kind: 'range', min: 0.2, max: 2, step: 0.1, unit: '%' },
  ],
  framed: () => true,
  workerOnly: true,
  render: (values) => (src, dst) => {
    if (!skin) throw new Error('Smooth Skin runs in the filter worker')
    const smooth = skin(src, within(values.size, 0.2, 2)).data
    const amount = within(values.amount, 0, 100) / 100 / 255
    for (let i = 0; i < smooth.length; i += 4) {
      const k = src.data[i + 3] === 255 ? smooth[i + 3]! * amount : 0
      for (let c = 0; c < 3; c++)
        dst.data[i + c] = src.data[i + c]! + (smooth[i + c]! - src.data[i + c]!) * k
      dst.data[i + 3] = src.data[i + 3]!
    }
  },
})
