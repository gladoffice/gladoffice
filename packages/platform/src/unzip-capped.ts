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

export function unzipCapped(bytes: Uint8Array, caps: UnzipCaps): Record<string, Uint8Array> {
  let total = 0
  let count = 0
  return unzipSync(bytes, {
    filter(file) {
      count += 1
      total += file.originalSize
      if (file.originalSize > caps.entry || total > caps.total || count > caps.count)
        throw new Error(
          `zip rejected: ${file.name} declares ${file.originalSize} bytes (limits ${caps.entry} an entry, ${caps.total} in all, ${caps.count} entries)`,
        )
      return true
    },
  })
}
