// SPDX-License-Identifier: Apache-2.0
/**
 * Each pixel of a `width` × `height` picture inside an `s` × `s` mesh of triangles whose
 * vertices (row by row, (s + 1)² of them) are at (xs, ys): `each` gets the pixel and the
 * point (u, v) of the `bw` × `bh` source box it shows, pixel centres at whole numbers
 * (Mesh warp, and Warp Text's envelope, src/text/warp.ts)
 */
export function rasterMesh(
  width: number,
  height: number,
  s: number,
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  bw: number,
  bh: number,
  each: (x: number, y: number, u: number, v: number) => void,
): void {
  const su = (i: number) => (bw * i) / s - 0.5
  const sv = (j: number) => (bh * j) / s - 0.5
  const triangle = (
    a: number,
    b: number,
    c: number,
    ua: number,
    va: number,
    ub: number,
    vb: number,
    uc: number,
    vc: number,
  ) => {
    const ax = xs[a]!,
      ay = ys[a]!,
      bx = xs[b]!,
      by = ys[b]!,
      cx = xs[c]!,
      cy = ys[c]!
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(det) < 1e-9) return
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)))
    const x1 = Math.min(width, Math.ceil(Math.max(ax, bx, cx)) + 1)
    const y1 = Math.min(height, Math.ceil(Math.max(ay, by, cy)) + 1)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const px = x + 0.5
        const py = y + 0.5
        const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det
        const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det
        const l3 = 1 - l1 - l2
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue
        const u = Math.min(bw - 1, Math.max(0, l1 * ua + l2 * ub + l3 * uc))
        const v = Math.min(bh - 1, Math.max(0, l1 * va + l2 * vb + l3 * vc))
        each(x, y, u, v)
      }
  }
  for (let j = 0; j < s; j++)
    for (let i = 0; i < s; i++) {
      const a = j * (s + 1) + i
      const b = a + 1
      const c = a + s + 2
      const d = a + s + 1
      triangle(a, b, c, su(i), sv(j), su(i + 1), sv(j), su(i + 1), sv(j + 1))
      triangle(a, c, d, su(i), sv(j), su(i + 1), sv(j + 1), su(i), sv(j + 1))
    }
}
