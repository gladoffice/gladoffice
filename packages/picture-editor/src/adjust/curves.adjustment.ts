// SPDX-License-Identifier: Apache-2.0
// Curves (docs/spec/picture-editor.md, Adjustments): a curve for RGB and one a channel.
import { curveTable, type Point } from './maths'
import { defineAdjustment } from './registry'

type V = { curves: Point[][] }

const straight = (): Point[] => [
  [0, 0],
  [255, 255],
]

export default defineAdjustment<V>({
  id: 'curves',
  name: 'curves',
  order: 30,
  defaults: () => ({ curves: [straight(), straight(), straight(), straight()] }),
  table: ({ curves }) => {
    const [all, ...each] = curves.map((points) => curveTable(points))
    const [r, g, b] = each.map((table) => table.map((v) => all![v]!))
    return [r!, g!, b!]
  },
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
