// SPDX-License-Identifier: Apache-2.0
// Selection shapes made on use (docs/spec/image-editor.md, Budgets): a layer's shape, Ellipse
// select's mask and Select › Feather's softened edge, read by the Layers panel, the Ellipse tool,
// the Feather row and the AI's ops,
// never by the first open; in the web build they are in a chunk beside the long actions'
// (apps/web/config/shared-helpers.ts, imagePaint). The rest of the selection is selection.ts.
import type { Pixels } from './pixels'
import { lassoMask } from './selection'

/** a layer's alpha as a selection (Ctrl/⌘-click on its thumbnail) */
export function alphaMask(p: Pixels): Uint8Array {
  const mask = new Uint8Array(p.width * p.height)
  for (let q = 0; q < mask.length; q++) mask[q] = p.data[q * 4 + 3]!
  return mask
}

/** softens the mask's edge by `radius` px: three box blurs, close to a Gaussian */
export function feather(mask: Uint8Array, width: number, height: number, radius: number) {
  const r = Math.max(0, Math.round(radius / 2))
  if (!r) return new Uint8Array(mask)
  const a = Float32Array.from(mask)
  const b = new Float32Array(a.length)
  const pass = (from: Float32Array, to: Float32Array, horizontal: boolean) => {
    const n = horizontal ? width : height
    const lines = horizontal ? height : width
    const at = (line: number, i: number) => (horizontal ? line * width + i : i * width + line)
    for (let line = 0; line < lines; line++) {
      let sum = 0
      for (let i = -r; i <= r; i++) sum += from[at(line, Math.min(n - 1, Math.max(0, i)))]!
      for (let i = 0; i < n; i++) {
        to[at(line, i)] = sum / (2 * r + 1)
        sum += from[at(line, Math.min(n - 1, i + r + 1))]! - from[at(line, Math.max(0, i - r))]!
      }
    }
  }
  for (let k = 0; k < 3; k++) {
    pass(a, b, true)
    pass(b, a, false)
  }
  return Uint8Array.from(a, (v) => Math.round(v))
}

/**
 * The ellipse in the box between two corners, in any order (Ellipse select): the outline as
 * a fine polygon through `lassoMask`, so its edge is antialiased the same way.
 */
export function ellipseMask(
  width: number,
  height: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
) {
  const cx = (ax + bx) / 2
  const cy = (ay + by) / 2
  const rx = Math.abs(bx - ax) / 2
  const ry = Math.abs(by - ay) / 2
  const n = Math.max(16, Math.min(1024, Math.ceil((rx + ry) * 2)))
  const points: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    points.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)])
  }
  return lassoMask(width, height, points)
}
