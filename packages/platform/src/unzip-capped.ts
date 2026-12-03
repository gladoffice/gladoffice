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
  let eocd = -1
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--)
    if (view.getUint32(at, true) === EOCD) {
      eocd = at
      break
    }
  if (eocd < 0) throw bad('the central directory')
  const out: ZipDirectoryEntry[] = []
  const text = new TextDecoder()
  const start = view.getUint32(eocd + 16, true)
  const length = view.getUint32(eocd + 12, true)
  const count = view.getUint16(eocd + 10, true)
  if (caps && count > caps.entries) throw new Error(`more than ${caps.entries} entries`)
  if (caps && length > caps.bytes)
    throw new Error('zip rejected: the central directory is longer than the limit')
  // the directory ends where its end record starts: nothing hides between them
  if (start + length !== eocd)
    throw new Error('zip rejected: the central directory does not end where its end record starts')
  let pos = start
  for (let i = count; i > 0; i--) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CENTRAL) throw bad('an entry')
    const nameLength = view.getUint16(pos + 28, true)
    const name = text.decode(bytes.subarray(pos + 46, pos + 46 + nameLength))
    const csize = view.getUint32(pos + 20, true)
    const local = view.getUint32(pos + 42, true)
    out.push({
      name,
      method: view.getUint16(pos + 10, true),
      size: view.getUint32(pos + 24, true),
      data() {
        if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL) throw bad(name)
        const start =
          local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
        if (start + csize > bytes.length) throw bad(name)
        return bytes.subarray(start, start + csize)
      },
    })
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
  // the records the count names fill exactly the length the directory records: a record past
  // it (an appended second entry) or a count short of it is a damaged directory
  if (pos !== start + length)
    throw new Error('zip rejected: the central directory does not hold the records it counts')
  return out
}

/**
 * Deflated `data` inflated by slices, refused the moment its output passes `size` (the size its
 * entry declares), when it ends short of it, or when its stream has ended with data left after
 * it: no more than one slice is pushed past the output's end or past a slice that gives
 * nothing, so neither an understated size nor a tail after the stream's end costs more than
 * a slice.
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
  // a slice of 1 KiB inflates to at most about 1 MiB
  const SLICE = 1024
  const afterEnd = () => new Error(`zip rejected: ${name} has data after its end`)
  for (let at = 0; at < data.length; at += SLICE) {
    const last = at + SLICE >= data.length
    // the output is whole: at most the stream's last bits are left, never another slice
    if (written === size && size > 0 && !last) throw afterEnd()
    const before = written
    inflate.push(data.subarray(at, at + SLICE), last)
    // a slice of a stream gives output; one that gives none lies past the stream's end
    if (!last && written === before) throw afterEnd()
  }
  if (written !== size)
    throw new Error(`zip rejected: ${name} does not inflate to the size it declares`)
  return out
}
