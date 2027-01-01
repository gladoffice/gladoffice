// SPDX-License-Identifier: Apache-2.0
// Filter › Replace Sky's work in the filter worker (docs/spec/image-editor.md, Smooth Skin and
// Replace Sky). It answers with the new sky, its alpha the mask: all clear when the picture has no
// sky. Without `sky` and a picture it only finds the mask, which the dialog then sends with each
// choice (`data`), so the sky is looked for once.
import { newSky } from '../photo/replace-sky'
import type { SkyId } from '../photo/skies'
import { skyMask } from '../photo/sky-mask'
import { defineFilter } from './def'

export default defineFilter({
  name: 'replaceSky',
  defaults: () => ({}) as { sky?: SkyId } & Record<string, string>,
  fields: [],
  render: (values, data) => (src, dst) => {
    const mask = data?.data.length ? data.data : skyMask(src)
    if (!mask) return
    const sky = data?.picture ?? values.sky
    if (sky) dst.data.set(newSky(src, mask, sky).data)
    else for (let q = 0; q < mask.length; q++) dst.data[q * 4 + 3] = mask[q]!
    // what is not opaque has no sky to replace: a sky under it would fill the picture's holes
    for (let i = 3; i < dst.data.length; i += 4) if (src.data[i] !== 255) dst.data[i] = 0
  },
})
