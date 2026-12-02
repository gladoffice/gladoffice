// SPDX-License-Identifier: Apache-2.0
/**
 * A small zip read whole (a dotLottie, a HyperFrames composition; docs/spec/quality.md,
 * Malformed files): fflate's `unzipSync` allocates the size each entry declares, so a file of
 * a few hundred bytes could ask for gigabytes. Each entry's declared size, their total and
 * their count are capped first; fflate never grows an entry past its declared size, so the
 * declared caps bound the memory (security review 2026-11-13).
 */
import { unzipSync } from 'fflate'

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
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const bad = (name: string) => new Error(`zip rejected: ${name} lies outside the file`)
  let eocd = -1
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--)
    if (view.getUint32(at, true) === EOCD) {
      eocd = at
      break
    }
  if (eocd < 0) throw bad('the central directory')
  const out: Record<string, Uint8Array> = {}
  const text = new TextDecoder()
  let pos = view.getUint32(eocd + 16, true)
  for (let i = view.getUint16(eocd + 10, true); i > 0; i--) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== CENTRAL) throw bad('an entry')
    const nameLength = view.getUint16(pos + 28, true)
    const name = text.decode(bytes.subarray(pos + 46, pos + 46 + nameLength))
    if (names.has(name)) {
      const size = view.getUint32(pos + 20, true)
      const local = view.getUint32(pos + 42, true)
      if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL) throw bad(name)
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      if (start + size > bytes.length) throw bad(name)
      out[name] = bytes.subarray(start, start + size)
    }
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
  return out
}
