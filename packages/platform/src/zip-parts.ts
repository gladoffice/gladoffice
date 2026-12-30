// SPDX-License-Identifier: Apache-2.0
import { readCentralDirectory, type CentralEntry } from '@gladoffice/zip-gate'

/**
 * The XML part limit (docs/spec/quality.md, Malformed files): zip-gate, the engines'
 * shared gate, allows 512 MiB a part, and an honest 400 MB XML part (a 400 KB file)
 * exhausts any XML parser. GladOffice's entry points refuse a zip whose XML part declares
 * more than 64 MiB inflated before an engine reads it; media parts keep zip-gate's limits.
 *
 * Only the central directory is read. A part that declares less than it inflates to is
 * caught by zip-gate's metered inflate, which every engine runs before it parses, so the
 * declared sizes this check trusts are the ones the engines hold to.
 */

export const MAX_XML_PART_BYTES = 64 * 1024 * 1024

/** The parts an engine parses as XML. */
const XML_PART = /\.(?:xml|rels|vml|musicxml|mscx)$/i

export class PartTooLargeError extends Error {
  readonly part: string
  readonly bytes: number
  readonly limit: number
  constructor(part: string, bytes: number, limit: number) {
    // worded like zip-gate's refusals, which callers and logs already know
    super(`zip rejected: XML part ${part} declares ${bytes} uncompressed bytes (limit ${limit})`)
    this.name = 'PartTooLargeError'
    this.part = part
    this.bytes = bytes
    this.limit = limit
  }
}

/**
 * Throws `PartTooLargeError` for the first XML part declaring more than `limit` bytes.
 * Anything that is not a readable zip directory passes: the engines refuse it in their
 * own words.
 */
export function assertXmlPartsWithinLimit(
  bytes: Uint8Array,
  limit: number = MAX_XML_PART_BYTES,
): void {
  let entries: CentralEntry[]
  try {
    // zip-gate's own reader, ZIP64 included: a layout it refuses here it refuses again in the engines
    entries = readCentralDirectory(bytes)
  } catch {
    return
  }
  for (const { rawName, usize } of entries) {
    const name = new TextDecoder().decode(rawName)
    if (usize > limit && XML_PART.test(name)) throw new PartTooLargeError(name, usize, limit)
  }
}
