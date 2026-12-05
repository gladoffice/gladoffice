// SPDX-License-Identifier: Apache-2.0
/**
 * A ZIP's entry names, read from its bytes without decompressing (magic.ts names a ZIP by
 * them; Sheets checks an Office package's part names before opening it, part-case.ts). Its own
 * module so a reader of names does not load the magic-byte table (conversions.md, Budgets).
 */

/** whether `pattern` is at `offset` */
export function at(bytes: Uint8Array, offset: number, pattern: readonly number[]): boolean {
  if (bytes.length < offset + pattern.length) return false
  return pattern.every((byte, index) => bytes[offset + index] === byte)
}

/** a little-endian 16-bit number */
export const u16 = (bytes: Uint8Array, offset: number) => bytes[offset]! | (bytes[offset + 1]! << 8)
/** a little-endian 32-bit number */
export const u32 = (bytes: Uint8Array, offset: number) =>
  (u16(bytes, offset) | (u16(bytes, offset + 2) << 16)) >>> 0

/** the central directory's entries: each name with its declared uncompressed size */
function centralEntries(bytes: Uint8Array): { name: string; size: number }[] {
  const decoder = new TextDecoder()
  const entries: { name: string; size: number }[] = []
  // the end of central directory record, in the last 64 KiB and 22 bytes
  for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 65_557); end--) {
    if (!at(bytes, end, [0x50, 0x4b, 0x05, 0x06])) continue
    let offset = u32(bytes, end + 16)
    for (let index = u16(bytes, end + 10); index > 0; index--) {
      if (!at(bytes, offset, [0x50, 0x4b, 0x01, 0x02])) break
      const length = u16(bytes, offset + 28)
      const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + length))
      entries.push({ name, size: u32(bytes, offset + 24) })
      offset += 46 + length + u16(bytes, offset + 30) + u16(bytes, offset + 32)
    }
    break
  }
  return entries
}

/**
 * Each entry's uncompressed size as its central directory declares it (0xFFFFFFFF for a
 * ZIP64 entry); empty when the directory cannot be read.
 */
export function zipEntrySizes(bytes: Uint8Array): Map<string, number> {
  return new Map(centralEntries(bytes).map(({ name, size }) => [name, size]))
}

/** the names of a ZIP's entries, from its central directory, else its local headers */
export function zipNames(bytes: Uint8Array): string[] {
  const names = centralEntries(bytes).map(({ name }) => name)
  if (names.length) return names
  const decoder = new TextDecoder()
  // a truncated or odd file: walk the local headers while their sizes are known
  let offset = 0
  while (names.length < 200 && at(bytes, offset, [0x50, 0x4b, 0x03, 0x04])) {
    const length = u16(bytes, offset + 26)
    names.push(decoder.decode(bytes.subarray(offset + 30, offset + 30 + length)))
    if (u16(bytes, offset + 6) & 8) break
    offset += 30 + length + u16(bytes, offset + 28) + u32(bytes, offset + 18)
  }
  return names
}
