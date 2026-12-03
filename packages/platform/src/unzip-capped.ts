// SPDX-License-Identifier: Apache-2.0
/**
 * A small zip read whole (a dotLottie, a HyperFrames composition; docs/spec/quality.md,
 * Malformed files): fflate's `unzipSync` allocates the size each entry declares, so a file of
 * a few hundred bytes could ask for gigabytes. Each entry's declared size, their total and
 * their count are capped first; fflate never grows an entry past its declared size, so the
 * declared caps bound the memory (security review 2026-11-13).
 */
import { Inflate, unzipSync } from 'fflate'

export interface UnzipCaps {
  /** bytes an entry may declare */
  entry: number
  /** bytes all entries may declare together */
  total: number
  /** entries */
  count: number
}

/**
 * The entries within the caps. A stored entry `view` picks is a view into `bytes`, not a
 * copy (a project's sounds: no second copy of a large file).
 */
export function unzipCapped(
  bytes: Uint8Array,
  caps: UnzipCaps,
  view?: (name: string) => boolean,
): Record<string, Uint8Array> {
  let total = 0
  let count = 0
  const viewed = new Set<string>()
  const out = unzipSync(bytes, {
    filter(file) {
      count += 1
      total += file.originalSize
      if (file.originalSize > caps.entry || total > caps.total || count > caps.count)
        throw new Error(
          `zip rejected: ${file.name} declares ${file.originalSize} bytes (limits ${caps.entry} an entry, ${caps.total} in all, ${caps.count} entries)`,
        )
      if (file.compression === 0 && view?.(file.name)) {
        viewed.add(file.name)
        return false
      }
      return true
    },
  })
  if (viewed.size) Object.assign(out, storedViews(bytes, viewed))
  return out
}

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50

/** the stored entries `names` as views into `bytes`, found by the central directory */
function storedViews(bytes: Uint8Array, names: Set<string>): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {}
  for (const entry of zipDirectory(bytes)) if (names.has(entry.name)) out[entry.name] = entry.data()
  return out
}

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
 */
export function zipDirectory(
  bytes: Uint8Array,
  caps?: { entries: number; bytes: number },
): ZipDirectoryEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const bad = (name: string) => new Error(`zip rejected: ${name} lies outside the file`)
  const base = Math.max(0, bytes.length - 22 - 0xffff)
  const { start, length, count } = centralDirectoryOf(bytes.subarray(base), base, caps)
  return centralRecords(bytes.subarray(start, start + length), count).map(
    ({ name, method, csize, size, local }) => ({
      name,
      method,
      size,
      data() {
        if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL) throw bad(name)
        const at = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
        if (at + csize > bytes.length) throw bad(name)
        return bytes.subarray(at, at + csize)
      },
    }),
  )
}

/**
 * Deflated `data` inflated by slices, refused the moment its output passes `size` (the size its
 * entry declares), when it ends short of it, or when a single byte is left after the stream's
 * final block: pushing stops at that block, so neither an understated size nor a tail after
 * the stream costs more than a slice. A slice may give no output (a stored block is held until
 * it is whole); only the stream's own end counts.
 */
export function inflateWithin(data: Uint8Array, size: number, name: string): Uint8Array {
  const out = new Uint8Array(size)
  let written = 0
  const inflate = new Inflate((chunk) => {
    if (written + chunk.length > size)
      throw new Error(`zip rejected: ${name} inflates past its declared size`)
    out.set(chunk, written)
    written += chunk.length
  })
  const state = inflate as unknown as FflateState
  // a slice of 1 KiB inflates to at most about 1 MiB
  const SLICE = 1024
  // no stream at all never reaches a final block: an empty entry is 03 00
  let ended = false
  for (let at = 0; at < data.length && !ended; at += SLICE) {
    inflate.push(data.subarray(at, at + SLICE), at + SLICE >= data.length)
    ended = streamEnded(state)
    // bytes left once the final block is read, in this slice or past it, lie after the stream
    if (ended && (at + SLICE < data.length || afterEnd(state) > 0))
      throw new Error(`zip rejected: ${name} has data after its end`)
  }
  if (!ended || written !== size)
    throw new Error(`zip rejected: ${name} does not inflate to the size it declares`)
  return out
}

/**
 * fflate's streaming state (fflate 0.8): `s.f` is set once the final block's header is read,
 * `s.l` holds the Huffman table of a block still open, `p` the input not yet consumed and
 * `s.p` the bits of its first byte already read. fflate itself stops at `s.f && !s.l`; its
 * ondata `final` flag only repeats the flag given to push. Pinned by the inflate tests.
 */
interface FflateState {
  s: { f?: number; l?: unknown; p?: number }
  p: Uint8Array
}
const streamEnded = (inflate: FflateState) => Boolean(inflate.s.f) && !inflate.s.l
/** the whole bytes left after the final block (a partly read byte holds the stream's last bits) */
const afterEnd = (inflate: FflateState) => inflate.p.length - (inflate.s.p ? 1 : 0)
