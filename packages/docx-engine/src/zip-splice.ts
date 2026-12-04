// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Raw zip splicing for lazy media (Node only): entries are copied between
 * archives through a bounded reader. Slimming skips the media it replaces.
 */
import { open, type FileHandle } from 'node:fs/promises'
import { crc32, createInflateRaw } from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import {
  LAZY_MEDIA_PLACEHOLDER_BYTES,
  isLazyMediaPart,
  lazyMediaHashOf,
  lazyMediaPlaceholder,
} from './lazy-media'
import {
  assertDeclaredSizesWithinLimits,
  DEFAULT_ZIP_LIMITS,
  locateFileCentralDirectory,
  readCentralRecords,
  ZipPayloadReader,
  ZIP_TAIL_BYTES,
  zipEntryDataStart,
  type ZipLimits,
} from '@gladoffice/zip-gate'

export interface ZipEntry {
  name: string
  nameBytes: Buffer
  flags: number
  method: number
  time: number
  date: number
  crc: number
  csize: number
  usize: number
  verMade: number
  verNeed: number
  intAttr: number
  extAttr: number
  /** first byte of the (compressed) data inside the archive */
  dataOffset: number
}

export interface ByteSource {
  size: number
  read(offset: number, length: number): Promise<Buffer>
}

export interface ZipFile extends ByteSource {
  entries: Map<string, ZipEntry>
  close(): Promise<void>
}

const SIG_LOCAL = 0x04034b50
const SIG_CENTRAL = 0x02014b50
const SIG_EOCD = 0x06054b50
const FLAG_DATA_DESCRIPTOR = 0x8
const FLAG_UTF8 = 0x800

export function bufferSource(buf: Buffer): ByteSource {
  return {
    size: buf.length,
    read: async (offset, length) => buf.subarray(offset, offset + length),
  }
}

function fileSource(fh: FileHandle, size: number): ByteSource {
  return {
    size,
    async read(offset, length) {
      const buf = Buffer.alloc(length)
      let done = 0
      while (done < length) {
        const { bytesRead } = await fh.read(buf, done, length - done, offset + done)
        if (bytesRead === 0) throw new Error('zip: unexpected end of file')
        done += bytesRead
      }
      return buf
    },
  }
}

export async function readZipEntries(
  src: ByteSource,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<ZipEntry[]> {
  const tailLen = Math.min(src.size, ZIP_TAIL_BYTES)
  const tail = await src.read(src.size - tailLen, tailLen)
  const location = locateFileCentralDirectory(tail, src.size, limits.maxParts)
  if (!location) throw new Error('zip: end of central directory not found')
  const records = readCentralRecords(await src.read(location.offset, location.size), location)
  assertDeclaredSizesWithinLimits(records, limits)
  const entries: ZipEntry[] = []
  for (const record of records) {
    const { flags, method, csize, usize } = record
    const nameBytes = Buffer.from(record.rawName)
    const name = nameBytes.toString(flags & FLAG_UTF8 ? 'utf8' : 'latin1')
    const local = await src.read(record.localOffset, 30 + nameBytes.length)
    const dataOffset = zipEntryDataStart(record, local, src.size)
    if (method === 0 && csize > usize)
      throw new Error(`zip rejected: part ${name} inflates past the ${usize} bytes it declares`)
    if (record.directory && (csize || method !== 0))
      await readPayload(src, { name, method, csize, usize, dataOffset })
    const { header } = record
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
    entries.push({
      name,
      nameBytes,
      flags,
      // Splicing a checked empty directory needs no compressed bytes from the source.
      method: record.directory ? 0 : method,
      csize: record.directory ? 0 : csize,
      usize,
      dataOffset,
      time: view.getUint16(12, true),
      date: view.getUint16(14, true),
      crc: view.getUint32(16, true),
      verMade: view.getUint16(4, true),
      verNeed: view.getUint16(6, true),
      intAttr: view.getUint16(36, true),
      extAttr: view.getUint32(38, true),
    })
  }
  return entries
}

/**
 * Opens a file-backed archive. The caller owns the handle and must call
 * close() in a finally block. The handle is closed automatically when
 * opening fails.
 */
export async function openZipFile(path: string): Promise<ZipFile> {
  const fh = await open(path, 'r')
  try {
    const { size } = await fh.stat()
    const src = fileSource(fh, size)
    const entries = new Map<string, ZipEntry>()
    for (const e of await readZipEntries(src)) entries.set(e.name, e)
    return { ...src, entries, close: () => fh.close() }
  } catch (err) {
    await fh.close()
    throw err
  }
}

interface OutEntry {
  meta: Omit<ZipEntry, 'dataOffset'>
  data: Buffer
}

/** Writes a plain (non-zip64) archive: data descriptors are folded into the
 *  headers and extra fields dropped, so every entry is self-describing. */
export function writeZip(entries: OutEntry[]): Buffer {
  if (entries.length >= 0xffff) throw new Error('zip: too many entries for a plain archive')
  const chunks: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const { meta, data } of entries) {
    const flags = meta.flags & ~FLAG_DATA_DESCRIPTOR
    const local = Buffer.alloc(30)
    local.writeUInt32LE(SIG_LOCAL, 0)
    local.writeUInt16LE(meta.verNeed, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(meta.method, 8)
    local.writeUInt16LE(meta.time, 10)
    local.writeUInt16LE(meta.date, 12)
    local.writeUInt32LE(meta.crc, 14)
    local.writeUInt32LE(meta.csize, 18)
    local.writeUInt32LE(meta.usize, 22)
    local.writeUInt16LE(meta.nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(SIG_CENTRAL, 0)
    central.writeUInt16LE(meta.verMade, 4)
    central.writeUInt16LE(meta.verNeed, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(meta.method, 10)
    central.writeUInt16LE(meta.time, 12)
    central.writeUInt16LE(meta.date, 14)
    central.writeUInt32LE(meta.crc, 16)
    central.writeUInt32LE(meta.csize, 20)
    central.writeUInt32LE(meta.usize, 24)
    central.writeUInt16LE(meta.nameBytes.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(meta.intAttr, 36)
    central.writeUInt32LE(meta.extAttr, 38)
    central.writeUInt32LE(offset, 42)
    chunks.push(local, meta.nameBytes, data)
    centrals.push(central, meta.nameBytes)
    offset += 30 + meta.nameBytes.length + data.length
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0)
  if (offset + cdSize > 0xffffffff) throw new Error('zip: archive too large for a plain archive')
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(SIG_EOCD, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, ...centrals, eocd])
}

export interface SlimDocx {
  bytes: Buffer
  /** stripped part paths */
  lazyParts: string[]
}

/**
 * Copy of the archive with its lazy-media parts replaced by placeholders
 * naming `hash`; null when less than `minBytes` of media would be stripped.
 * Does not close zip; the caller retains ownership of the handle.
 */
export async function slimDocx(
  zip: ZipFile,
  hash: string,
  minBytes: number,
): Promise<SlimDocx | null> {
  const lazy = [...zip.entries.values()].filter((e) => isLazyMediaPart(e.name) && e.usize > 0)
  if (lazy.reduce((n, e) => n + e.usize, 0) < minBytes) return null
  const placeholder = Buffer.from(lazyMediaPlaceholder(hash))
  const placeholderCrc = crc32(placeholder)
  const out: OutEntry[] = []
  for (const e of zip.entries.values()) {
    if (isLazyMediaPart(e.name) && e.usize > 0) {
      out.push({
        meta: {
          ...e,
          method: 0,
          crc: placeholderCrc,
          csize: placeholder.length,
          usize: placeholder.length,
        },
        data: placeholder,
      })
    } else {
      out.push(await spliceEntry(zip, e))
    }
  }
  return { bytes: writeZip(out), lazyParts: lazy.map((e) => e.name) }
}

type PayloadEntry = Pick<ZipEntry, 'name' | 'method' | 'csize' | 'usize' | 'dataOffset'>

/** Check the bytes as they are read. Splicing keeps compressed chunks only within the reservation. */
async function readPayload(
  src: ByteSource,
  entry: PayloadEntry,
  output?: (data: Buffer) => void,
  compressed?: (data: Buffer) => void,
): Promise<void> {
  const meter = new ZipPayloadReader(entry)
  if (!entry.csize && !entry.usize) return
  async function* chunks() {
    for await (const chunk of meter.chunks((at, len) => src.read(at, len), entry.dataOffset)) {
      compressed?.(chunk)
      yield chunk
    }
  }
  const consume = async (stream: AsyncIterable<Buffer>) => {
    for await (const chunk of stream) {
      meter.accept(chunk)
      output?.(chunk)
    }
  }
  if (entry.method === 0) await consume(chunks())
  else {
    const inflate = createInflateRaw()
    await pipeline(chunks(), inflate, consume)
    if (inflate.bytesWritten !== entry.csize)
      throw new Error(`zip: ${entry.name} keeps compressed bytes after its end`)
  }
}

async function spliceEntry(src: ByteSource, e: ZipEntry): Promise<OutEntry> {
  const chunks: Buffer[] = []
  const keep = (chunk: Buffer) => {
    chunks.push(chunk)
  }
  const deflated = e.method === 8 && e.csize <= e.usize
  await readPayload(src, e, deflated ? undefined : keep, deflated ? keep : undefined)
  const data = Buffer.concat(chunks)
  return { data, meta: deflated ? e : { ...e, method: 0, csize: data.length, usize: data.length } }
}

/** The uncompressed bytes of a part requested from a lazy archive. */
export async function readZipPart(src: ByteSource, e: ZipEntry): Promise<Buffer> {
  const chunks: Buffer[] = []
  await readPayload(src, e, (chunk) => chunks.push(chunk))
  return Buffer.concat(chunks)
}

/** the placeholder hash when the entry is one, else null */
async function placeholderHash(src: ByteSource, e: ZipEntry): Promise<string | null> {
  if (e.usize !== LAZY_MEDIA_PLACEHOLDER_BYTES) return null
  return lazyMediaHashOf(await readZipPart(src, e))
}

/** hashes named by the placeholders in a saved archive (empty when none) */
export async function lazyMediaHashesIn(bytes: Buffer): Promise<Set<string>> {
  const src = bufferSource(bytes)
  const hashes = new Set<string>()
  for (const e of await readZipEntries(src)) {
    const hash = await placeholderHash(src, e)
    if (hash) hashes.add(hash)
  }
  return hashes
}

/**
 * Saved archive with every placeholder swapped back for the original part
 * bytes; the input is returned as-is when it holds no placeholders.
 *
 * Takes ownership of every ZipFile returned by sourceFor and closes each
 * one before returning or throwing, including on error paths. Provide a
 * fresh handle per hash (for example `() => openZipFile(path)`) and do not
 * reuse a handle after the call.
 */
export async function materializeDocx(
  bytes: Buffer,
  sourceFor: (hash: string) => Promise<ZipFile | null>,
): Promise<Buffer> {
  const src = bufferSource(bytes)
  const entries = await readZipEntries(src)
  const out: OutEntry[] = []
  const replacements = new Map<ZipEntry, { source: ZipFile; original: ZipEntry }>()
  const cache = new Map<string, ZipFile | null>()
  const owned = new Set<ZipFile>()
  try {
    for (const e of entries) {
      const hash = await placeholderHash(src, e)
      if (!hash) continue
      let source = cache.get(hash)
      if (source === undefined) {
        source = await sourceFor(hash)
        cache.set(hash, source)
        if (source) owned.add(source)
      }
      const original = source?.entries.get(e.name)
      if (!source || !original) throw new Error(`lazy media source unavailable for ${e.name}`)
      replacements.set(e, { source, original })
    }
    if (!replacements.size) return bytes
    const destination = entries.map((e) => replacements.get(e)?.original ?? e)
    assertDeclaredSizesWithinLimits(destination)
    // writeZip retains the restored payloads until the whole output buffer is allocated.
    let reserved = 22
    for (const e of entries) {
      const replacement = replacements.get(e)
      reserved += 30 + 46 + 2 * e.nameBytes.length
      if (replacement) {
        // spliceEntry keeps a deflated part compressed (else its expanded bytes), and the
        // output ZIP holds the same bytes once more
        const { method, usize, csize } = replacement.original
        reserved += 2 * (method === 8 && csize <= usize ? csize : usize)
      } else reserved += e.csize
    }
    if (reserved > DEFAULT_ZIP_LIMITS.maxTotalBytes)
      throw new Error(
        `zip: restoring this document needs ${reserved} bytes (limit ${DEFAULT_ZIP_LIMITS.maxTotalBytes})`,
      )
    for (const e of entries) {
      const replacement = replacements.get(e)
      if (replacement) {
        const restored = await spliceEntry(replacement.source, replacement.original)
        out.push({ data: restored.data, meta: { ...restored.meta, nameBytes: e.nameBytes } })
      } else {
        out.push({ meta: e, data: bytes.subarray(e.dataOffset, e.dataOffset + e.csize) })
      }
    }
    return writeZip(out)
  } finally {
    for (const source of owned) {
      try {
        await source.close()
      } catch {
        // ignore close errors so the original result is preserved
      }
    }
  }
}
