// SPDX-License-Identifier: Apache-2.0
// Test helper: an OpenType collection made from fonts the tests already have.
import { tables } from '../src/sfnt'

/** an OpenType collection (`ttcf`) of these fonts: one table directory per face, tables copied */
export function collectionOf(fonts: Uint8Array[]): Uint8Array {
  const dirs = fonts.map((f) => tables(f))
  const headerSize = 12 + 4 * fonts.length
  const dirSizes = dirs.map((t) => 12 + 16 * t.size)
  let size = headerSize + dirSizes.reduce((a, b) => a + b, 0)
  for (const t of dirs) for (const bytes of t.values()) size += (bytes.length + 3) & ~3
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  out.set([0x74, 0x74, 0x63, 0x66]) // ttcf
  view.setUint32(4, 0x00010000)
  view.setUint32(8, fonts.length)
  let dirAt = headerSize
  let dataAt = headerSize + dirSizes.reduce((a, b) => a + b, 0)
  dirs.forEach((t, i) => {
    view.setUint32(12 + 4 * i, dirAt)
    view.setUint32(dirAt, new DataView(fonts[i]!.buffer, fonts[i]!.byteOffset).getUint32(0))
    view.setUint16(dirAt + 4, t.size)
    ;[...t.entries()].forEach(([tag, bytes], k) => {
      const at = dirAt + 12 + 16 * k
      for (let c = 0; c < 4; c++) out[at + c] = tag.charCodeAt(c)
      view.setUint32(at + 8, dataAt)
      view.setUint32(at + 12, bytes.length)
      out.set(bytes, dataAt)
      dataAt += (bytes.length + 3) & ~3
    })
    dirAt += dirSizes[i]!
  })
  return out
}
