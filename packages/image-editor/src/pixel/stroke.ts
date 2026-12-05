// SPDX-License-Identifier: Apache-2.0
// Pixel art's pixel code (docs/spec/image-editor.md, Pixel art): the Pencil's and the pixel
// eraser's exact stroke (a square tip of whole pixels, Bresenham lines between positions, the
// selection kept hard). Plain TypeScript on RGBA buffers, shared by the tools and the AI's ops.
import type { TileEdit } from '../history'
import type { Pixels } from '../pixels'

export type Rgba = readonly [number, number, number, number]

/** every pixel of the straight line from (x0, y0) to (x1, y1), both ends included (Bresenham) */
function pixelLine(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  visit: (x: number, y: number) => void,
): void {
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    visit(x0, y0)
    if (x0 === x1 && y0 === y1) return
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x0 += sx
    }
    if (e2 <= dx) {
      err += dx
      y0 += sy
    }
  }
}

/**
 * A stroke of exact pixels: each position (a picture point, taken as the pixel it falls in)
 * sets the `size` × `size` square about it to `color`, replacing what was there, inside the
 * selection where it is 50 % or more; positions are joined by straight pixel lines.
 */
export class PixelStroke {
  /** the box the stroke has painted, [x0, y0, x1, y1) */
  box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  /** the last pixel the stroke reached (a Shift-click's line starts there) */
  last: [number, number] | null = null
  private readonly size: number

  constructor(
    private target: Pixels,
    private edit: TileEdit | null,
    size: number,
    private color: Rgba,
    private mask: Uint8Array | null = null,
  ) {
    this.size = Math.max(1, Math.round(size))
  }

  /** continues the stroke to the pixel under (x, y); a pressure is ignored */
  to(x: number, y: number, _pressure?: number): void {
    const px = Math.floor(x)
    const py = Math.floor(y)
    if (!this.last) this.stamp(px, py)
    else {
      // a line of a few picture sizes is walked whole (its pixels exactly as drawn); only a
      // longer one is cut to the picture first, so a far point costs nothing
      const [lx0, ly0] = this.last
      const { width, height } = this.target
      const near =
        Math.max(Math.abs(px - lx0), Math.abs(py - ly0)) <= 4 * (width + height + this.size)
      const part = near ? ([lx0, ly0, px, py] as const) : this.clip(lx0, ly0, px, py)
      if (part) pixelLine(...part, (lx, ly) => this.stamp(lx, ly))
    }
    this.last = [px, py]
  }

  /** the next position starts a new run (no line from the last one) */
  lift(): void {
    this.last = null
  }

  /**
   * the line from (x0, y0) to (x1, y1) cut to the picture grown by the tip (Liang–Barsky), its
   * ends rounded to pixels; null when it misses it
   */
  private clip(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): [number, number, number, number] | null {
    const pad = this.size
    const { width, height } = this.target
    const dx = x1 - x0
    const dy = y1 - y0
    let t0 = 0
    let t1 = 1
    for (const [p, q] of [
      [-dx, x0 + pad],
      [dx, width - 1 + pad - x0],
      [-dy, y0 + pad],
      [dy, height - 1 + pad - y0],
    ] as const) {
      if (p === 0) {
        if (q < 0) return null
        continue
      }
      const t = q / p
      if (p < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 > t1) return null
    }
    return [
      Math.round(x0 + t0 * dx),
      Math.round(y0 + t0 * dy),
      Math.round(x0 + t1 * dx),
      Math.round(y0 + t1 * dy),
    ]
  }

  private stamp(cx: number, cy: number): void {
    const { width, height, data } = this.target
    const x0 = Math.max(0, cx - ((this.size - 1) >> 1))
    const y0 = Math.max(0, cy - ((this.size - 1) >> 1))
    const x1 = Math.min(width, cx - ((this.size - 1) >> 1) + this.size)
    const y1 = Math.min(height, cy - ((this.size - 1) >> 1) + this.size)
    if (x0 >= x1 || y0 >= y1) return
    this.edit?.touch(x0, y0, x1, y1)
    const b = this.box
    this.box = [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)]
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const p = y * width + x
        if (this.mask && this.mask[p]! < 128) continue
        data.set(this.color, p * 4)
      }
  }
}

/** `p` resized to `width` × `height` by nearest neighbour: each new pixel the old pixel its centre falls in */
export function resizeNearest(p: Pixels, width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(p.height - 1, Math.floor(((y + 0.5) * p.height) / height))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(p.width - 1, Math.floor(((x + 0.5) * p.width) / width))
      const i = (sy * p.width + sx) * 4
      data.set(p.data.subarray(i, i + 4), (y * width + x) * 4)
    }
  }
  return { width, height, data }
}
