// SPDX-License-Identifier: Apache-2.0
// A zip's central directory read without inflating it: entry names, times and the stored data
// of the DEFLATE entries (repairPackage inflates the large ones itself; dropMacros keeps times).

import { assertZipInflatesWithinLimits, DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'
import type { Kind } from './package'

/** False for unreadable ZIP metadata. A package that exceeds its budget reports the limit. */
export async function checkedOfficeZip(bytes: Uint8Array, kind: Kind): Promise<boolean> {
  const limits =
    kind === 'xlsx' ? { ...DEFAULT_ZIP_LIMITS, maxTotalBytes: 256 * 1024 ** 2 } : DEFAULT_ZIP_LIMITS
  try {
    await assertZipInflatesWithinLimits(bytes, limits)
    return true
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('zip:')) return false
    throw error
  }
}

/**
 * Each entry's modification time from the zip's central directory, so a rebuilt package
 * keeps them instead of taking the clock (two saves of the same content give the same
 * bytes).
 */
export function entryTimes(bytes: Uint8Array): Map<string, Date> {
  return new Map([...zipDirectory(bytes)].map(([name, entry]) => [name, entry.time]))
}

export interface Entry {
  name: string
  time: Date
  /** the stored data of a DEFLATE entry with plain 32-bit sizes, else empty */
  data: Uint8Array
  /** its declared inflated size, -1 when `data` is empty */
  size: number
}

/**
 * The zip's central directory by name (the first entry of a name). Names are decoded as
 * fflate decodes them; a zip this cannot read gives none.
 */
export function zipDirectory(bytes: Uint8Array): Map<string, Entry> {
  const found = new Map<string, Entry>()
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) return found
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const utf8 = new TextDecoder()
  const latin1 = new TextDecoder('latin1')
  for (let i = 0; i < count && at + 46 <= bytes.length; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) break
    const flags = view.getUint16(at + 8, true)
    const time = view.getUint16(at + 12, true)
    const date = view.getUint16(at + 14, true)
    const nameLength = view.getUint16(at + 28, true)
    const name = (flags & 0x800 ? utf8 : latin1).decode(
      bytes.subarray(at + 46, at + 46 + nameLength),
    )
    const when = new Date(
      (date >> 9) + 1980,
      ((date >> 5) & 15) - 1,
      date & 31,
      time >> 11,
      (time >> 5) & 63,
      (time & 31) * 2,
    )
    const method = view.getUint16(at + 10, true)
    const stored = view.getUint32(at + 20, true)
    const size = view.getUint32(at + 24, true)
    const local = view.getUint32(at + 42, true)
    let data: Uint8Array = new Uint8Array(0)
    // an encrypted or zip64 entry, or one whose local header is not where it says, is
    // left to fflate
    if (
      method === 8 &&
      !(flags & 1) &&
      stored !== 0xffffffff &&
      size !== 0xffffffff &&
      local + 30 <= bytes.length &&
      view.getUint32(local, true) === 0x04034b50
    ) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      if (start + stored <= bytes.length) data = bytes.subarray(start, start + stored)
    }
    if (!found.has(name)) found.set(name, { name, time: when, data, size: data.length ? size : -1 })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return found
}
