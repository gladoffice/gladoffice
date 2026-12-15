// SPDX-License-Identifier: Apache-2.0
// Curves (docs/spec/image-editor.md, Adjustments): a curve for RGB and one a channel.
import { curves, straight, type Curves as V } from './maps'
import type { Point } from './maths'
import { defineAdjustment } from './registry'

export default defineAdjustment<V>({
  ...curves,
  name: 'curves',
  order: 30,
  dialog: () => import('./Curves.svelte'),
  psd: {
    type: 'curves',
    read: (a) => {
      const channels = (a.channels ?? []) as ({ input: number; output: number }[] | undefined)[]
      return {
        curves: [0, 1, 2, 3].map((i) => {
          const points = channels[i]?.map((p): Point => [p.input, p.output])
          return points && points.length >= 2 ? points : straight()
        }),
      }
    },
    write: (v) => ({
      type: 'curves',
      channels: v.curves.map((points) => points.map(([input, output]) => ({ input, output }))),
    }),
  },
})
