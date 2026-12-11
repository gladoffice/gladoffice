// SPDX-License-Identifier: Apache-2.0
// The cut-out model's mask back at the picture's size, for Select subject, the AI's cut-out and
// Blur Background (in the filter worker too). A module of its own, which they load on use, so
// neither the editor's first open nor the filter worker carries what a bigger module imports.

/** a `width` × `height` mask scaled (bilinear) to `toWidth` × `toHeight` */
export function scaleMask(
  mask: ArrayLike<number>,
  width: number,
  height: number,
  toWidth: number,
  toHeight: number,
): Uint8Array {
  if (width === toWidth && height === toHeight) return Uint8Array.from(mask)
  const out = new Uint8Array(toWidth * toHeight)
  const kx = width / toWidth
  const ky = height / toHeight
  for (let y = 0; y < toHeight; y++) {
    const sy = Math.min(height - 1, Math.max(0, (y + 0.5) * ky - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(height - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < toWidth; x++) {
      const sx = Math.min(width - 1, Math.max(0, (x + 0.5) * kx - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(width - 1, x0 + 1)
      const fx = sx - x0
      const top = mask[y0 * width + x0]! * (1 - fx) + mask[y0 * width + x1]! * fx
      const bottom = mask[y1 * width + x0]! * (1 - fx) + mask[y1 * width + x1]! * fx
      out[y * toWidth + x] = Math.round(top * (1 - fy) + bottom * fy)
    }
  }
  return out
}
