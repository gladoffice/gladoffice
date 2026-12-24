// SPDX-License-Identifier: Apache-2.0
import type JSZip from 'jszip'
import { crc32 } from '@gladoffice/platform/png'

/** An entry's bytes, refused when they do not match the CRC the archive
 * stores for them (an entry renamed on load was checked then) */
export async function checkedEntryBytes(entry: JSZip.JSZipObject | null, path: string) {
  if (!entry) throw new Error(`Workbook is missing ${path}.`)
  const bytes = await entry.async('uint8array')
  const stored = (entry as unknown as { _data?: { crc32?: unknown } })._data?.crc32
  if (typeof stored === 'number' && stored >>> 0 !== crc32(bytes))
    throw new Error(`Workbook entry ${path} is damaged: its checksum does not match.`)
  return bytes
}
