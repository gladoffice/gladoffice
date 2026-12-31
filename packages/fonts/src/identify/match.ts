// SPDX-License-Identifier: Apache-2.0
// A seen word against the same word drawn in a font (docs/spec/fonts.md, Identify a font).
import { boundsOf, fill, type Box, type Mask, type Outline } from './raster'

/** a light blur: no picture is as sharp as an outline, and a hair's shift costs less */
export function blur({ data, width: w, height: h }: Mask): Mask {
  const pass = (from: Float32Array, step: number, place: (i: number) => number, size: number) =>
    from.map((v, i) => {
      const at = place(i)
      const before = at > 0 ? from[i - step]! : 0
      const after = at < size - 1 ? from[i + step]! : 0
      return 0.5 * v + 0.25 * (before + after)
    })
  const across = pass(data, 1, (i) => i % w, w)
  return { data: pass(across, w, (i) => Math.floor(i / w), h), width: w, height: h }
}

/** the correlation of two masks of one size: 1 for the same shape, whatever its contrast */
function correlation(a: Mask, b: Mask): number {
  const n = a.data.length
  let [sa, sb, aa, bb, ab] = [0, 0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    const x = a.data[i]!
    const y = b.data[i]!
    sa += x
    sb += y
    aa += x * x
    bb += y * y
    ab += x * y
  }
  const spread = (aa - (sa * sa) / n) * (bb - (sb * sb) / n)
  return (ab - (sa * sb) / n) / Math.sqrt(Math.max(1e-9, spread))
}

export interface SeenWord {
  text: string
  /** the word's blurred coverage */
  soft: Mask
  /** the ink's box in it */
  box: Box
}

/** how alike a seen word and its outline in a font are: the drawing's, less what it had to stretch */
export function compare({ soft, box }: SeenWord, o: Outline): number {
  const [x0, y0, x1, y1] = boundsOf(o)
  const stretch = Math.log(((box[2] - box[0]) * (y1 - y0)) / ((box[3] - box[1]) * (x1 - x0)))
  return correlation(soft, blur(fill(o, box, soft.width, soft.height))) - 0.6 * Math.abs(stretch)
}
