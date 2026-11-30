// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { sameBytes } from '../src/same-bytes'

const loop = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

it("sameBytes gives a byte loop's answer", () => {
  // docs/spec/quality.md, Saves and opens off the page
  const base = Uint8Array.from({ length: 70 }, (_, i) => (i * 37) & 255)
  for (const offset of [0, 1, 2, 3, 4]) {
    for (const length of [0, 1, 3, 4, 5, 8, 31, 64, 65]) {
      const a = base.subarray(offset, offset + length)
      const copy = new Uint8Array(length + 1).subarray(1)
      copy.set(a)
      const aligned = a.slice()
      for (const b of [copy, aligned]) {
        expect(sameBytes(a, b)).toBe(true)
        for (const at of [0, length >> 1, length - 1].filter((i) => i >= 0 && i < length)) {
          const changed = b.slice()
          changed[at] = changed[at]! ^ 1
          expect(sameBytes(a, changed)).toBe(loop(a, changed))
          expect(sameBytes(a, changed)).toBe(false)
        }
      }
      expect(sameBytes(a, a)).toBe(true)
      expect(sameBytes(a, base.subarray(offset, offset + length + 1))).toBe(false)
    }
  }
})
