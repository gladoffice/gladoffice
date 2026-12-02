// SPDX-License-Identifier: Apache-2.0
/**
 * A small zip read whole (a dotLottie, a HyperFrames composition, a settings backup;
 * docs/spec/quality.md, Malformed files). fflate's `unzipSync` allocates the size each entry
 * declares and checks each entry only just before it expands it, so a few hundred bytes
 * could ask for gigabytes, and an entry that declares too little is cut short without a
 * word. Here the whole central directory is read and capped first (each entry, the total,
 * the count), then each entry is expanded into one byte more than it declares and must fill
 * exactly what it declared (security reviews 2026-11-13, 2026-12-02 and 2026-12-03).
 */
import { inflateSync, strFromU8 } from 'fflate'

export interface UnzipCaps {
  /** bytes an entry may declare */
  entry: number
  /** bytes all entries may declare together */
  total: number
  /** entries */
  count: number
}

interface Entry {
  name: string
  method: number
  csize: number
  usize: number
  local: number
}

const refuse = (why: string): never => {
  throw new Error(`zip rejected: ${why}`)
}

/** Every entry the central directory lists; zip64 and encrypted entries are refused. */
function centralDirectory(bytes: Uint8Array): Entry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--)
    if (view.getUint32(at, true) === 0x06054b50) {
      eocd = at
      break
    }
  if (eocd < 0) refuse('no end of central directory')
  const count = view.getUint16(eocd + 10, true)
  const offset = view.getUint32(eocd + 16, true)
  if (count === 0xffff || offset === 0xffffffff) refuse('zip64 is not read here')
  const entries: Entry[] = []
  let at = offset
  for (let index = 0; index < count; index++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50)
      refuse('corrupt central directory')
    const flags = view.getUint16(at + 8, true)
    const nameLength = view.getUint16(at + 28, true)
    if (flags & 1) refuse('encrypted entry')
    if (at + 46 + nameLength > bytes.length) refuse('corrupt central directory')
    entries.push({
      name: strFromU8(bytes.subarray(at + 46, at + 46 + nameLength), !(flags & 0x800)),
      method: view.getUint16(at + 10, true),
      csize: view.getUint32(at + 20, true),
      usize: view.getUint32(at + 24, true),
      local: view.getUint32(at + 42, true),
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return entries
}

export function unzipCapped(bytes: Uint8Array, caps: UnzipCaps): Record<string, Uint8Array> {
  const entries = centralDirectory(bytes)
  if (entries.length > caps.count) refuse(`${entries.length} entries (limit ${caps.count})`)
  let total = 0
  for (const entry of entries) {
    // a stored entry is its compressed bytes, whatever it declares uncompressed
    const size = Math.max(entry.usize, entry.method === 0 ? entry.csize : 0)
    total += size
    if (size > caps.entry || total > caps.total)
      refuse(
        `${entry.name} declares ${size} bytes (limits ${caps.entry} an entry, ${caps.total} in all)`,
      )
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const files: Record<string, Uint8Array> = {}
  for (const entry of entries) {
    const at = entry.local
    if (at + 30 > bytes.length || view.getUint32(at, true) !== 0x04034b50)
      refuse(`${entry.name} has no local header`)
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true)
    if (start + entry.csize > bytes.length) refuse(`${entry.name} runs past the file`)
    const data = bytes.subarray(start, start + entry.csize)
    let out: Uint8Array
    if (entry.method === 0) out = data.slice()
    else if (entry.method === 8) out = inflateSync(data, { out: new Uint8Array(entry.usize + 1) })
    else return refuse(`${entry.name} uses compression method ${entry.method}`)
    if (out.length !== entry.usize)
      refuse(
        `${entry.name} holds ${out.length > entry.usize ? 'more' : 'fewer'} bytes than it declares`,
      )
    files[entry.name] = out
  }
  return files
}
