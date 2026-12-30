// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { closeSync, constants as fsConstants, fstatSync, openSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { fileZipDirectory, readAt, type ZipSource } from '@gladoffice/platform/file-zip'
import { readZipPayload } from '@gladoffice/platform/unzip-capped'
import {
  DEFAULT_ZIP_LIMITS,
  ZipLimitError,
  type CentralEntry,
  type CentralRecord,
  type ZipLimits,
} from '@gladoffice/zip-gate'
import { CliError, EXIT } from './result'

const MB = 1024 * 1024

/** The shared engine ceilings, with the smaller spreadsheet total. */
export const PACKAGE_LIMITS: Record<'docx' | 'pptx' | 'xlsx', ZipLimits> = {
  docx: DEFAULT_ZIP_LIMITS,
  pptx: DEFAULT_ZIP_LIMITS,
  xlsx: { maxParts: 10_000, maxPartBytes: 256 * MB, maxTotalBytes: 256 * MB },
}

export const FAMILY: Record<string, keyof typeof PACKAGE_LIMITS> = {
  docx: 'docx',
  docm: 'docx',
  dotx: 'docx',
  dotm: 'docx',
  xlsx: 'xlsx',
  xlsm: 'xlsx',
  xltx: 'xlsx',
  xltm: 'xlsx',
  pptx: 'pptx',
  pptm: 'pptx',
  potx: 'pptx',
  potm: 'pptx',
  ppsx: 'pptx',
  ppsm: 'pptx',
}

/** Real OOXML parts deflate well under 100:1; a bomb declares thousands to one. */
export const MAX_COMPRESSION_RATIO = 200
const RATIO_FLOOR_BYTES = 64 * 1024 * 1024

/** Read checked metadata from an open file or an in-memory snapshot, including for an unknown family. */
export function readZipDirectory(
  source: string | ZipSource,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
) {
  const input = typeof source === 'string' ? openSync(source, 'r') : source
  try {
    const records = fileZipDirectory(input, limits, checkNamesAndRatios)
    if (!records) return null
    const entries = []
    for (const entry of records) {
      if (entry.method === 0 && entry.csize > entry.usize) throw pastDeclaration(entry)
      if (!entry.directory) entries.push(entry)
      else readPart(input, entry)
    }
    return { count: records.length, entries }
  } catch (error) {
    if (error instanceof CliError) throw error
    if (error instanceof ZipLimitError)
      throw refuse(
        error.message,
        error.detail,
        'reduce the number or size of the parts, or re-save the package in Office',
      )
    // Keep file-system errors in the CLI's regular file-error path.
    if (!(error instanceof Error) || !error.message.startsWith('zip:')) throw error
    throw new CliError(EXIT.file, error.message, undefined, {
      reason: 'invalid_file',
      suggestion: 'repair or re-save the package in Office',
    })
  } finally {
    if (typeof input === 'number' && input !== source) closeSync(input)
  }
}

/** Same rule as the xlsx gateway: only a `..` that walks out of the root (or a NUL) is an escape; leading slashes and backslashes are producer quirks it folds away. */
function unsafeName(name: string): boolean {
  if (name.includes('\0')) return true
  let depth = 0
  for (const seg of name.split(/[/\\]/)) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (depth === 0) return true
      depth--
    } else depth++
  }
  return false
}

function refuse(message: string, detail: Record<string, unknown>, suggestion: string): CliError {
  return new CliError(EXIT.file, message, detail, { reason: 'resource_limit', suggestion })
}

/**
 * Refuse a package the engine would choke on before any part is inflated:
 * too many parts, oversized parts, absurd compression ratios or entry names
 * that escape the archive. Non-OOXML extensions and non-zip files pass. The file is opened
 * once, without waiting (a FIFO put in its place is refused, never waited on). When given
 * bytes, check that snapshot directly.
 */
export function assertPackageWithinLimits(path: string | Uint8Array, ext: string): void {
  const family = FAMILY[ext]
  if (!family) return
  const input =
    typeof path === 'string'
      ? openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0))
      : path
  try {
    const stat = typeof input === 'number' ? fstatSync(input) : undefined
    if (stat && !stat.isFile())
      throw new CliError(EXIT.file, `${path} is not a regular file`, undefined, {
        reason: 'invalid_file',
      })
    const dir = readZipDirectory(input, PACKAGE_LIMITS[family])
    if (dir) {
      for (const entry of dir.entries) if (entry.method !== 0) readPart(input, entry)
    } else if (
      (!stat || stat.size >= 4) &&
      // a ZIP local header, not a text that starts with PK (a CSV's `PKG,Qty`)
      readAt(input, 0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
    ) {
      throw new CliError(
        EXIT.file,
        `${typeof path === 'string' ? path : 'package'} is cut off: its ZIP directory is missing`,
        undefined,
        {
          reason: 'invalid_file',
          suggestion: 'get the whole file again',
        },
      )
    }
  } finally {
    if (typeof input === 'number') closeSync(input)
  }
}

function checkNamesAndRatios(entries: CentralRecord[]): void {
  const escaping = entries.find((e) => unsafeName(e.name))
  if (escaping) {
    throw refuse(
      `zip entry "${escaping.name}" escapes the package`,
      { entry: escaping.name },
      'repair the file in Office or re-save it; gladoffice does not open packages with unsafe entry paths',
    )
  }
  let total = 0
  let totalCompressed = 0
  for (const e of entries) {
    if (e.directory) continue
    if (e.usize > RATIO_FLOOR_BYTES && e.usize / Math.max(1, e.csize) > MAX_COMPRESSION_RATIO) {
      throw refuse(
        `part ${e.name} inflates ${e.csize} → ${e.usize} bytes, beyond the ${MAX_COMPRESSION_RATIO}:1 limit`,
        {
          entry: e.name,
          compressed: e.csize,
          bytes: e.usize,
          limit: MAX_COMPRESSION_RATIO,
        },
        'this looks like a decompression bomb; open the file in Office to verify it before retrying',
      )
    }
    total += e.usize
    totalCompressed += e.csize
  }
  if (total > RATIO_FLOOR_BYTES && total / Math.max(1, totalCompressed) > MAX_COMPRESSION_RATIO) {
    throw refuse(
      `package inflates ${totalCompressed} → ${total} bytes, beyond the ${MAX_COMPRESSION_RATIO}:1 limit`,
      { compressed: totalCompressed, bytes: total, limit: MAX_COMPRESSION_RATIO },
      'this looks like a decompression bomb; open the file in Office to verify it before retrying',
    )
  }
}

/** One small part's text (a relationships or content-types part), or null when it is missing, too large. */
export function readZipEntryText(
  input: ZipSource,
  entry: CentralEntry,
  checked?: Buffer,
): string | null {
  const maxBytes = 1024 * 1024
  if (entry.usize > maxBytes || entry.csize > maxBytes) return null
  return (checked ?? readPartBytes(input, entry)).toString('utf8')
}

function pastDeclaration(entry: CentralRecord): CliError {
  return refuse(
    `part ${entry.name} inflates past the ${entry.usize} bytes it declares`,
    { entry: entry.name, declared: entry.usize },
    'repair the part with the incorrect size or re-save the document in Office',
  )
}

/** Read or discard the metered output, including for stored parts. */
function readPart(
  input: ZipSource,
  entry: CentralEntry,
  output?: (bytes: Uint8Array) => void,
): void {
  const { method, dataStart, csize, usize } = entry
  // Only the expanded size is capped. Keep streaming larger compressed inputs from disk.
  if (method === 8 && csize && (typeof input !== 'number' || csize <= usize)) {
    const raw = readAt(input, dataStart, csize)
    try {
      // Node's types omit the engine returned by info, needed to detect trailing bytes.
      const { buffer, engine } = inflateRawSync(raw, {
        maxOutputLength: usize + 1,
        info: true,
      }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }
      if (buffer.length > usize) throw pastDeclaration(entry)
      if (engine.bytesWritten === csize) return output?.(buffer)
    } catch (error) {
      if (error instanceof CliError) throw error
      if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE')
        throw pastDeclaration(entry)
      // Let the shared reader report malformed streams in the same words as before.
    }
  }
  try {
    readZipPayload((at, len) => readAt(input, at, len), entry, output)
  } catch (error) {
    if (error instanceof ZipLimitError) throw pastDeclaration(entry)
    throw new CliError(
      EXIT.file,
      error instanceof Error ? error.message : String(error),
      undefined,
      {
        reason: 'invalid_file',
        suggestion: 'repair or re-save the package in Office',
      },
    )
  }
}

export function readPartBytes(input: ZipSource, entry: CentralEntry): Buffer {
  if (entry.method === 0) return readAt(input, entry.dataStart, entry.csize)
  const chunks: Uint8Array[] = []
  readPart(input, entry, (chunk) => chunks.push(chunk))
  if (chunks.length === 1 && Buffer.isBuffer(chunks[0])) return chunks[0]
  return Buffer.concat(chunks)
}
