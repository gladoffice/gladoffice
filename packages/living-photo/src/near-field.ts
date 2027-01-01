// SPDX-License-Identifier: Apache-2.0
// The depth layer's nearness from the hints there are: horizon, masks, near/far brush.
/**
 * Nearness 0–255 on the weights' grid (docs/spec/living-photo.md, 3.3): `m` the masks (`has`:
 * which have pixels), `hint` the same with exact alpha, `D` K.depth. Uses nothing but its
 * arguments, as the runtime, whose source it goes out with.
 */
export function nearField(
  w: number,
  h: number,
  hz: number,
  m: Uint8ClampedArray | null,
  has: number[],
  hint: Uint8ClampedArray | null,
  D: { far: number; fall: number },
): Uint8Array {
  const n = w * h
  const q = Math.max(2, Math.round((Math.max(w, h) * D.fall) / 2))
  /** the mean over ±r both ways; the edges repeat */
  const box = (a: Float32Array, r: number) => {
    for (const [len, step, lines, next] of [
      [w, 1, h, w],
      [h, w, w, 1],
    ] as const) {
      const src = a
      const out = new Float32Array(n)
      for (let l = 0; l < lines; l++) {
        const at = (i: number) => src[l * next + Math.min(len - 1, Math.max(0, i)) * step]!
        let sum = 0
        for (let i = -r; i <= r; i++) sum += at(i)
        for (let i = 0; i < len; i++) {
          out[l * next + i * step] = sum / (2 * r + 1)
          sum += at(i + r + 1) - at(i - r)
        }
      }
      a = out
    }
    return a
  }
  const half = (a: Float32Array) => box(box(a, q >> 1), q >> 1)
  /** 1 in all of a mask, falling off outside it only */
  const whole = (a: Float32Array) => half(box(a, q).map((v) => (v > 1e-4 ? 1 : 0)))
  const where = (test: (i: number) => boolean) =>
    Float32Array.from({ length: n }, (_, i) => +test(i))
  const ground = (i: number) =>
    D.far +
    (1 - D.far) * Math.max(0, (Math.floor(i / w) / (h - 1 || 1) - hz) / Math.max(1 - hz, 1e-3))
  const land = m && has[1] ? whole(where((i) => m[i * 4 + 1]! < 128)) : null
  const far = half(where((i) => !!hint && hint[i * 4 + 3] === 253))
  const sub = where((i) => {
    const a = hint ? hint[i * 4 + 3] : 255
    return a === 254 || (a !== 253 && !!m && !!has[2] && m[i * 4 + 2]! >= 128)
  })
  // a connected part is as near as its nearest point: its feet, or where it is painted near
  const v = sub.map((s, i) => (s ? (hint && hint[i * 4 + 3] === 254 ? 1 : ground(i)) : 0))
  for (const up of [1, 0])
    for (let k = 0; k < h; k++) {
      const y = up ? h - 1 - k : k
      for (const back of [0, 1])
        for (let j = 0; j < w; j++) {
          const x = back ? w - 1 - j : j
          const i = y * w + x
          if (!sub[i]) continue
          if (k) v[i] = Math.max(v[i]!, v[up ? i + w : i - w]!)
          if (j) v[i] = Math.max(v[i]!, v[back ? i + 1 : i - 1]!)
        }
    }
  const weight = box(box(sub, q), q)
  const value = box(box(v, q), q)
  const edge = whole(sub)
  return Uint8Array.from({ length: n }, (_, i) => {
    const b = ground(i) * (land ? land[i]! : 1) * (1 - far[i]!)
    return 255 * (weight[i]! > 1e-5 ? b + (value[i]! / weight[i]! - b) * edge[i]! : b) + 0.5
  })
}
