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
  // whole words only where both start on a word boundary (no words: an empty view at 0)
  const words = (a.byteOffset | b.byteOffset) & 3 ? 0 : a.length >>> 2
  const x = new Uint32Array(a.buffer, words && a.byteOffset, words)
  const y = new Uint32Array(b.buffer, words && b.byteOffset, words)
  for (let i = 0; i < words; i++) if (x[i] !== y[i]) return false
  for (let i = words * 4; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
