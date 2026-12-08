// SPDX-License-Identifier: Apache-2.0
// The Move tool's Align buttons (Tools › Move, Align; editor/align.ts) and the agent's
// alignLayer. Kept out of transform.ts, which the first open loads.
import type { Box } from './transform'

export const ALIGNS = ['left', 'hCenter', 'right', 'top', 'vCenter', 'bottom'] as const
export type Align = (typeof ALIGNS)[number]

/** the move that aligns box `b` to box `t` (whole pixels, so the layer is not resampled) */
export function alignOffset(how: Align, b: Box, t: Box): [number, number] {
  const mid = (a: number, z: number, p: number, q: number) => Math.round((p + q) / 2 - (a + z) / 2)
  switch (how) {
    case 'left':
      return [t[0] - b[0], 0]
    case 'hCenter':
      return [mid(b[0], b[2], t[0], t[2]), 0]
    case 'right':
      return [t[2] - b[2], 0]
    case 'top':
      return [0, t[1] - b[1]]
    case 'vCenter':
      return [0, mid(b[1], b[3], t[1], t[3])]
    case 'bottom':
      return [0, t[3] - b[3]]
  }
}
