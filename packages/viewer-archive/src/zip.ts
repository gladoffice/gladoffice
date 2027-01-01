// SPDX-License-Identifier: Apache-2.0
/**
 * A zip's entries from its central directory (sizes, dates and the encryption flag that
 * fflate's own reader does not give), each unpacked with fflate on demand.
 */
import { Inflate, inflateSync } from 'fflate'
import { crc32 } from '@gladoffice/platform/png'
import { inSlices } from '@gladoffice/platform/slices'
import { ArchiveError, type Entry } from './archive'

// one for all names: a decoder for each of 60,000 takes longer than the rest of the reading
const utf8 = new TextDecoder('utf-8', { fatal: true })
const lenientUtf8 = new TextDecoder()

/** a name in UTF-8; undefined when it is in an encoding the zip does not say */
function utf8Name(bytes: Uint8Array, isUtf8: boolean): string | undefined {
  if (isUtf8) return lenientUtf8.decode(bytes)
  try {
    return utf8.decode(bytes)
  } catch {
    return undefined
  }
}

/**
 * The decoder of names Windows wrote in its own encoding (GBK on Chinese Windows), told from
 * all of them together: one short name says too little.
 */
async function legacyNames(names: Uint8Array[]): Promise<TextDecoder> {
  const { detectLegacyEncoding } = await import('@gladoffice/platform/text-legacy')
  const found = detectLegacyEncoding(new Uint8Array(names.flatMap((name) => [...name, 10])))
  return new TextDecoder(found.startsWith('utf-') ? 'latin1' : found)
}

function dosDate(time: number, date: number): Date | undefined {
  if (!date) return undefined
  return new Date(
    1980 + (date >>> 9),
    ((date >>> 5) & 15) - 1,
    date & 31,
    time >>> 11,
    (time >>> 5) & 63,
    (time & 31) * 2,
  )
}

const u64 = (view: DataView, at: number) =>
  view.getUint32(at, true) + view.getUint32(at + 4, true) * 2 ** 32

export async function readZip(bytes: Uint8Array): Promise<Entry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === 0x06054b50) {
      eocd = at
      break
    }
  }
  if (eocd < 0) throw new ArchiveError('corrupt')
  let count = view.getUint16(eocd + 10, true)
  let offset = view.getUint32(eocd + 16, true)
  if ((count === 0xffff || offset === 0xffffffff) && eocd >= 20) {
    if (view.getUint32(eocd - 20, true) === 0x07064b50) {
      const at = u64(view, eocd - 12)
      if (at + 56 > bytes.length || view.getUint32(at, true) !== 0x06064b50)
        throw new ArchiveError('corrupt')
      count = u64(view, at + 32)
      offset = u64(view, at + 48)
    }
  }
  const entries: Entry[] = []
  const legacy: { entry: Entry; name: Uint8Array }[] = []
  let at = offset
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50)
      throw new ArchiveError('corrupt')
    const flags = view.getUint16(at + 8, true)
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    let packed = view.getUint32(at + 20, true)
    let size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    let local = view.getUint32(at + 42, true)
    // traditional or strong encryption, or WinZip AES
    if (flags & 0x41 || method === 99) throw new ArchiveError('encrypted')
    const name = bytes.subarray(at + 46, at + 46 + nameLength)
    const path = utf8Name(name, (flags & 0x800) !== 0)
    // zip64: the sizes and offset that did not fit, in this order
    let extra = at + 46 + nameLength
    const extraEnd = extra + extraLength
    while (extra + 4 <= extraEnd) {
      const id = view.getUint16(extra, true)
      const length = view.getUint16(extra + 2, true)
      if (id === 1) {
        let field = extra + 4
        const next = () => {
          if (field + 8 > Math.min(extra + 4 + length, extraEnd, bytes.length))
            throw new ArchiveError('corrupt')
          field += 8
          return u64(view, field - 8)
        }
        if (size === 0xffffffff) size = next()
        if (packed === 0xffffffff) packed = next()
        if (local === 0xffffffff) local = next()
      }
      extra += 4 + length
    }
    const entry: Entry = {
      path: path?.replace(/\/$/, '') ?? '',
      dir: name.at(-1) === 0x2f,
      size,
      packed,
      modified: dosDate(view.getUint16(at + 12, true), view.getUint16(at + 14, true)),
      wallClock: true,
      read: async () => {
        if (entry.blocked) throw new ArchiveError('tooLarge')
        return inSlices(unpack(bytes, view, { local, method, packed, size, crc }))
      },
    }
    entries.push(entry)
    if (path === undefined) legacy.push({ entry, name })
    at = extraEnd + commentLength
  }
  if (legacy.length) {
    const decoder = await legacyNames(legacy.map(({ name }) => name))
    for (const { entry, name } of legacy) entry.path = decoder.decode(name).replace(/\/$/, '')
  }
  return entries
}

/** packed bytes inflated between two yields */
const STEP = 0x4000

function* unpack(
  bytes: Uint8Array,
  view: DataView,
  entry: { local: number; method: number; packed: number; size: number; crc: number },
): Generator<void, Uint8Array> {
  const { local, method, packed, size } = entry
  if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50)
    throw new ArchiveError('corrupt')
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
  const data = bytes.subarray(start, start + packed)
  if (data.length !== packed) throw new ArchiveError('corrupt')
  if (method !== 0 && method !== 8) throw new ArchiveError('method')
  // unpacked into the declared size: an entry that lies about it fails, never grows
  const out = new Uint8Array(size)
  let end = 0
  let crc = 0
  const add = (part: Uint8Array) => {
    if (end + part.length > size) throw new ArchiveError('corrupt')
    out.set(part, end)
    end += part.length
    crc = crc32(part, crc)
  }
  // a stream costs far more than a small entry's own work, and an archive can hold thousands
  const inflate = method === 8 && packed > STEP ? new Inflate(add) : null
  for (let from = 0; ; from += STEP) {
    const last = from + STEP >= packed
    const part = data.subarray(from, from + STEP)
    try {
      if (inflate) inflate.push(part, last)
      else add(method === 8 ? inflateSync(data, { out }) : part)
    } catch {
      throw new ArchiveError('corrupt')
    }
    if (last) break
    yield
  }
  // damaged bytes of the right length are refused, never handed out
  if (end !== size || crc !== entry.crc) throw new ArchiveError('corrupt')
  return out
}
