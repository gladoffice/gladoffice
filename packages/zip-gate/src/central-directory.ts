// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The central directory as JSZip reads it, ZIP64 included, shared by the zip bomb gate and
 * by `unzipCapped` (@gladoffice/platform), so the entries a cap checks are the entries a
 * reader opens (retro-hardening reviews r2 and r3, 2026-12-03; docs/spec/quality.md,
 * Malformed files). The local-header pass and the latin1 names come from the gate's own
 * reader.
 *
 * JSZip takes the last end-record signature in the file, switches to ZIP64 when any of six
 * end-record fields holds its marker, takes the last locator signature in the file and
 * resolves offsets from a moved base when the records leave a gap. fflate's `unzipSync`
 * (templates, compressed MusicXML) switches to ZIP64 whenever a locator sits just before the
 * end record and reads an entry's ZIP64 field only then. Every layout where these readers
 * could land on other records or sizes is refused rather than reconciled: the locator must sit
 * just before the end record exactly when a marker announces ZIP64, the ZIP64 record where it
 * points, with no extensible data; the directory must end where the ZIP64 record (or the end
 * record) starts and be read to its last byte; a classic field without its marker must equal
 * the ZIP64 one; one disk only; an entry's ZIP64 field appears only in a ZIP64 archive, once,
 * with all three of its record's fields marked; the local header names the same name, flags
 * and method. JSZip reads numbers through 32-bit shifts, so a ZIP64 value from 2^31 up is
 * refused too.
 *
 * Free of Node builtins and of any other package: the engines' renderer bundles reach it.
 */

/** One entry of the central directory, its data located through its local header. */
export interface CentralEntry {
  /** the name as latin1, byte for byte; only for messages and the gate's directory test */
  name: string
  /** the name's bytes (UTF-8 when bit 11 of `flags` is set) */
  rawName: Uint8Array
  flags: number
  method: number
  csize: number
  usize: number
  /** first byte of the entry's data, after the local header's own name and extra field */
  dataStart: number
  /**
   * a directory as JSZip takes it: a name ending in '/' or the DOS directory attribute
   * (external attributes & 0x10, whatever the system that made it)
   */
  directory: boolean
}

const EOCD_SIG = 0x06054b50
const ZIP64_EOCD_SIG = 0x06064b50
const ZIP64_LOCATOR_SIG = 0x07064b50
const CENTRAL_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50
const M16 = 0xffff
const M32 = 0xffffffff
const FLAG_ENCRYPTED = 0x1
const ZIP64_FIELD = 0x0001

const corrupt = (why = 'corrupt central directory'): Error => new Error(`zip: ${why}`)

/**
 * Reads the central directory of `bytes`; more than `maxEntries` entries is refused from the
 * end record's count, before any record is read.
 */
export function readCentralDirectory(bytes: Uint8Array, maxEntries = Infinity): CentralEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (at: number) => view.getUint16(at, true)
  const u32 = (at: number) => view.getUint32(at, true)
  const u64 = (at: number) => {
    const low = u32(at)
    if (u32(at + 4) !== 0 || low >= 0x80000000) throw corrupt('zip64 value out of range')
    return low
  }
  const last = (signature: number) => {
    for (let at = bytes.length - 4; at >= 0; at--) if (u32(at) === signature) return at
    return -1
  }

  const eocd = last(EOCD_SIG)
  if (eocd < 0) throw new Error('zip: end of central directory not found')
  if (eocd + 22 > bytes.length) throw corrupt('truncated end of central directory')
  let disk = u16(eocd + 4)
  let cdDisk = u16(eocd + 6)
  let onDisk = u16(eocd + 8)
  let count = u16(eocd + 10)
  let size = u32(eocd + 12)
  let offset = u32(eocd + 16)
  let directoryEnd = eocd
  if (
    disk === M16 ||
    cdDisk === M16 ||
    onDisk === M16 ||
    count === M16 ||
    size === M32 ||
    offset === M32
  ) {
    const locator = eocd - 20
    if (locator < 0 || last(ZIP64_LOCATOR_SIG) !== locator)
      throw corrupt('zip64 locator is not just before the end record')
    if (u32(locator + 4) !== 0 || u32(locator + 16) > 1)
      throw new Error('zip: multi-disk archives are not supported')
    const record = u64(locator + 8)
    if (record + 56 !== locator || u32(record) !== ZIP64_EOCD_SIG || u64(record + 4) !== 44)
      throw corrupt('zip64 end record is not where the locator points')
    const zip64 = {
      disk: u32(record + 16),
      cdDisk: u32(record + 20),
      onDisk: u64(record + 24),
      count: u64(record + 32),
      size: u64(record + 40),
      offset: u64(record + 48),
    }
    if (
      (disk !== M16 && disk !== zip64.disk) ||
      (cdDisk !== M16 && cdDisk !== zip64.cdDisk) ||
      (onDisk !== M16 && onDisk !== zip64.onDisk) ||
      (count !== M16 && count !== zip64.count) ||
      (size !== M32 && size !== zip64.size) ||
      (offset !== M32 && offset !== zip64.offset)
    )
      throw corrupt('the end record and the zip64 end record disagree')
    ;({ disk, cdDisk, onDisk, count, size, offset } = zip64)
    directoryEnd = record
  } else if (eocd >= 20 && u32(eocd - 20) === ZIP64_LOCATOR_SIG) {
    // fflate follows a locator whatever the end record says
    throw corrupt('zip64 locator before an end record that announces no zip64')
  }
  const isZip64 = directoryEnd !== eocd
  if (disk !== 0 || cdDisk !== 0) throw new Error('zip: multi-disk archives are not supported')
  if (onDisk !== count) throw corrupt('the entries on this disk differ from the total')
  if (count > maxEntries)
    throw new Error(`zip rejected: ${count} parts exceeds the ${maxEntries} limit`)
  if (offset > directoryEnd || size > directoryEnd - offset) throw corrupt()
  // JSZip takes a gap before the end records as prepended data and resolves every offset
  // from another base; the gate would then check records JSZip never reads.
  if (offset + size !== directoryEnd)
    throw new Error('zip: the central directory does not end where the end record starts')

  const entries: CentralEntry[] = []
  let at = offset
  for (let index = 0; index < count; index++) {
    if (at + 46 > directoryEnd || u32(at) !== CENTRAL_SIG) throw corrupt()
    const flags = u16(at + 8)
    if (flags & FLAG_ENCRYPTED) throw new Error('zip: encrypted entries are not supported')
    const nameLength = u16(at + 28)
    const extraStart = at + 46 + nameLength
    const extraEnd = extraStart + u16(at + 30)
    const next = extraEnd + u16(at + 32)
    if (next > directoryEnd) throw corrupt()
    let csize = u32(at + 20)
    let usize = u32(at + 24)
    let local = u32(at + 42)
    // JSZip takes the last ZIP64 field and fflate the first: there must be one at most
    let field = -1
    let fieldLength = 0
    for (let pos = extraStart; pos + 4 < extraEnd;) {
      const end = pos + 4 + u16(pos + 2)
      if (end > extraEnd) throw corrupt('an extra field runs past its record')
      if (u16(pos) === ZIP64_FIELD) {
        if (field >= 0) throw corrupt('two zip64 fields in one record')
        field = pos + 4
        fieldLength = end - field
      }
      pos = end
    }
    const diskMarked = u16(at + 34) === M16
    const marked = [usize, csize, local].filter((value) => value === M32).length
    if (field >= 0 || marked || diskMarked) {
      // a size every reader resolves alike, or none: a ZIP64 archive (fflate reads the field
      // only there), and a field holding exactly the values its record marks, in APPNOTE
      // order (uncompressed size, compressed size, local offset, disk), as JSZip and fflate
      // read them
      if (!isZip64) throw corrupt('zip64 field in an archive without zip64 end records')
      if (field < 0 || fieldLength !== 8 * marked + (diskMarked ? 4 : 0))
        throw corrupt('zip64 field and record disagree')
      const take = () => {
        const value = u64(field)
        field += 8
        return value
      }
      if (usize === M32) usize = take()
      if (csize === M32) csize = take()
      if (local === M32) local = take()
      if (diskMarked && u32(field) !== 0)
        throw new Error('zip: multi-disk archives are not supported')
    }
    const rawName = bytes.subarray(at + 46, extraStart)
    entries.push({
      name: latin1(rawName),
      rawName,
      flags,
      method: u16(at + 10),
      csize,
      usize,
      dataStart: local,
      directory: rawName.at(-1) === 0x2f || (u32(at + 38) & 0x10) !== 0,
    })
    at = next
  }
  // JSZip reads central records while their signature matches, whatever the count says:
  // the directory is read to its last byte, so no record past the count reaches it unchecked.
  if (at !== directoryEnd) throw corrupt('the central directory holds more than it counts')

  // The local header's own lengths win: they may differ from the central copy. Its name,
  // flags and method may not: JSZip opens the local name, the caps checked the central one.
  // Writers differ on the data-descriptor (bit 3) and UTF-8 (bit 11) bits between the two
  // copies, and the name bytes are compared anyway: those two bits may differ (owner
  // decision, 2026-12-03).
  for (const entry of entries) {
    const header = entry.dataStart
    if (header + 30 > bytes.length || u32(header) !== LOCAL_SIG)
      throw corrupt(`corrupt local header for ${entry.name}`)
    const nameLength = u16(header + 26)
    const start = header + 30 + nameLength + u16(header + 28)
    if (
      (u16(header + 6) ^ entry.flags) & ~0x808 ||
      u16(header + 8) !== entry.method ||
      nameLength !== entry.rawName.length ||
      header + 30 + nameLength > bytes.length ||
      bytes.subarray(header + 30, header + 30 + nameLength).some((b, i) => b !== entry.rawName[i])
    )
      throw corrupt(`local header for ${entry.name} differs from its central record`)
    if (start > bytes.length || entry.csize > bytes.length - start)
      throw corrupt(
        `entry ${entry.name} declares ${entry.csize} bytes at ${start}, ` +
          `outside the ${bytes.length}-byte archive`,
      )
    entry.dataStart = start
  }
  return entries
}

/** The bytes as latin1, preserved one for one (JSZip's raw name before decoding). */
function latin1(bytes: Uint8Array): string {
  let out = ''
  for (const byte of bytes) out += String.fromCharCode(byte)
  return out
}
