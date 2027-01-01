// SPDX-License-Identifier: Apache-2.0
// Shared by the specs that compare the video export's frames drawn by the compositor with
// the ones captured as the player shows them (video-glyphs.spec.ts, video-strokes.spec.ts),
// through the artboard render harness (packages/artboard/dev/src/render.ts).
import type { ArtboardDocument } from '../../packages/artboard/src/types'

declare global {
  interface Window {
    __videoFrames: (
      doc: ArtboardDocument,
      opts: {
        width: number
        height: number
        times: number[]
        area: [number, number, number, number]
        glyphs: boolean
        strokes?: boolean
      },
    ) => Promise<{ frames: number[][]; ms: number; notes: string[] }>
  }
}

/** the mean structural similarity of two RGBA areas' luminance, over 8 × 8 windows */
export function ssim(a: number[], b: number[], w: number, h: number): number {
  const luma = (d: number[]) => {
    const out = new Float64Array(w * h)
    for (let i = 0; i < w * h; i++)
      out[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!
    return out
  }
  const x = luma(a)
  const y = luma(b)
  const c1 = (0.01 * 255) ** 2
  const c2 = (0.03 * 255) ** 2
  let sum = 0
  let n = 0
  for (let by = 0; by + 8 <= h; by += 4)
    for (let bx = 0; bx + 8 <= w; bx += 4) {
      let mx = 0
      let my = 0
      for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++) {
          mx += x[(by + j) * w + bx + i]!
          my += y[(by + j) * w + bx + i]!
        }
      mx /= 64
      my /= 64
      let vx = 0
      let vy = 0
      let cov = 0
      for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++) {
          const dx = x[(by + j) * w + bx + i]! - mx
          const dy = y[(by + j) * w + bx + i]! - my
          vx += dx * dx
          vy += dy * dy
          cov += dx * dy
        }
      vx /= 63
      vy /= 63
      cov /= 63
      sum += ((2 * mx * my + c1) * (2 * cov + c2)) / ((mx * mx + my * my + c1) * (vx + vy + c2))
      n++
    }
  return sum / n
}
