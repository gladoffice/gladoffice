// SPDX-License-Identifier: Apache-2.0
// The brush-like paint tools' pixel code (docs/spec/image-editor.md, Paint tools): the
// change each of blur, sharpen, dodge and burn makes under a dab, and the stroke that runs
// it. Plain TypeScript, shared by the tools (src/tools/focus.svelte.ts, tone.svelte.ts) and
// the agent's retouch ops (src/agent/retouch.ts), which run in the command line too.
import type { TileEdit } from '../../history'
import type { DabFilter } from '../../paint'
import { Stroke } from '../../stroke'
import type { Pixels } from '../../pixels'

export type ToneRange = 'shadows' | 'midtones' | 'highlights'

/** how much of a dab's exposure one dab gives at full coverage (dabs overlap along a stroke) */
const PER_DAB = 0.3

/**
 * Blur (a 3 × 3 mean, mixed in by `strength()` %, 1–100, and the dab's falloff) or sharpen
 * (the difference from that mean added back, clamped) under each dab of `pixels`.
 */
export function focusFilter(
  sharpen: boolean,
  { width, height, data }: Pixels,
  strength: () => number,
): DabFilter {
  // the dab's box (and a pixel round it) as it was before the dab, so the mean reads no changed pixel
  let copy = new Uint8ClampedArray(0)
  let bx = 0
  let by = 0
  let bw = 0
  let bh = 0
  return {
    start(x0, y0, x1, y1) {
      bx = Math.max(0, x0 - 1)
      by = Math.max(0, y0 - 1)
      bw = Math.min(width, x1 + 1) - bx
      bh = Math.min(height, y1 + 1) - by
      copy = new Uint8ClampedArray(bw * bh * 4)
      for (let y = 0; y < bh; y++)
        copy.set(
          data.subarray(((by + y) * width + bx) * 4, ((by + y) * width + bx + bw) * 4),
          y * bw * 4,
        )
    },
    pixel(p, x, y, cov) {
      const k = (cov * strength()) / 100
      for (let c = 0; c < (sharpen ? 3 : 4); c++) {
        let sum = 0
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const qx = Math.min(bw - 1, Math.max(0, x + dx - bx))
            const qy = Math.min(bh - 1, Math.max(0, y + dy - by))
            sum += copy[(qy * bw + qx) * 4 + c]!
          }
        const i = p * 4 + c
        const cur = data[i]!
        data[i] = cur + (sharpen ? cur - sum / 9 : sum / 9 - cur) * k
      }
    },
  }
}

/**
 * Dodge (lighten) or burn (darken, while `darkens()`) the pixels of `tone.range` under each
 * dab of `pixels`, by `tone.exposure` %, 1–100; `tone` is read at every pixel.
 */
export function toneFilter(
  { data }: Pixels,
  tone: { range: ToneRange; exposure: number },
  darkens: () => boolean,
): DabFilter {
  return {
    pixel(p, _x, _y, cov) {
      const i = p * 4
      const l = (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!) / 255
      // the share of the change this pixel's lightness gets in the range
      const w =
        tone.range === 'shadows'
          ? (1 - l) ** 2
          : tone.range === 'highlights'
            ? l * l
            : 4 * l * (1 - l)
      const k = ((cov * w * tone.exposure) / 100) * PER_DAB
      const dark = darkens()
      for (let c = 0; c < 3; c++)
        data[i + c] = dark ? data[i + c]! * (1 - k) : data[i + c]! + (255 - data[i + c]!) * k
    },
  }
}

/** a stroke on `pixels` that runs `filter` under its dabs: `size` px across, `hardness` 0–1, inside `mask` */
export function filterStroke(
  pixels: Pixels,
  edit: TileEdit,
  size: number,
  hardness: number,
  mask: Uint8Array | null,
  filter: DabFilter,
): Stroke {
  return new Stroke(pixels, edit, {
    mode: 'filter',
    size,
    opacity: 1,
    hardness,
    color: [0, 0, 0],
    mask,
    filter,
  })
}
