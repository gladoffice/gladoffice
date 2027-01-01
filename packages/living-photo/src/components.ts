// SPDX-License-Identifier: Apache-2.0
/**
 * 4-connected components of the set pixels: a label a pixel (−1 off) and each one's size.
 * Uses nothing but its arguments: it goes out with the runtime's source (near-field.ts).
 */
export function components(on: ArrayLike<number>, w: number, h: number) {
  const label = new Int32Array(w * h).fill(-1)
  const sizes: number[] = []
  const stack = new Int32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (!on[i] || label[i]! >= 0) continue
    const id = sizes.length
    let size = 0
    let top = 0
    label[i] = id
    stack[top++] = i
    while (top) {
      const p = stack[--top]!
      size++
      const x = p % w
      for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (on[q] && label[q]! < 0) {
          label[q] = id
          stack[top++] = q
        }
    }
    sizes.push(size)
  }
  return { label, sizes }
}
