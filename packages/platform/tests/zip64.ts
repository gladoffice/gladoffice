// SPDX-License-Identifier: Apache-2.0
/** `zip` (no comment, no extra fields) as a writer that always emits ZIP64 lays it out. */
export function toZip64(zip: Uint8Array, offsetToo = true): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const eocd = zip.length - 22
  const count = view.getUint16(eocd + 10, true)
  const offset = view.getUint32(eocd + 16, true)
  const parts: Uint8Array[] = [zip.subarray(0, offset)]
  let size = 0
  // APPNOTE order: uncompressed size, compressed size, then (when moved) the local offset
  const moved = offsetToo ? [24, 20, 42] : [24, 20]
  for (let at = offset, i = 0; i < count; i++) {
    const name = view.getUint16(at + 28, true)
    const record = new Uint8Array(46 + name + 4 + 8 * moved.length)
    record.set(zip.subarray(at, at + 46 + name))
    const out = new DataView(record.buffer)
    out.setUint16(30, 4 + 8 * moved.length, true)
    out.setUint16(46 + name, 1, true)
    out.setUint16(48 + name, 8 * moved.length, true)
    moved.forEach((field, index) => {
      out.setUint32(50 + name + 8 * index, view.getUint32(at + field, true), true)
      out.setUint32(field, 0xffffffff, true)
    })
    parts.push(record)
    size += record.length
    at += 46 + name
  }
  const tail = new Uint8Array(56 + 20 + 22)
  const end = new DataView(tail.buffer)
  end.setUint32(0, 0x06064b50, true)
  end.setUint32(4, 44, true)
  end.setUint32(24, count, true)
  end.setUint32(32, count, true)
  end.setUint32(40, size, true)
  end.setUint32(48, offset, true)
  end.setUint32(56, 0x07064b50, true)
  end.setUint32(64, offset + size, true)
  end.setUint32(72, 1, true)
  end.setUint32(76, 0x06054b50, true)
  for (const field of [84, 86]) end.setUint16(field, 0xffff, true)
  for (const field of [88, 92]) end.setUint32(field, 0xffffffff, true)
  parts.push(tail)
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0)
  return out
}
