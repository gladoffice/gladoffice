// SPDX-License-Identifier: Apache-2.0
// Filter › Remove Scratches & Dust (docs/spec/image-editor.md, Blur Background and Remove
// Scratches & Dust): the marks `src/photo/scratches.ts` finds, filled by the Content-aware
// fill (or, on OK, the Smart fill model: ./run.ts, smartFiltered); Show the mask draws them red
// instead, in the preview only (OK runs it off).
import type * as Scratches from '../photo/scratches'
import type { Defects } from '../photo/scratches'
import { within } from './blur'
import { defineFilter } from './def'

const DEFECTS: readonly Defects[] = ['dust', 'scratches', 'dustAndScratches']

// Set only where the filter runs (the filter worker, the command line, tests): the dialog's
// page never runs it, so the detector stays out of the page's chunks (docs/spec/image-editor.md,
// Budgets)
type Detector = Pick<typeof Scratches, 'findDefects' | 'fillDefects'>
let detector: Detector | undefined
/** gives the filter its detector and fill: `src/photo/scratches.ts` with its patch fill set */
export const useDetector = (scratches: Detector): void => void (detector = scratches)

export default defineFilter({
  name: 'removeScratches',
  patchFill: true,
  defaults: () => ({
    defects: 'dustAndScratches' as string,
    sensitivity: 50,
    maxSize: 6,
    showMask: false as boolean,
    marksOnly: false as boolean,
  }),
  fields: [
    { key: 'defects', kind: 'choice', options: DEFECTS },
    { key: 'sensitivity', kind: 'range', min: 0, max: 100 },
    { key: 'maxSize', kind: 'range', min: 1, max: 20, px: true },
    { key: 'showMask', kind: 'check', preview: true },
  ],
  render: (values) => (src, dst, progress) => {
    if (!detector) throw new Error('Remove Scratches & Dust runs in the filter worker')
    const { fillDefects, findDefects } = detector
    const maxSize = within(values.maxSize, 1, 20)
    const defects = DEFECTS.find((d) => d === values.defects) ?? 'dustAndScratches'
    const mask = findDefects(src, {
      defects,
      sensitivity: within(values.sensitivity, 0, 100),
      maxSize,
    })
    dst.data.set(src.data)
    // the Smart fill's first half (`smartFiltered`, ./run.ts): the model fills on the page
    if (values.marksOnly) {
      for (let q = 0; q < mask.length; q++) dst.data[q * 4 + 3] = mask[q] ? 255 : 0
      return
    }
    if (values.showMask) {
      for (let q = 0; q < mask.length; q++) if (mask[q]) dst.data.set([255, 0, 0], q * 4)
      return
    }
    fillDefects(dst, mask, maxSize, progress)
  },
})
