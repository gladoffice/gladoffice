// SPDX-License-Identifier: Apache-2.0
// Filter › High pass (docs/spec/image-editor.md, More adjustments and filters → Further filters):
// the difference from a Gaussian blur of the radius, around mid grey (128): flat areas turn
// grey, edges and detail stand out; alpha unchanged.
import { blank } from '../pixels'
import { gaussian, within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'highPass',
  defaults: () => ({ radius: 10 }),
  fields: [{ key: 'radius', kind: 'range', min: 0.1, max: 250, step: 0.1, px: true }],
  render: (values) => (src, dst, progress) => {
    const blurred = blank(src.width, src.height)
    gaussian(src, blurred, within(values.radius, 0.1, 250), progress)
    const s = src.data
    const b = blurred.data
    const d = dst.data
    for (let i = 0; i < s.length; i += 4) {
      for (let c = i; c < i + 3; c++) d[c] = 128 + s[c]! - b[c]!
      d[i + 3] = s[i + 3]!
    }
  },
})
