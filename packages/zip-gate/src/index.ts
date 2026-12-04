// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Metered-inflation zip bomb gate, shared by the docx engine, the pptx engine
 * and the attachment parsers (file-parse).
 *
 * A part may declare any uncompressed size it likes, so a gate that reads the
 * central directory's declared sizes is advisory at best: 600 MB of payload
 * declaring 300 bytes passes it, and the first genuine inflate then pays for
 * the whole payload in one allocation (measured in #759: 794 MB and 3.12 GB of
 * RSS from sub-megabyte inputs; #1102-era re-measurement agreed).
 *
 * `assertZipInflatesWithinLimits` inflates each part through a stream that is
 * cancelled one byte past what the part claims: an honest part completes at its
 * own size and a liar is caught at `declared + 1` bytes, so the cost of the
 * attack tracks the claim rather than the payload the claim hides. Stored parts
 * (every image in a real docx/pptx) are verified by length without inflating at
 * all. Every declaration is reserved before inflation, including any unused bytes.
 *
 * Deliberately free of Node builtins and of jszip: every caller reaches either
 * a renderer bundle (where `node:*` imports fail Vite's externalized stubs) or
 * an engine that owns its own zip reader. Run `tsc --noEmit` in this package
 * with only the DOM lib to keep that honest.
 */

import { decompressionStream, streamBytes } from './byte-stream'
import {
  assertZipEntryCount,
  readCentralDirectory,
  ZipLimitError,
  type CentralEntry,
} from './central-directory'

export { ZipPayloadReader } from './payload'
export { decompressionStream, streamBytes } from './byte-stream'
export {
  locateFileCentralDirectory,
  readCentralDirectory,
  readCentralRecords,
  ZIP_TAIL_BYTES,
  zipEntryDataStart,
  ZipLimitError,
  type CentralEntry,
  type CentralRecord,
} from './central-directory'

/** What the gates enforce; `DEFAULT_ZIP_LIMITS` is the default policy. */
export interface ZipLimits {
  maxParts: number
  maxPartBytes: number
  maxTotalBytes: number
}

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

/**
 * The gate that actually holds against a forged central directory.
 *
 * Inflating one byte past what a part *claims* closes the advisory gap: an
 * honest part completes at its declared length and a liar is caught at
 * `declared + 1` bytes. An oversized *declaration* is still rejected before
 * anything is inflated, which is what keeps honest bombs at ~0 ms.
 */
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
    if (!part.directory) await verifiedSize(bytes, part)
    else if (part.csize > 0 && !(await inflatesToNothing(bytes, part)))
      throw new Error(`zip rejected: directory entry ${part.name} carries data`)
  }
  return entries
}

/** A directory entry is empty only if it inflates to no byte, whatever it declares. */
async function inflatesToNothing(bytes: Uint8Array, part: CentralEntry): Promise<boolean> {
  try {
    return (await verifiedSize(bytes, part)) === 0
  } catch {
    return false
  }
}

/** The part's real length, refusing to inflate past what it declared. */
async function verifiedSize(bytes: Uint8Array, part: CentralEntry): Promise<number> {
  const raw = bytes.subarray(part.dataStart, part.dataStart + part.csize)
  if (part.method === 0) {
    if (raw.length > part.usize) throw underDeclared(part)
    return raw.length
  }
  if (part.method !== 8) {
    throw new Error(`zip: unsupported compression method ${part.method} for ${part.name}`)
  }
  // a DEFLATE entry with both sizes zero is empty, as for a directory (no stream to inflate)
  if (!part.csize && !part.usize) return 0
  return inflateRawBounded(raw, part)
}

/**
 * Inflates through a stream and stops reading at the claim, so neither the
 * payload nor a single large allocation is ever materialised. Same shape as
 * the gzip cap in the docx engine's metafile module, which is there for the
 * same renderer reason.
 */
async function inflateRawBounded(raw: Uint8Array, part: CentralEntry): Promise<number> {
  let seen = 0
  try {
    const reader = streamBytes(raw).pipeThrough(decompressionStream('deflate-raw')).getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      seen += value.byteLength
      if (seen > part.usize) {
        await reader.cancel()
        throw underDeclared(part)
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('zip rejected:')) throw err
    // DecompressionStream rejects with an empty-message TypeError on bad data.
    const message = err instanceof Error ? err.message || err.name : String(err)
    throw new Error(`zip rejected: part ${part.name} cannot be inflated: ${message}`, {
      cause: err,
    })
  }
  return seen
}

/** Claims less than the bytes deliver: that gap is exactly where bombs live. */
function underDeclared(part: CentralEntry, cause?: unknown): Error {
  const error = new Error(
    `zip rejected: part ${part.name} declares ${part.usize} uncompressed bytes ` +
      'but inflates past that',
  )
  return cause === undefined ? error : Object.assign(error, { cause })
}
