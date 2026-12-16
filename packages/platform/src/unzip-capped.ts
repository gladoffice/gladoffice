// SPDX-License-Identifier: Apache-2.0
/**
 * A small zip read whole (a dotLottie, a HyperFrames composition, a settings backup;
 * docs/spec/quality.md, Malformed files). fflate's `unzipSync` allocates the size each entry
 * declares and checks each entry only just before it expands it, so a few hundred bytes
 * could ask for gigabytes, and an entry that declares too little is cut short without a
 * word. Here the central directory is read as the engines' zip gate reads it (ZIP64
 * included, `readCentralDirectory` in @gladoffice/zip-gate), the count capped from the end
 * record and every entry and the total capped before anything is expanded; then each entry
 * is inflated in small steps that stop as soon as it passes what it declares, and it must
 * fill exactly what it declared (security reviews 2026-11-13, 2026-12-02 and 2026-12-03).
 * An audio project's reader (`zipDirectory`) and the write guard's look at a file's end
 * (`centralDirectoryOf`, `centralRecords`) read the directory here too.
 */
import { Inflate, strFromU8 } from 'fflate'
import {
  DEFAULT_ZIP_LIMITS,
  readCentralDirectory,
  ZipPayloadReader,
  ZipLimitError,
  type CentralEntry,
} from '@gladoffice/zip-gate'

export interface UnzipCaps {
  /** bytes an entry may declare */
  entry: number
  /** bytes all entries may declare together */
  total: number
  /** entries */
  count: number
}

/** Compressed bytes inflated per step: DEFLATE expands at most about 1,032 times. */
const STEP = 4096

const refuse = (why: string): never => {
  throw new Error(`zip rejected: ${why}`)
}

/**
 * fflate's streaming state (fflate 0.8): `s.f` the last block begun, `s.l` a block still
 * open, `p` the input not yet consumed, `s.p` the bits already read of its first byte.
 * Pinned by the inflate tests.
 */
interface InflateState {
  s: { f?: number; l?: unknown; p: number }
  p: Uint8Array
}

/**
 * Deflated `data` inflated into exactly `size` bytes (the size its entry declares): one byte
 * more is refused as soon as it is made, fewer is refused, and so is input left after the end
 * of the DEFLATE stream (fflate would copy that tail again on every later step). A stream
 * that never ends is refused; an empty stream (03 00) is read, and so is an entry with no
 * stream at all that declares 0 bytes (Word writes those; zip-gate reads them alike).
 */
export function inflateWithin(data: Uint8Array, size: number, name: string): Uint8Array {
  if (!data.length && !size) return new Uint8Array()
  const out = new Uint8Array(size)
  let filled = 0
  let over = false
  const inflate = new Inflate((chunk) => {
    if (over || filled + chunk.length > size) over = true
    else {
      out.set(chunk, filled)
      filled += chunk.length
    }
  })
  const state = inflate as unknown as InflateState
  let ended = false
  let left = 0
  try {
    for (let at = 0; at < data.length;) {
      const chunk = data.subarray(at, at + STEP)
      at += chunk.length
      inflate.push(chunk, at >= data.length)
      if (over) break
      if (state.s.f && !state.s.l) {
        ended = true
        left = state.p.length - (state.s.p & 7 ? 1 : 0) + (data.length - at)
        break
      }
    }
  } catch (error) {
    refuse(`${name} cannot be inflated (${error instanceof Error ? error.message : error})`)
  }
  if (over) refuse(`${name} inflates past its declared size`)
  if (left > 0) refuse(`${name} has data after its end (${left} compressed bytes)`)
  if (!ended || filled !== size) refuse(`${name} does not inflate to the size it declares`)
  return out
}

/**
 * A checked entry read in 4 KiB slices by `read` (a file's bytes, not held whole), its output
 * forwarded only when the caller needs it; the bytes it inflates to. Refused past the size it
 * declares (`ZipPayloadReader`), with data after the end of its DEFLATE stream, or when the
 * stream never ends (a deflated entry with no data that declares bytes included). An entry
 * with no data that declares 0 bytes, stored or deflated (Word writes those), or a directory
 * entry, is empty.
 */
export function readZipPayload(
  read: (offset: number, length: number) => Uint8Array,
  entry: Pick<CentralEntry, 'name' | 'method' | 'usize' | 'csize' | 'dataStart'>,
  output?: (chunk: Uint8Array) => void,
): number {
  const meter = new ZipPayloadReader(entry)
  if (
    (entry.method === 0 || entry.method === 8 || entry.name.endsWith('/')) &&
    !entry.csize &&
    !entry.usize
  )
    return 0
  const accept = (chunk: Uint8Array) => {
    meter.accept(chunk)
    if (chunk.length) output?.(chunk)
  }
  const inflater = entry.method === 8 ? new Inflate(accept) : undefined
  const state = inflater as unknown as InflateState
  let at = 0
  let ended = false
  if (inflater && !entry.csize) refuse(`${entry.name} has an empty DEFLATE stream`)
  for (const chunk of meter.chunks(read, entry.dataStart)) {
    at += chunk.length
    if (!inflater) accept(chunk)
    else {
      try {
        inflater.push(chunk, at === entry.csize)
      } catch (error) {
        if (error instanceof ZipLimitError) throw error
        refuse(
          `${entry.name} cannot be inflated (${error instanceof Error ? error.message : error})`,
        )
      }
      if (state.s.f && !state.s.l) {
        ended = true
        const left = state.p.length - (state.s.p & 7 ? 1 : 0) + entry.csize - at
        if (left > 0) refuse(`${entry.name} keeps ${left} compressed bytes after its end`)
        break
      }
    }
  }
  if (!inflater && at !== entry.csize) refuse(`${entry.name} ends before its compressed size`)
  if (inflater && !ended) refuse(`${entry.name} does not inflate to the end of its stream`)
  return meter.size
}

/** The central directory of `bytes` as the zip gate reads it, at most `count` entries. */
function centralEntries(bytes: Uint8Array, count: number): CentralEntry[] {
  try {
    return readCentralDirectory(bytes, count)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return refuse(message.replace(/^zip( rejected)?: /, ''))
  }
}

/** An entry's name: UTF-8 when its flag says so, else byte for byte, as fflate names it. */
const nameOf = (entry: CentralEntry) => strFromU8(entry.rawName, !(entry.flags & 0x800))

const DEFAULT_CAPS = {
  entry: DEFAULT_ZIP_LIMITS.maxPartBytes,
  total: DEFAULT_ZIP_LIMITS.maxTotalBytes,
  count: DEFAULT_ZIP_LIMITS.maxParts,
}

/**
 * The entries within the caps. `select`: only the entries it picks (by name and declared
 * size) are read and kept; every declaration is still capped and every name checked. A stored
 * entry `view` picks is a view into `bytes`, not a copy (a project's sounds: no second copy of
 * a large file).
 */
export function unzipCapped(
  bytes: Uint8Array,
  caps: UnzipCaps = DEFAULT_CAPS,
  select?: (name: string, size: number) => boolean,
  view?: (name: string) => boolean,
): Record<string, Uint8Array> {
  const entries = centralEntries(bytes, caps.count)
  let total = 0
  for (const entry of entries) {
    // a stored entry is its compressed bytes, whatever it declares uncompressed
    const size = Math.max(entry.usize, entry.method === 0 ? entry.csize : 0)
    if (entry.directory && size) refuse(`directory entry ${entry.name} carries data`)
    total += size
    if (size > caps.entry || total > caps.total)
      refuse(
        `${entry.name} declares ${size} bytes (limits ${caps.entry} an entry, ${caps.total} in all)`,
      )
  }
  // no prototype: an entry named `__proto__` is an entry like any other
  const files: Record<string, Uint8Array> = Object.create(null)
  // every name, kept or not: one entry never stands in for another of the same decoded name
  const seen = new Set<string>()
  for (const entry of entries) {
    const name = nameOf(entry)
    // two entries that decode to one name (a leading U+FEFF is dropped in decoding): never
    // one kept silently in the other's place
    if (seen.has(name)) refuse(`two entries decode to the same name: ${name}`)
    seen.add(name)
    const keep = !select || select(name, entry.usize)
    // a directory entry is read either way: one that holds data is refused
    if (!keep && !entry.directory) continue
    if (entry.method === 0 && entry.csize !== entry.usize)
      refuse(`${name} holds ${entry.csize > entry.usize ? 'more' : 'fewer'} bytes than it declares`)
    const data = bytes.subarray(entry.dataStart, entry.dataStart + entry.csize)
    let out: Uint8Array
    if (entry.method === 0) out = view?.(name) ? data : data.slice()
    else if (entry.method === 8) out = inflateWithin(data, entry.usize, name)
    else return refuse(`${name} uses compression method ${entry.method}`)
    if (out.length !== entry.usize)
      refuse(`${name} holds ${out.length > entry.usize ? 'more' : 'fewer'} bytes than it declares`)
    if (keep) files[name] = out
  }
  return files
}

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50

/** an entry as the central directory gives it; its data still compressed, as a view */
export interface ZipDirectoryEntry {
  readonly name: string
  /** 0 stored, 8 deflated */
  readonly method: number
  /** the uncompressed size it declares */
  readonly size: number
  data(): Uint8Array
}

/** A record of a ZIP's central directory. */
interface CentralRecord {
  name: string
  method: number
  /** compressed and inflated sizes */
  csize: number
  size: number
  /** where its local header starts */
  local: number
}

/**
 * Where a ZIP's central directory lies, read from `tail`, the file's bytes from offset `base` to
 * its end (at least its last 22 + 65,535). Throws when there is no end record, when the
 * directory counts more entries or is longer than `caps` allow (before a name is read), or
 * when it does not end where its end record starts. The reader and the write guard share it.
 */
export function centralDirectoryOf(
  tail: Uint8Array,
  base: number,
  caps?: { entries: number; bytes: number },
): { start: number; length: number; count: number } {
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
  let eocd = -1
  for (let at = tail.length - 22; at >= 0 && eocd < 0; at--)
    if (view.getUint32(at, true) === EOCD) eocd = at
  if (eocd < 0) throw new Error('zip rejected: the central directory lies outside the file')
  const start = view.getUint32(eocd + 16, true)
  const length = view.getUint32(eocd + 12, true)
  const count = view.getUint16(eocd + 10, true)
  if (caps && count > caps.entries) throw new Error(`more than ${caps.entries} entries`)
  if (caps && length > caps.bytes)
    throw new Error('zip rejected: the central directory is longer than the limit')
  // the directory ends where its end record starts: nothing hides between them
  if (start + length !== base + eocd)
    throw new Error('zip rejected: the central directory does not end where its end record starts')
  return { start, length, count }
}

/**
 * The `count` records of the central directory `dir`. Throws unless exactly that many fill it:
 * a record past them (an appended second entry) or a count short of them is a damaged directory.
 */
export function centralRecords(dir: Uint8Array, count: number): CentralRecord[] {
  const view = new DataView(dir.buffer, dir.byteOffset, dir.byteLength)
  const text = new TextDecoder()
  const out: CentralRecord[] = []
  let pos = 0
  for (let i = count; i > 0; i--) {
    if (pos + 46 > dir.length || view.getUint32(pos, true) !== CENTRAL)
      throw new Error('zip rejected: an entry lies outside the central directory')
    const nameLength = view.getUint16(pos + 28, true)
    out.push({
      name: text.decode(dir.subarray(pos + 46, pos + 46 + nameLength)),
      method: view.getUint16(pos + 10, true),
      csize: view.getUint32(pos + 20, true),
      size: view.getUint32(pos + 24, true),
      local: view.getUint32(pos + 42, true),
    })
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
  if (pos !== dir.length)
    throw new Error('zip rejected: the central directory does not hold the records it counts')
  return out
}

/**
 * A ZIP's central directory, read without inflating anything. Throws when it is damaged, and,
 * with `caps`, when it counts more entries or is longer than they allow, before a name is read.
 * The records are then read as the zip gate reads them (`readCentralDirectory`): each local
 * header names the same entry, and its data lies inside the file.
 */
export function zipDirectory(
  bytes: Uint8Array,
  caps?: { entries: number; bytes: number },
): ZipDirectoryEntry[] {
  const base = Math.max(0, bytes.length - 22 - 0xffff)
  const { count } = centralDirectoryOf(bytes.subarray(base), base, caps)
  return centralEntries(bytes, count).map((entry) => ({
    name: nameOf(entry),
    method: entry.method,
    size: entry.usize,
    data: () => bytes.subarray(entry.dataStart, entry.dataStart + entry.csize),
  }))
}
