// SPDX-License-Identifier: Apache-2.0
// The gate of docs/spec/quality.md, Malformed files. Upstream's reads the directory by its own
// record count and knows no ZIP64; this one reads it as JSZip does and refuses every layout
// that another reader could take differently.
import { verifiedSize, type ZipLimits } from '../index'
import {
  assertZipEntryCount,
  readCentralDirectory,
  ZipLimitError,
  type CentralEntry,
} from './central-directory'

/** Part-count / per-part / total caps shared by the docx and pptx engines. */
export const DEFAULT_ZIP_LIMITS = {
  maxParts: 10000,
  maxPartBytes: 256 * 1024 * 1024,
  maxTotalBytes: 512 * 1024 * 1024,
} as const

/** What the declared-size pass needs to know about one part. */
export interface DeclaredPart {
  name: string
  usize: number
  directory?: boolean
}

/**
 * The part-count / per-part / total declared-size gate.
 *
 * Split out of the JSZip-backed `assertZipWithinLimits` in the engines so a
 * raw entry reader can apply the same limits before it copies anything.
 * Advisory only — it costs nothing when the archive tells the truth and
 * nothing at all when it lies; `assertZipInflatesWithinLimits` is the gate
 * that holds against a forged declaration.
 */
export function assertDeclaredSizesWithinLimits(
  parts: readonly DeclaredPart[],
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): void {
  assertZipEntryCount(parts.length, limits.maxParts)
  let total = 0
  for (const part of parts) {
    if (part.directory && part.usize !== 0)
      throw new ZipLimitError(
        `directory entry ${part.name} declares ${part.usize} uncompressed bytes`,
        { entry: part.name, bytes: part.usize, limit: 0 },
      )
    if (part.usize > limits.maxPartBytes) {
      throw new ZipLimitError(
        `part ${part.name} declares ${part.usize} uncompressed bytes ` +
          `(limit ${limits.maxPartBytes})`,
        { entry: part.name, bytes: part.usize, limit: limits.maxPartBytes },
      )
    }
    if (part.usize > 0) total += part.usize
  }
  if (total > limits.maxTotalBytes) {
    throw new ZipLimitError(
      `total uncompressed size ${total} exceeds the ` + `${limits.maxTotalBytes} limit`,
      { bytes: total, limit: limits.maxTotalBytes },
    )
  }
}

/** The metered gate: a part that inflates past what it declares stops one byte later. */
export async function assertZipInflatesWithinLimits(
  bytes: Uint8Array,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<void> {
  await readVerifiedZipDirectory(bytes, limits)
}

/** The checked records for readers that also need central metadata. */
export async function readVerifiedZipDirectory(
  bytes: Uint8Array,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
): Promise<CentralEntry[]> {
  const entries = readCentralDirectory(bytes, limits.maxParts)
  assertDeclaredSizesWithinLimits(entries, limits)
  for (const part of entries) {
    if (!part.directory) await sizeOf(bytes, part)
    else if (part.csize > 0 && !(await inflatesToNothing(bytes, part)))
      throw new Error(`zip rejected: directory entry ${part.name} carries data`)
  }
  return entries
}

/** A directory entry is empty only if it inflates to no byte, whatever it declares. */
async function inflatesToNothing(bytes: Uint8Array, part: CentralEntry): Promise<boolean> {
  try {
    return (await sizeOf(bytes, part)) === 0
  } catch {
    return false
  }
}

async function sizeOf(bytes: Uint8Array, part: CentralEntry): Promise<number> {
  // a DEFLATE entry with both sizes zero is empty, as for a directory (no stream to inflate)
  if (part.method === 8 && !part.csize && !part.usize) return 0
  return verifiedSize(bytes, part)
}
