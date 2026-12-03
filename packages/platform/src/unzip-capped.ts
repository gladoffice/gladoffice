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

/** Read a checked entry, forwarding output only when the caller needs it. */
export function readZipPayload(
  read: (offset: number, length: number) => Uint8Array,
  entry: Pick<CentralEntry, 'name' | 'method' | 'usize' | 'csize' | 'dataStart'>,
  output?: (chunk: Uint8Array) => void,
): number {
  const meter = new ZipPayloadReader(entry)
  if (!entry.csize && !entry.usize) return 0
  const accept = (chunk: Uint8Array) => {
    meter.accept(chunk)
    if (chunk.length) output?.(chunk)
  }
  const inflater = entry.method === 8 ? new Inflate(accept) : undefined
  const state = inflater as unknown as InflateState
  let at = 0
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
        const left = state.p.length - (state.s.p & 7 ? 1 : 0) + entry.csize - at
        if (left > 0) refuse(`${entry.name} keeps ${left} compressed bytes after its end`)
      }
    }
  }
  if (at !== entry.csize) refuse(`${entry.name} ends before its compressed size`)
  return meter.size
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
    if (entry.method === 0) {
      if (entry.csize !== entry.usize)
        refuse(
          `${name} holds ${entry.csize > entry.usize ? 'more' : 'fewer'} bytes than it declares`,
        )
      if (selected)
        files[name] = new Uint8Array(bytes.subarray(entry.dataStart, entry.dataStart + entry.csize))
      continue
    }
    if (entry.method !== 8) refuse(`${name} uses compression method ${entry.method}`)
    const out = new Uint8Array(entry.usize)
    let offset = 0
    const size = readZipPayload(
      (at, len) => bytes.subarray(at, at + len),
      entry,
      (chunk) => {
        out.set(chunk, offset)
        offset += chunk.length
      },
    )
    if (size !== entry.usize) refuse(`${name} holds fewer bytes than it declares`)
    if (selected) files[name] = out
  }
  return files
}
