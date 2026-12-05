// SPDX-License-Identifier: Apache-2.0
// Quick selection's growth (docs/spec/image-editor.md, More selection tools), shared by the
// tool and the agent's `quickSelect` (AI → Strokes and outlines): each dab of a round brush
// selects the painted pixels and grows from them over neighbouring pixels whose colour is
// near the mean colour under the brush so far; the threshold follows the spread of those
// colours, so the growth stops where the colour steps away (an edge). No browser needed.
import type { Pixels } from '../../pixels'

/** the threshold's floor and ceiling (RGBA distance; the largest is 510) */
const MIN_THRESHOLD = 24
const MAX_THRESHOLD = 160
/** how many standard deviations of the brushed colours still count as similar */
const SPREAD = 2.5

export class QuickGrow {
  /** 255 where the stroke selected */
  readonly grown: Uint8Array
  /** 1 where the brush painted (its colours count in the statistics) */
  private painted: Uint8Array
  /** sums of the painted colours and of their squares, per channel, and their number */
  private sum = new Float64Array(4)
  private squares = new Float64Array(4)
  private n = 0
  /** the growth's stack, kept for the stroke */
  private stack = new Int32Array(1 << 16)
  private last: { x: number; y: number }

  /** starts the stroke on `src` with a dab at (x, y); `size` is the brush's diameter (the tool follows the brush's) */
  constructor(
    private src: Pixels,
    public size: number,
    x: number,
    y: number,
  ) {
    this.grown = new Uint8Array(src.width * src.height)
    this.painted = new Uint8Array(src.width * src.height)
    this.last = { x, y }
    this.dab(x, y)
  }

  /** dabs from the last point to (x, y), a quarter of the brush apart */
  to(x: number, y: number): void {
    const dx = x - this.last.x
    const dy = y - this.last.y
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, this.size / 4)))
    for (let s = 1; s <= steps; s++)
      this.dab(this.last.x + (dx * s) / steps, this.last.y + (dy * s) / steps)
    this.last = { x, y }
  }

  /** lifts the brush and puts it down at (x, y): a dab there, no line from the last point */
  jump(x: number, y: number): void {
    this.last = { x, y }
    this.dab(x, y)
  }

  /** paints a dab at (cx, cy): its pixels join, their colours join the statistics, the selection grows from them */
  private dab(cx: number, cy: number): void {
    const { width, height, data } = this.src
    const radius = Math.max(0.5, this.size / 2)
    const seeds: number[] = []
    const x0 = Math.max(0, Math.floor(cx - radius))
    const x1 = Math.min(width - 1, Math.floor(cx + radius))
    const y0 = Math.max(0, Math.floor(cy - radius))
    const y1 = Math.min(height - 1, Math.floor(cy + radius))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        // the pixel's centre within the brush; a brush smaller than a pixel takes the one under it
        if (
          (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 > radius * radius &&
          !(x === Math.floor(cx) && y === Math.floor(cy))
        )
          continue
        const q = y * width + x
        if (this.painted[q]) continue
        this.painted[q] = 1
        for (let c = 0; c < 4; c++) {
          const v = data[q * 4 + c]!
          // (`!`: Sheets compiles this file with noUncheckedIndexedAccess)
          this.sum[c] = this.sum[c]! + v
          this.squares[c] = this.squares[c]! + v * v
        }
        this.n++
        seeds.push(q)
      }
    if (!seeds.length) return
    const mean = [0, 1, 2, 3].map((c) => this.sum[c]! / this.n)
    let variance = 0
    for (let c = 0; c < 4; c++) variance += Math.max(0, this.squares[c]! / this.n - mean[c]! ** 2)
    const limit =
      Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, SPREAD * Math.sqrt(variance))) ** 2
    const near = (q: number) => {
      const i = q * 4
      const dr = data[i]! - mean[0]!
      const dg = data[i + 1]! - mean[1]!
      const db = data[i + 2]! - mean[2]!
      const da = data[i + 3]! - mean[3]!
      return dr * dr + dg * dg + db * db + da * da <= limit
    }
    const grown = this.grown
    // each pixel is pushed once at most (it is marked first): a typed stack, grown by doubling
    let stack = this.stack
    let top = 0
    const push = (q: number) => {
      if (top === stack.length) {
        const bigger = new Int32Array(stack.length * 2)
        bigger.set(stack)
        stack = this.stack = bigger
      }
      stack[top++] = q
    }
    for (const q of seeds)
      if (!grown[q]) {
        grown[q] = 255
        push(q)
      }
    const visit = (q: number) => {
      if (grown[q] || !near(q)) return
      grown[q] = 255
      push(q)
    }
    while (top) {
      const q = stack[--top]!
      const qx = q % width
      if (qx > 0) visit(q - 1)
      if (qx < width - 1) visit(q + 1)
      if (q >= width) visit(q - width)
      if (q < width * (height - 1)) visit(q + width)
    }
  }
}
