// SPDX-License-Identifier: Apache-2.0
/**
 * A small zip read whole (a dotLottie, a HyperFrames composition; docs/spec/quality.md,
 * Malformed files): fflate's `unzipSync` allocates the size each entry declares, so a file of
 * a few hundred bytes could ask for gigabytes. Each entry's declared size, their total and
 * their count are capped first; fflate never inflates an entry past its declared size and
 * copies a stored entry at its compressed length, so capping the larger of the two bounds the
 * memory (security reviews 2026-11-13 and 2026-12-02).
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

export function unzipCapped(bytes: Uint8Array, caps: UnzipCaps): Record<string, Uint8Array> {
  let total = 0
  let count = 0
  return unzipSync(bytes, {
    filter(file) {
      // a stored entry is copied at its compressed length, whatever it declares uncompressed
      const size =
        file.compression === 0 ? Math.max(file.size, file.originalSize) : file.originalSize
      count += 1
      total += size
      if (size > caps.entry || total > caps.total || count > caps.count)
        throw new Error(
          `zip rejected: ${file.name} declares ${size} bytes (limits ${caps.entry} an entry, ${caps.total} in all, ${caps.count} entries)`,
        )
      return true
    },
  })
}
