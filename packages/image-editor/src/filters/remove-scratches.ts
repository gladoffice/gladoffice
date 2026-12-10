// SPDX-License-Identifier: Apache-2.0
// Filter › Remove Scratches & Dust (docs/spec/image-editor.md, Blur Background and Remove
// Scratches & Dust): the marks `src/photo/scratches.ts` finds, filled by the Content-aware
// fill; Show the mask draws them red instead, in the preview only (OK runs it off).
import { fillDefects, findDefects, type Defects } from '../photo/scratches'
import { within } from './blur'
import { defineFilter } from './def'

const DEFECTS: readonly Defects[] = ['dust', 'scratches', 'dustAndScratches']

export default defineFilter({
  name: 'removeScratches',
  patchFill: true,
  defaults: () => ({
    defects: 'dustAndScratches' as string,
    sensitivity: 50,
    maxSize: 6,
    showMask: false as boolean,
  }),
  fields: [
    { key: 'defects', kind: 'choice', options: DEFECTS },
    { key: 'sensitivity', kind: 'range', min: 0, max: 100 },
    { key: 'maxSize', kind: 'range', min: 1, max: 20, px: true },
    { key: 'showMask', kind: 'check', preview: true },
  ],
  render: (values) => (src, dst, progress) => {
    const maxSize = within(values.maxSize, 1, 20)
    const defects = DEFECTS.find((d) => d === values.defects) ?? 'dustAndScratches'
    const mask = findDefects(src, {
      defects,
      sensitivity: within(values.sensitivity, 0, 100),
      maxSize,
    })
    dst.data.set(src.data)
    if (values.showMask) {
      for (let q = 0; q < mask.length; q++) if (mask[q]) dst.data.set([255, 0, 0], q * 4)
      return
    }
    fillDefects(dst, mask, maxSize, progress)
  },
})
