// SPDX-License-Identifier: Apache-2.0
// Crop's frame (docs/spec/image-editor.md, Selection tools › Crop): an upright box in
// picture pixels over the picture turned by the Straighten angle about its centre. The frame
// always stays inside the turned picture: every change moves it as far as it can go.
import type { PictureDoc } from '../../doc'
import { blank, sample, type Pixels } from '../../pixels'
import { resizeMapped } from '../../size/map-texts'
import { compose, translate, turnAbout } from '../../text/affine'

/** [x0, y0, x1, y1] in picture pixels */
export type Frame = [number, number, number, number]

const EPS = 1e-6

/** a picture point under the frame back in the unturned picture (W × H, turned by `degrees`) */
function unturn(x: number, y: number, W: number, H: number, degrees: number): [number, number] {
  const a = (degrees * Math.PI) / 180
  const dx = x - W / 2
  const dy = y - H / 2
  return [W / 2 + dx * Math.cos(a) + dy * Math.sin(a), H / 2 - dx * Math.sin(a) + dy * Math.cos(a)]
}

const corners = ([x0, y0, x1, y1]: Frame) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
]

/**
 * The furthest frame on the way from `a` (inside the turned picture) to `b`, every value
 * moving in step: each corner's unturned position and the size change linearly with the
 * share of the way, so the limit is the least of linear bounds. `min` is the smallest side.
 */
export function reach(a: Frame, b: Frame, W: number, H: number, degrees: number, min = 1): Frame {
  let t = 1
  const bound = (from: number, to: number, lo: number, hi: number) => {
    if (to > hi + EPS && to !== from) t = Math.min(t, Math.max(0, (hi - from) / (to - from)))
    if (to < lo - EPS && to !== from) t = Math.min(t, Math.max(0, (lo - from) / (to - from)))
  }
  const ca = corners(a)
  corners(b).forEach(([x, y], i) => {
    const [ua, va] = unturn(ca[i]![0]!, ca[i]![1]!, W, H, degrees)
    const [ub, vb] = unturn(x!, y!, W, H, degrees)
    bound(ua, ub, 0, W)
    bound(va, vb, 0, H)
  })
  bound(a[2] - a[0], b[2] - b[0], min, Infinity)
  bound(a[3] - a[1], b[3] - b[1], min, Infinity)
  return a.map((v, i) => Math.round((v + (b[i]! - v) * t) * 1e6) / 1e6) as Frame
}

/** the frame scaled about its centre (or, when that is outside, moved to the picture's) until it fits */
export function fitInside(f: Frame, W: number, H: number, degrees: number): Frame {
  let cx = (f[0] + f[2]) / 2
  let cy = (f[1] + f[3]) / 2
  const [u, v] = unturn(cx, cy, W, H, degrees)
  if (u < 0 || v < 0 || u > W || v > H) [cx, cy] = [W / 2, H / 2]
  const hw = (f[2] - f[0]) / 2
  const hh = (f[3] - f[1]) / 2
  return reach([cx, cy, cx, cy], [cx - hw, cy - hh, cx + hw, cy + hh], W, H, degrees, 0)
}

/** the largest frame of the ratio `r` (width ÷ height) about the frame's centre that fits */
export function withRatio(f: Frame, r: number, W: number, H: number, degrees: number): Frame {
  const w = Math.min(W, H * r)
  const h = w / r
  const cx = (f[0] + f[2]) / 2
  const cy = (f[1] + f[3]) / 2
  return fitInside([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], W, H, degrees)
}

/** a layer turned by `degrees` (bilinear) and cut to the box at (x0, y0), w × h */
export function cropPixels(
  p: Pixels,
  x0: number,
  y0: number,
  w: number,
  h: number,
  degrees: number,
): Pixels {
  const out = blank(w, h)
  for (let y = 0; y < h; y++) {
    if (!degrees) {
      out.data.set(
        p.data.subarray(((y0 + y) * p.width + x0) * 4, ((y0 + y) * p.width + x0 + w) * 4),
        y * w * 4,
      )
      continue
    }
    for (let x = 0; x < w; x++) {
      const [sx, sy] = unturn(x0 + x + 0.5, y0 + y + 0.5, p.width, p.height, degrees)
      out.data.set(sample(p, sx - 0.5, sy - 0.5), (y * w + x) * 4)
    }
  }
  return out
}

/** the picture turned by `degrees` and cut to the box at (x0, y0), w × h, in one step */
export function cropDoc(
  doc: PictureDoc,
  x0: number,
  y0: number,
  w: number,
  h: number,
  degrees: number,
): void {
  const map = compose(translate(-x0, -y0), turnAbout(degrees, [doc.width, doc.height]))
  resizeMapped(doc, w, h, (p) => cropPixels(p, x0, y0, w, h, degrees), 'crop', map)
}
