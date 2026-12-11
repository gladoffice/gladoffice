// SPDX-License-Identifier: Apache-2.0
// Filter › Blur Background (docs/spec/image-editor.md, Blur Background and Remove Scratches &
// Dust): the pixels are `src/photo/blur-background.ts`'s; the subject's mask is the filter's
// data, so the preview and OK run in the filter worker like the other filters'. Its op is
// blurBackground of the picture group (it needs the cut-out model), not a filter op.
import { blurBehind } from '../photo/blur-background'
import { within } from './blur'
import { defineFilter, type FilterData, type FilterDef } from './def'

const blurBackground = defineFilter({
  name: 'blurBackground',
  defaults: () => ({ blur: 20, feather: 4, blurSubject: false as boolean }),
  fields: [
    { key: 'blur', kind: 'range', min: 0, max: 100, px: true },
    { key: 'feather', kind: 'range', min: 0, max: 20, px: true },
    { key: 'blurSubject', kind: 'check' },
  ],
  render: (values, mask) => (src, dst) => {
    if (!mask) throw new Error('Blur Background needs the subject mask')
    blurBehind(src, dst, mask, {
      blur: within(values.blur, 0, 100),
      feather: within(values.feather, 0, 20),
      invert: values.blurSubject === true,
    })
  },
})
export default blurBackground

/** Blur Background for the subject `mask` (at the layer's size), run in the filter worker */
export const blurBackgroundFilter = (mask: FilterData): FilterDef => ({
  ...blurBackground,
  file: 'blur-background',
  data: mask,
})
