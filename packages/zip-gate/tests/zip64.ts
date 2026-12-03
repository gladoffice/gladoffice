// SPDX-License-Identifier: Apache-2.0
/** Test fixtures: a classic zip rewritten the way a writer that always emits ZIP64 lays it out. */

const EOCD = 0x06054b50

/** The end record's fields JSZip takes as a switch to ZIP64 when they hold their marker. */
export type Zip64Trigger = 'disk' | 'cdDisk' | 'onDisk' | 'count' | 'size' | 'offset'

/**
 * `zip` with every entry's sizes and local offset moved into a ZIP64 field, a ZIP64 end
 * record and locator, and an end record whose `markers` fields hold the ZIP64 marker (the
 * others keep their real values, as some writers do).
 */
export function toZip64(
  zip: Buffer,
  markers: readonly Zip64Trigger[] = ['onDisk', 'count', 'size', 'offset'],
  /** the record fields moved into the ZIP64 field (Go's zip64.zip moves only the sizes) */
  moved: readonly ('usize' | 'csize' | 'offset')[] = ['usize', 'csize', 'offset'],
): Buffer {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0 || zip.readUInt32LE(eocd) !== EOCD) throw new Error('not a zip')
  const count = zip.readUInt16LE(eocd + 10)
  const offset = zip.readUInt32LE(eocd + 16)
  const records: Buffer[] = []
  let at = offset
  for (let i = 0; i < count; i++) {
    const name = zip.readUInt16LE(at + 28)
    const extra = zip.readUInt16LE(at + 30)
    const comment = zip.readUInt16LE(at + 32)
    const header = Buffer.from(zip.subarray(at, at + 46))
    // APPNOTE order: uncompressed size, compressed size, local header offset
    const order = [
      ['usize', 24],
      ['csize', 20],
      ['offset', 42],
    ] as const
    const kept = order.filter(([key]) => moved.includes(key))
    const field = Buffer.alloc(4 + 8 * kept.length)
    field.writeUInt16LE(1, 0)
    field.writeUInt16LE(8 * kept.length, 2)
    kept.forEach(([, at], index) => {
      field.writeBigUInt64LE(BigInt(header.readUInt32LE(at)), 4 + 8 * index)
      header.writeUInt32LE(0xffffffff, at)
    })
    header.writeUInt16LE(extra + field.length, 30)
    const start = at + 46
    records.push(
      header,
      zip.subarray(start, start + name + extra),
      field,
      zip.subarray(start + name + extra, start + name + extra + comment),
    )
    at = start + name + extra + comment
  }
  const directory = Buffer.concat(records)
  const record = Buffer.alloc(56)
  record.writeUInt32LE(0x06064b50, 0)
  record.writeBigUInt64LE(44n, 4)
  record.writeUInt16LE(45, 12)
  record.writeUInt16LE(45, 14)
  record.writeBigUInt64LE(BigInt(count), 24)
  record.writeBigUInt64LE(BigInt(count), 32)
  record.writeBigUInt64LE(BigInt(directory.length), 40)
  record.writeBigUInt64LE(BigInt(offset), 48)
  const locator = Buffer.alloc(20)
  locator.writeUInt32LE(0x07064b50, 0)
  locator.writeBigUInt64LE(BigInt(offset + directory.length), 8)
  locator.writeUInt32LE(1, 16)
  const end = Buffer.alloc(22)
  const marked = (field: Zip64Trigger) => markers.includes(field)
  end.writeUInt32LE(EOCD, 0)
  end.writeUInt16LE(marked('disk') ? 0xffff : 0, 4)
  end.writeUInt16LE(marked('cdDisk') ? 0xffff : 0, 6)
  end.writeUInt16LE(marked('onDisk') ? 0xffff : count, 8)
  end.writeUInt16LE(marked('count') ? 0xffff : count, 10)
  end.writeUInt32LE(marked('size') ? 0xffffffff : directory.length, 12)
  end.writeUInt32LE(marked('offset') ? 0xffffffff : offset, 16)
  return Buffer.concat([zip.subarray(0, offset), directory, record, locator, end])
}

/** Where `zip64`'s ZIP64 end record, locator and end record start. */
export function zip64Records(zip64: Buffer): { record: number; locator: number; end: number } {
  const end = zip64.length - 22
  return { record: end - 76, locator: end - 20, end }
}
