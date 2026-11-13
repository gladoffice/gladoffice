// SPDX-License-Identifier: Apache-2.0
/**
 * zlib for foliate-js's MOBI font records (docs/spec/viewers.md, E-book): fflate's
 * `unzlibSync` grows its output without end, so a small record could fill the tab's
 * memory. This one stops once the output passes `FONT_LIMIT` (security review 2026-11-13).
 */
import { Unzlib } from 'fflate'

/** a font far past any real one (CJK fonts are tens of MB at most) */
export const FONT_LIMIT = 32 * 1024 * 1024

export function unzlibCapped(data: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = []
  let total = 0
  const inflater = new Unzlib((chunk) => {
    total += chunk.length
    if (total > FONT_LIMIT) throw new Error('the font is too large to read')
    chunks.push(chunk)
  })
  // fed in small slices, so each slice's output (at most about 1,000 times it) is checked
  // before the next is inflated
  const SLICE = 16 * 1024
  for (let at = 0; at < data.length; at += SLICE)
    inflater.push(data.subarray(at, at + SLICE), at + SLICE >= data.length)
  if (!data.length) inflater.push(data, true)
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}
