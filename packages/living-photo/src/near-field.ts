// SPDX-License-Identifier: Apache-2.0
import type { components } from './components'

/**
 * The depth layer's nearness, 0–255 on the weights' grid (docs/spec/living-photo.md, 3.3): `m`
 * the masks (`has`: which have pixels), `hint` the same with exact alpha, `cut` the photo's
 * pixels when some are see-through, `D` K.depth. Uses nothing but its arguments, as the runtime,
 * whose source it goes out with.
 */
export function nearField(
  parts: typeof components,
  w: number,
  h: number,
  hz: number,
  m: Uint8ClampedArray | null,
  has: number[],
  hint: Uint8ClampedArray | null,
  cut: Uint8ClampedArray | null,
  D: { far: number; fall: number },
): Uint8Array {
  const q = Math.max(2, Math.round((Math.max(w, h) * D.fall) / 3))
  /** the mean over ±r both ways; the edges repeat */
  const box = (a: Float32Array, r: number) => {
    for (const [len, step, lines, next] of [
      [w, 1, h, w],
      [h, w, w, 1],
    ] as const) {
      const src = a
      const out = new Float32Array(w * h)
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
  const where = (test: (i: number) => boolean) =>
    Float32Array.from({ length: w * h }, (_, i) => +test(i))
  const painted = (i: number) => (hint ? hint[i * 4 + 3] : 255)
  const ground = (i: number) =>
    D.far +
    (1 - D.far) * Math.max(0, (Math.floor(i / w) / (h - 1 || 1) - hz) / Math.max(1 - hz, 1e-3))
  // what moves as one piece: a connected part as near as its nearest point (its feet, or 1 where
  // it is painted near), and what is painted far at 0
  const sub = where(
    (i) => painted(i) === 254 || (painted(i) !== 253 && !!m && !!has[2] && m[i * 4 + 2]! >= 128),
  )
  const { label, sizes } = parts(sub, w, h)
  const near = sizes.map(() => 0)
  label.forEach((l, i) => {
    if (l >= 0) near[l] = Math.max(near[l]!, painted(i) === 254 ? 1 : ground(i))
  })
  const fixed = where((i) => !!sub[i] || painted(i) === 253)
  const value = sub.map((s, i) => (s ? near[label[i]!]! : 0))
  // it reaches past its edge, then the rest is smoothed, finer and finer, round what is fixed
  const weight = box(fixed, q)
  const reach = box(value, q)
  const pin = (a: Float32Array) => a.map((v, i) => (fixed[i] ? value[i]! : v))
  let field = pin(
    weight.map((v, i) =>
      v > 1e-4 ? reach[i]! / v : m && has[1] && m[i * 4 + 1]! >= 128 ? 0 : ground(i),
    ),
  )
  for (let r = q; r >= 1; r >>= 1) field = pin(box(field, r))
  // nothing moves where the photo ends, at its sides or a see-through one's outline: there is
  // nothing beyond to show. The second mean reaches one pixel less
  const end = where((i) => i % w === 0 || i % w === w - 1 || (!!cut && cut[i * 4 + 3]! < 250))
  const inner = box(end, q).map((v) => (v > 1e-4 ? 0 : 1))
  const inside = box(inner, q - 1)
  return Uint8Array.from(field, (v, i) => 255 * v * inside[i]! + 0.5)
}
