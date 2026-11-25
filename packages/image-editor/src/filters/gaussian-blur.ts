// SPDX-License-Identifier: Apache-2.0
// Filter › Gaussian blur (docs/spec/image-editor.md, More adjustments and filters): radius
// 0.1–250 px.
import { gaussian, within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'gaussianBlur',
  defaults: () => ({ radius: 2 }),
  fields: [{ key: 'radius', kind: 'range', min: 0.1, max: 250, step: 0.1, px: true }],
  render: ({ radius }) => (src, dst, progress) => gaussian(src, dst, within(radius, 0.1, 250), progress),
})
