// SPDX-License-Identifier: Apache-2.0
/**
 * Whether two byte arrays hold the same bytes (docs/spec/quality.md, Saves and opens off the
 * page): the same array at once, a different length at once, else four bytes a step where
 * both arrays allow it. A callback per byte (`every`) took 2 s on a 20 MB file; this loop
 * takes a fraction of a plain byte loop's time.
 */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  let i = 0
  if (a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0) {
    const words = a.length >>> 2
    const left = new Uint32Array(a.buffer, a.byteOffset, words)
    const right = new Uint32Array(b.buffer, b.byteOffset, words)
    for (let w = 0; w < words; w++) if (left[w] !== right[w]) return false
    i = words * 4
  }
  for (; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
