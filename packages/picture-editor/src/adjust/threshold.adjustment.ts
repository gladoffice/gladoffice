// SPDX-License-Identifier: Apache-2.0
// Threshold (docs/spec/picture-editor.md, More adjustments): pixels whose luma reaches the
// level turn white, the others black; alpha unchanged.
import { luma } from './maths'
import { defineAdjustment } from './registry'

type V = { level: number }

export default defineAdjustment<V>({
  id: 'threshold',
  name: 'threshold',
  order: 90,
  defaults: () => ({ level: 128 }),
  apply: ({ level }, src, dst) => {
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      o[i] = o[i + 1] = o[i + 2] = Math.round(luma(s[i]!, s[i + 1]!, s[i + 2]!)) >= level ? 255 : 0
      o[i + 3] = s[i + 3]!
    }
  },
  dialog: () => import('./Threshold.svelte'),
  psd: {
    type: 'threshold',
    read: (a) => ({ level: Number(a.level ?? 128) }),
    write: (v) => ({ type: 'threshold', level: v.level }),
  },
})
