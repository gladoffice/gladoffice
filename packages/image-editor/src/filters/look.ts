// SPDX-License-Identifier: Apache-2.0
// Filter › Looks…'s pixel map (docs/spec/image-editor.md, Looks): a filter definition, so the
// filter worker runs a look and the filter dialog's session previews and applies it. Not a
// generic Filter menu row nor a generic filter op: the Looks… dialog and `applyLook` are its own.
import { lookById } from '../looks/looks'
import { renderLook } from '../looks/render'
import { defineFilter } from './def'

export default defineFilter({
  name: 'looks',
  defaults: () => ({ look: 'vintageFilm', amount: 100, scale: 1 }),
  // only for the preview on a scaled copy, which scales the look's distances with it
  fields: [{ key: 'scale', kind: 'range', min: 0.01, max: 1, px: true }],
  framed: (v) => !!lookById(v.look)?.steps.some((step) => step.id === 'vignette'),
  render: (v) => (src, dst, progress) => {
    const look = lookById(v.look)
    if (!look) throw new Error(`unknown look: ${v.look}`)
    dst.data.set(renderLook(src, look, v.amount, v.scale, progress).data)
  },
})
