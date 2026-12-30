// SPDX-License-Identifier: Apache-2.0
// The gate reads the end records as JSZip does, ZIP64 included, so the directory it meters is
// the one the engines open (retro-hardening review r2, 2026-12-03).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  assertZipInflatesWithinLimits,
  locateFileCentralDirectory,
  readCentralDirectory,
  readCentralRecords,
} from '../../src/glad'
import { toZip64, zip64Records, type Zip64Trigger } from './zip64'

const KB = 1024
const LIMITS = { maxParts: 100, maxPartBytes: 2 * 1024 * KB, maxTotalBytes: 8 * 1024 * KB }
const NAME = 'document.xml'

/** A one-part archive holding `real` zero bytes that declares `declares`. */
async function onePart(real: number, declares = real): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(NAME, Buffer.alloc(real), { createFolders: false })
  const bytes = (await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })) as Buffer
  bytes.writeUInt32LE(declares, bytes.lastIndexOf(Buffer.from(NAME)) - 46 + 24)
  return bytes
}

const opens = async (bytes: Buffer) =>
  (await (await JSZip.loadAsync(bytes)).file(NAME)!.async('uint8array')).length

describe('ZIP64', () => {
  it('reads an archive that always writes ZIP64 as JSZip does, under the same caps', async () => {
    const honest = toZip64(await onePart(300))
    expect(await opens(honest)).toBe(300)
    await expect(assertZipInflatesWithinLimits(honest, LIMITS)).resolves.toBeUndefined()
    expect(readCentralDirectory(honest)).toMatchObject([{ name: NAME, usize: 300 }])
    const liar = toZip64(await onePart(1024 * KB, 300))
    await expect(assertZipInflatesWithinLimits(liar, LIMITS)).rejects.toThrow(/inflates past/)
  })

  it('takes every end-record marker JSZip takes as a switch to ZIP64', async () => {
    const plain = await onePart(300)
    for (const trigger of ['disk', 'cdDisk', 'onDisk', 'count', 'size', 'offset'] as const) {
      const one = toZip64(plain, [trigger])
      expect(await opens(one)).toBe(300)
      await expect(assertZipInflatesWithinLimits(one, LIMITS)).resolves.toBeUndefined()
    }
    // a marker with no locator before the end record: JSZip looks for ZIP64 records, so the
    // classic directory is not the one it reads
    const { record, end } = zip64Records(toZip64(plain, ['disk']))
    const zip64 = toZip64(plain, ['disk'])
    const bare = Buffer.concat([zip64.subarray(0, record), zip64.subarray(end)])
    await expect(assertZipInflatesWithinLimits(bare, LIMITS)).rejects.toThrow(/zip64/i)
  })

  it('refuses end records that disagree with the ZIP64 record, other disks and a count past this disk', async () => {
    const plain = await onePart(300)
    const variants: Array<[Zip64Trigger[], (zip: Buffer) => void]> = [
      // classic offset without its marker, one byte off the ZIP64 one
      [['disk'], (zip) => zip.writeUInt32LE(zip.readUInt32LE(zip.length - 6) + 1, zip.length - 6)],
      // classic count without its marker says 2, ZIP64 says 1
      [['disk'], (zip) => zip.writeUInt16LE(2, zip.length - 12)],
      // ZIP64 per-disk count differs from its total
      [undefined!, (zip) => zip.writeBigUInt64LE(2n, zip64Records(zip).record + 24)],
      // the central directory starts on another disk
      [undefined!, (zip) => zip.writeUInt32LE(1, zip64Records(zip).record + 20)],
      // the locator names two disks
      [undefined!, (zip) => zip.writeUInt32LE(2, zip64Records(zip).locator + 16)],
      // a ZIP64 record with extensible data JSZip would read as blocks
      [undefined!, (zip) => zip.writeBigUInt64LE(60n, zip64Records(zip).record + 4)],
      // a ZIP64 value past what JSZip's 32-bit reads hold
      [undefined!, (zip) => zip.writeUInt32LE(1, zip64Records(zip).record + 44)],
    ]
    for (const [markers, change] of variants) {
      const zip = toZip64(plain, markers)
      change(zip)
      await expect(assertZipInflatesWithinLimits(zip, LIMITS)).rejects.toThrow(/zip/)
    }
  })

  it('finds the end record and the locator where JSZip finds them', async () => {
    const plain = await onePart(300)
    // JSZip takes the last end signature in the file, even one inside the comment
    const comment = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(10)])
    const tail = Buffer.concat([plain, comment])
    tail.writeUInt16LE(comment.length, plain.length - 2)
    await expect(assertZipInflatesWithinLimits(tail, LIMITS)).rejects.toThrow(/zip/)
    // and the last locator signature, even one inside the comment
    const zip64 = toZip64(plain)
    const { locator } = zip64Records(zip64)
    const moved = Buffer.concat([zip64, zip64.subarray(locator, locator + 20)])
    moved.writeUInt16LE(20, zip64.length - 2)
    await expect(assertZipInflatesWithinLimits(moved, LIMITS)).rejects.toThrow(/zip64/i)
  })

  it('refuses an end record whose comment runs past the file, as JSZip does', async () => {
    const zip = await onePart(300)
    zip.writeUInt16LE(5, zip.length - 2)
    await expect(JSZip.loadAsync(zip)).rejects.toThrow()
    await expect(assertZipInflatesWithinLimits(zip, LIMITS)).rejects.toThrow(/comment/)
  })

  it('caps the entry count from the end record before reading any name', () => {
    const many = Buffer.alloc(22)
    many.writeUInt32LE(0x06054b50, 0)
    many.writeUInt16LE(50000, 8)
    many.writeUInt16LE(50000, 10)
    expect(() => readCentralDirectory(many, 8)).toThrow(/50000 parts exceeds/)
  })

  it('refuses a plain archive on several disks', async () => {
    for (const field of [4, 6]) {
      const zip = await onePart(300)
      zip.writeUInt16LE(1, zip.length - 22 + field)
      expect(() => readCentralDirectory(zip)).toThrow(/multi-disk/)
    }
  })

  it('caps the directory of a file by its announced size, before it is read', () => {
    const cap = 64 * 1024 * KB
    const locate = (size: number) => {
      const end = Buffer.alloc(22)
      end.writeUInt32LE(0x06054b50, 0)
      end.writeUInt32LE(size, 12)
      return locateFileCentralDirectory(end, size + 22, 8)
    }
    expect(locate(cap)?.size).toBe(cap)
    expect(() => locate(cap + 1)).toThrow(/central directory exceeds/)
  })

  it('the gate counts every entry, directories included, before reading them', async () => {
    const zip = new JSZip()
    for (let i = 0; i <= LIMITS.maxParts; i++) zip.folder(`d${i}`)
    zip.file(NAME, 'x')
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    await expect(assertZipInflatesWithinLimits(bytes, LIMITS)).rejects.toThrow(/102 parts exceeds/)
  })
})

describe('ZIP64 fields the other readers would take differently', () => {
  it('refuses an entry ZIP64 field the end records do not announce', async () => {
    // the template case: fflate's unzipSync reads a ZIP64 field only in a ZIP64 archive, so
    // it would take the marker itself, almost 4 GiB, as the size
    const plain = await onePart(300)
    const zip64 = toZip64(plain)
    const { record } = zip64Records(zip64)
    const offset = plain.readUInt32LE(plain.length - 6)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(1, 8)
    end.writeUInt16LE(1, 10)
    end.writeUInt32LE(record - offset, 12)
    end.writeUInt32LE(offset, 16)
    const classic = Buffer.concat([zip64.subarray(0, record), end])
    await expect(assertZipInflatesWithinLimits(classic, LIMITS)).rejects.toThrow(/zip64/i)
  })

  it('refuses a second ZIP64 field, a field past its record and an entry on another disk', () => {
    const read = (
      diskMarked: boolean,
      ...extra: Array<[id: number, length: number, value: Buffer]>
    ) => {
      const header = Buffer.alloc(47, 'a')
      header.fill(0, 0, 46)
      header.writeUInt32LE(0x02014b50, 0)
      header.writeUInt16LE(1, 28)
      header.writeUInt32LE(0xffffffff, 24)
      if (diskMarked) header.writeUInt16LE(0xffff, 34)
      const field = Buffer.concat(
        extra.map(([id, length, value]) =>
          Buffer.concat([Buffer.from(Uint16Array.of(id, length).buffer), value]),
        ),
      )
      header.writeUInt16LE(field.length, 30)
      const bytes = Buffer.concat([header, field])
      return () =>
        readCentralRecords(bytes, { count: 1, offset: 0, size: bytes.length, zip64: true })
    }
    const size = (value: number) => Buffer.from(Uint32Array.of(value, 0).buffer)
    const disk = (value: number) =>
      Buffer.concat([size(5), Buffer.from(Uint32Array.of(value).buffer)])
    expect(read(false, [1, 8, size(5)])()[0]!.usize).toBe(5)
    // JSZip would take the last field, fflate the first
    expect(read(false, [1, 8, size(5)], [1, 8, size(9)])).toThrow(/two zip64 fields/)
    expect(read(false, [1, 8, size(5)], [2, 9, size(0)])).toThrow(/runs past its record/)
    expect(read(true, [1, 12, disk(0)])()[0]!.usize).toBe(5)
    expect(read(true, [1, 12, disk(1)])).toThrow(/multi-disk/)
  })

  it('refuses an entry whose ZIP64 field and record disagree', async () => {
    const zip64 = toZip64(await onePart(300))
    const central = zip64.lastIndexOf(Buffer.from(NAME)) - 46
    // a real size next to a ZIP64 value
    const partial = Buffer.from(zip64)
    partial.writeUInt32LE(300, central + 24)
    await expect(assertZipInflatesWithinLimits(partial, LIMITS)).rejects.toThrow(/zip64/i)
    // a ZIP64 field with no marker at all
    const unmarked = Buffer.from(partial)
    unmarked.writeUInt32LE(
      zip64.readUInt32LE(zip64.indexOf(Buffer.from(NAME)) - 30 + 18),
      central + 20,
    )
    unmarked.writeUInt32LE(0, central + 42)
    await expect(assertZipInflatesWithinLimits(unmarked, LIMITS)).rejects.toThrow(/zip64/i)
    // a marker the field holds no value for
    const short = toZip64(await onePart(300), undefined, ['usize', 'csize'])
    short.writeUInt32LE(0xffffffff, short.lastIndexOf(Buffer.from(NAME)) - 46 + 42)
    await expect(assertZipInflatesWithinLimits(short, LIMITS)).rejects.toThrow(/zip64/i)
  })

  it("opens an ordinary ZIP64 entry that moves only its sizes, as Go's zip64.zip does", async () => {
    // Go's archive/zip testdata zip64.zip and zip64-2.zip: both sizes in the ZIP64 field,
    // the local header offset an ordinary 32-bit value
    const sizes = toZip64(await onePart(300), undefined, ['usize', 'csize'])
    expect(await opens(sizes)).toBe(300)
    await expect(assertZipInflatesWithinLimits(sizes, LIMITS)).resolves.toBeUndefined()
    expect(readCentralDirectory(sizes)).toMatchObject([{ name: NAME, usize: 300 }])
    const liar = toZip64(await onePart(1024 * KB, 300), undefined, ['usize', 'csize'])
    await expect(assertZipInflatesWithinLimits(liar, LIMITS)).rejects.toThrow(/inflates past/)
  })

  it('refuses a locator just before a plain end record, which fflate would follow', async () => {
    // the locator and a ZIP64 record hidden in the last central record's comment
    const plain = await onePart(300)
    const eocd = plain.length - 22
    const size = plain.readUInt32LE(eocd + 12)
    const offset = plain.readUInt32LE(eocd + 16)
    const hidden = Buffer.alloc(76)
    hidden.writeUInt32LE(0x06064b50, 0)
    hidden.writeBigUInt64LE(44n, 4)
    hidden.writeBigUInt64LE(1n, 24)
    hidden.writeBigUInt64LE(1n, 32)
    hidden.writeBigUInt64LE(BigInt(size + 76), 40)
    hidden.writeBigUInt64LE(BigInt(offset), 48)
    hidden.writeUInt32LE(0x07064b50, 56)
    hidden.writeBigUInt64LE(BigInt(eocd), 64)
    hidden.writeUInt32LE(1, 72)
    const zip = Buffer.concat([plain.subarray(0, eocd), hidden, plain.subarray(eocd)])
    zip.writeUInt16LE(76, offset + 32)
    zip.writeUInt32LE(size + 76, zip.length - 10)
    await expect(assertZipInflatesWithinLimits(zip, LIMITS)).rejects.toThrow(/zip64/i)
  })
})

describe('central and local records', () => {
  it('refuses central and local records that disagree on name, flags or method', async () => {
    const plain = await onePart(300)
    const local = plain.indexOf(Buffer.from(NAME)) - 30
    await expect(assertZipInflatesWithinLimits(plain, LIMITS)).resolves.toBeUndefined()
    const renamed = Buffer.from(plain)
    renamed.write('X', local + 30)
    const flagged = Buffer.from(plain)
    flagged.writeUInt16LE(flagged.readUInt16LE(local + 6) ^ 0x2, local + 6)
    const stored = Buffer.from(plain)
    stored.writeUInt16LE(0, local + 8)
    for (const zip of [renamed, flagged, stored])
      await expect(assertZipInflatesWithinLimits(zip, LIMITS)).rejects.toThrow(/local header/)
  })

  it('tolerates the data-descriptor and UTF-8 flag bits differing between the two records', async () => {
    const plain = await onePart(300)
    const local = plain.indexOf(Buffer.from(NAME)) - 30
    for (const bit of [0x8, 0x800, 0x808]) {
      const zip = Buffer.from(plain)
      zip.writeUInt16LE(zip.readUInt16LE(local + 6) ^ bit, local + 6)
      await expect(assertZipInflatesWithinLimits(zip, LIMITS)).resolves.toBeUndefined()
    }
  })
})
