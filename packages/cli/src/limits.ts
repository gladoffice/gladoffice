// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { closeSync, constants as fsConstants, fstatSync, openSync, readSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { inflateExactly } from '@gladoffice/platform/unzip-capped'
import {
  assertDeclaredSizesWithinLimits,
  DEFAULT_ZIP_LIMITS,
  locateFileCentralDirectory,
  readCentralRecords,
  ZIP_TAIL_BYTES,
  zipEntryDataStart,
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

type ZipSource = number | Uint8Array

function readAt(input: ZipSource, offset: number, length: number): Buffer {
  if (typeof input !== 'number')
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength).subarray(
      offset,
      offset + length,
    )
  const buf = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const n = readSync(input, buf, done, length - done, offset + done)
    if (n === 0) break
    done += n
  }
  return done === length ? buf : buf.subarray(0, done)
}

/** Read checked metadata from an open file or an in-memory snapshot, including for an unknown family. */
export function readZipDirectory(
  source: string | ZipSource,
  limits: ZipLimits = DEFAULT_ZIP_LIMITS,
) {
  const input = typeof source === 'string' ? openSync(source, 'r') : source
  try {
    const size = typeof input === 'number' ? fstatSync(input).size : input.byteLength
    const tailSize = Math.min(size, ZIP_TAIL_BYTES)
    const location = locateFileCentralDirectory(
      readAt(input, size - tailSize, tailSize),
      size,
      limits.maxParts,
    )
    if (!location) return null
    const records = readCentralRecords(readAt(input, location.offset, location.size), location)
    for (const record of records) record.name = Buffer.from(record.rawName).toString('utf8')
    assertDeclaredSizesWithinLimits(records, limits)
    checkNamesAndRatios(records)
    const entries: CentralEntry[] = []
    for (const record of records) {
      const head = readAt(input, record.localOffset, 30 + record.rawName.length)
      const dataStart = zipEntryDataStart(record, head, size)
      if (record.method === 0 && record.csize > record.usize) throw pastDeclaration(record)
      const entry = { ...record, dataStart }
      if (!entry.directory) entries.push(entry)
      else if (entry.csize) {
        if (entry.method !== 8)
          throw new Error(`zip: unsupported compression method ${entry.method} for ${entry.name}`)
        try {
          inflateExactly(
            (at, length) => readAt(input, dataStart + at, length),
            entry.csize,
            0,
            entry.name,
          )
        } catch (error) {
          if (error instanceof ZipLimitError) throw pastDeclaration(entry)
          throw new Error(`zip: cannot inflate directory ${entry.name}`, { cause: error })
        }
      }
    }
    return { count: location.count, entries }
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
    if (typeof input === 'number' && !fstatSync(input).isFile())
      throw new CliError(EXIT.file, `${path} is not a regular file`, undefined, {
        reason: 'invalid_file',
      })
    const dir = readZipDirectory(input, PACKAGE_LIMITS[family])
    if (dir) {
      for (const entry of dir.entries) {
        if (entry.method !== 0) readPart(input, entry)
      }
    } else if (readAt(input, 0, 2).toString('latin1') === 'PK') {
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
  maxBytes = 1024 * 1024,
): string | null {
  if (entry.usize > maxBytes || entry.csize > maxBytes) return null
  return readPart(input, entry).toString('utf8')
}

function pastDeclaration(entry: CentralRecord): CliError {
  return refuse(
    `part ${entry.name} inflates past the ${entry.usize} bytes it declares`,
    { entry: entry.name, declared: entry.usize },
    'repair the part with the incorrect size or re-save the document in Office',
  )
}

/** Only checked ranges reach this read. zlib stops producing output at the reservation. */
function readPart(input: ZipSource, entry: CentralEntry): Buffer {
  if (entry.method === 0) return readAt(input, entry.dataStart, entry.csize)
  if (entry.method === 8) {
    const raw = readAt(input, entry.dataStart, entry.csize)
    try {
      const data = inflateRawSync(raw, { maxOutputLength: Math.max(1, entry.usize) })
      if (data.length <= entry.usize) return data
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ERR_BUFFER_TOO_LARGE')
        throw new CliError(EXIT.file, `zip: cannot inflate ${entry.name}`, undefined, {
          reason: 'invalid_file',
          suggestion: 'repair or re-save the package in Office',
        })
    }
    throw pastDeclaration(entry)
  }
  throw new CliError(
    EXIT.file,
    `zip: unsupported compression method ${entry.method} for ${entry.name}`,
    undefined,
    {
      reason: 'invalid_file',
      suggestion: 're-save the package using stored or deflated parts',
    },
  )
}
