// SPDX-License-Identifier: Apache-2.0
// The kitsch family's page transitions (docs/spec/motion.md, 2.11 and 9.8): PowerPoint
// 2003's checkerboard, blinds and newsflash, as clips and a spin of the new page.
import type { MotionKeyframe } from '../frame'

const COLS = 8
const ROWS = 6
const BARS = 6
const r = (n: number) => Math.round(n * 1000) / 1000

/**
 * The checkerboard at progress `k` (0–1) as one polygon: in each row the cells of one
 * colour fill from their left edge in the first half, the others in the second. The
 * cells are joined by edges of no area along their bottom and the left side.
 */
export function checker(k: number): number[] {
  const w = 100 / COLS
  const h = 100 / ROWS
  const out: number[] = []
  for (let row = 0; row < ROWS; row++) {
    const top = r(row * h)
    const bottom = r((row + 1) * h)
    for (let col = 0; col < COLS; col++) {
      const late = (row + col) % 2
      const fill = Math.min(1, Math.max(0, k * 2 - late))
      const x = r(col * w)
      const end = r(col * w + w * fill)
      out.push(x, bottom, x, top, end, top, end, bottom)
    }
    out.push(0, bottom)
  }
  return out
}

/** the blinds at progress `k`: each bar grows down from its top */
function blinds(k: number): number[] {
  const h = 100 / BARS
  const out: number[] = []
  for (let i = 0; i < BARS; i++) {
    const top = r(i * h)
    const bottom = r(i * h + h * k)
    out.push(0, top, 100, top, 100, bottom, 0, bottom)
  }
  return out
}

export const checkerboard = (): MotionKeyframe[] =>
  [0, 0.5, 1].map((o) => ({ o, polygon: checker(o) }))

export const blindsTr = (): MotionKeyframe[] => [
  { o: 0, polygon: blinds(0) },
  { o: 1, polygon: blinds(1) },
]

/** the new page spins in from the centre, two turns */
export const newsflash = (): MotionKeyframe[] => [
  { o: 0, opacity: 0, scale: 0.02, rotate: -720 },
  { o: 0.1, opacity: 1 },
]
