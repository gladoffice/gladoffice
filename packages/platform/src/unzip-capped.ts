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
 */
import { Inflate, strFromU8 } from 'fflate'
import { DEFAULT_ZIP_LIMITS, readCentralDirectory, ZipLimitError } from '@gladoffice/zip-gate'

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
 */
interface InflateState {
  s: { f?: number; l?: unknown; p: number }
  p: Uint8Array
}

/**
 * `data` inflated into exactly `size` bytes; one byte more, or fewer, is refused, and so is
 * input left after the end of the DEFLATE stream (fflate would copy that tail again on every
 * later step).
 */
export function inflateExactly(
  read: (offset: number, length: number) => Uint8Array,
  compressed: number,
  size: number,
  name: string,
): Uint8Array {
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
  let left = 0
  try {
    for (let at = 0; ;) {
      const length = Math.min(STEP, compressed - at)
      const chunk = read(at, length)
      if (chunk.length !== length) throw new Error('unexpected end of file')
      at += chunk.length
      inflate.push(chunk, at >= compressed)
      if (over) break
      if (state.s.f && !state.s.l) {
        left = state.p.length - (state.s.p & 7 ? 1 : 0) + (compressed - at)
        break
      }
      if (at >= compressed) break
    }
  } catch (error) {
    refuse(`${name} cannot be inflated (${error instanceof Error ? error.message : error})`)
  }
  if (over)
    throw new ZipLimitError(`${name} holds more bytes than it declares`, {
      entry: name,
      limit: size,
    })
  if (filled !== size) refuse(`${name} holds fewer bytes than it declares`)
  if (left > 0) refuse(`${name} keeps ${left} compressed bytes after its end`)
  return out
}

const DEFAULT_CAPS = {
  entry: DEFAULT_ZIP_LIMITS.maxPartBytes,
  total: DEFAULT_ZIP_LIMITS.maxTotalBytes,
  count: DEFAULT_ZIP_LIMITS.maxParts,
}

export function unzipCapped(
  bytes: Uint8Array,
  caps: UnzipCaps = DEFAULT_CAPS,
  select?: (name: string, size: number) => boolean,
): Record<string, Uint8Array> {
  let entries
  try {
    entries = readCentralDirectory(bytes, caps.count)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return refuse(message.replace(/^zip( rejected)?: /, ''))
  }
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
  const files: Record<string, Uint8Array> = Object.create(null)
  for (const entry of entries) {
    const name = strFromU8(entry.rawName, !(entry.flags & 0x800))
    const selected = !select || select(name, entry.usize)
    if (!selected && !entry.directory) continue
    const data = bytes.subarray(entry.dataStart, entry.dataStart + entry.csize)
    let out: Uint8Array
    if (entry.method === 0) {
      if (data.length !== entry.usize)
        refuse(
          `${name} holds ${data.length > entry.usize ? 'more' : 'fewer'} bytes than it declares`,
        )
      out = new Uint8Array(data)
    } else if (entry.method === 8)
      out = inflateExactly(
        (at, length) => data.subarray(at, at + length),
        data.length,
        entry.usize,
        name,
      )
    else return refuse(`${name} uses compression method ${entry.method}`)
    if (selected) files[name] = out
  }
  return files
}
