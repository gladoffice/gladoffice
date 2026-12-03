// SPDX-License-Identifier: Apache-2.0
// The gate reads the end records as JSZip does, ZIP64 included, so the directory it meters is
// the one the engines open (retro-hardening review r2, 2026-12-03).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { assertZipInflatesWithinLimits, readCentralDirectory } from '../src/index'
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

  it('caps the entry count from the end record before reading any name', () => {
    const many = Buffer.alloc(22)
    many.writeUInt32LE(0x06054b50, 0)
    many.writeUInt16LE(50000, 8)
    many.writeUInt16LE(50000, 10)
    expect(() => readCentralDirectory(many, 8)).toThrow(/50000 entries/)
  })
})
