// SPDX-License-Identifier: Apache-2.0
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
const XML_PART = /\.(?:xml|rels|vml|musicxml)$/i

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

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50

/**
 * Throws `PartTooLargeError` for the first XML part declaring more than `limit` bytes.
 * Anything that is not a readable zip directory passes: the engines refuse it in their
 * own words.
 */
export function assertXmlPartsWithinLimit(
  bytes: Uint8Array,
  limit: number = MAX_XML_PART_BYTES,
): void {
  if (bytes.length < 22) return
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === EOCD) {
      eocd = at
      break
    }
  }
  if (eocd < 0) return
  const count = view.getUint16(eocd + 10, true)
  const end = Math.min(
    bytes.length,
    view.getUint32(eocd + 16, true) + view.getUint32(eocd + 12, true),
  )
  let pos = view.getUint32(eocd + 16, true)
  const names = new TextDecoder()
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || view.getUint32(pos, true) !== CENTRAL) return
    const nameLength = view.getUint16(pos + 28, true)
    if (pos + 46 + nameLength > end) return
    const name = names.decode(bytes.subarray(pos + 46, pos + 46 + nameLength))
    const size = view.getUint32(pos + 24, true)
    // 0xffffffff is a zip64 size, which the engines refuse themselves
    if (size > limit && XML_PART.test(name)) throw new PartTooLargeError(name, size, limit)
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
}
