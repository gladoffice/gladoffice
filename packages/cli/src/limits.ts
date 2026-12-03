// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { closeSync, constants as fsConstants, fstatSync, openSync, readSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { CliError, EXIT } from './result'

interface ZipDirectoryEntry {
  name: string
  compressed: number
  uncompressed: number
  /** the compression method (8: deflate) and where the local header is */
  method: number
  local: number
}

interface PackageLimits {
  maxParts: number
  maxPartBytes: number
  maxTotalBytes: number
}

const MB = 1024 * 1024

/**
 * Per-format ceilings are the engines' own, so the CLI never refuses what the engine would
 * open. They are copied rather than imported, so the entry chunk checks a package without
 * loading an engine; tests/limits.test.ts keeps them equal to the engines' constants.
 */
export const PACKAGE_LIMITS: Record<'docx' | 'pptx' | 'xlsx', PackageLimits> = {
  docx: { maxParts: 10000, maxPartBytes: 256 * MB, maxTotalBytes: 512 * MB },
  pptx: { maxParts: 10000, maxPartBytes: 256 * MB, maxTotalBytes: 512 * MB },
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

const EOCD_SIG = 0x06054b50
const EOCD64_LOCATOR_SIG = 0x07064b50
const EOCD64_SIG = 0x06064b50
const CENTRAL_SIG = 0x02014b50
const ZIP64_EXTRA_ID = 0x0001
const MAX_TAIL = 22 + 0xffff + 20

function readAt(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const n = readSync(fd, buf, done, length - done, offset + done)
    if (n === 0) break
    done += n
  }
  return done === length ? buf : buf.subarray(0, done)
}

function u64(buf: Buffer, at: number): number {
  return Number(buf.readBigUInt64LE(at))
}

interface ZipDirectory {
  /** entries the end record declares; `entries` is left empty when it is over `maxEntries` */
  count: number
  entries: ZipDirectoryEntry[]
}

/** A legitimate 10 000-part directory is a couple of MB; anything near this is hostile. */
const MAX_DIRECTORY_BYTES = 64 * 1024 * 1024

/**
 * Entries declared in the central directory, read straight from the file
 * without inflating anything. Null when the file does not end in a zip
 * end-of-central-directory record (the engine reports that in its own words).
 * The directory itself is not read when it declares more than `maxEntries`
 * parts or is larger than a sane directory can be, so a hostile count cannot
 * make the guard allocate.
 */
export function readZipDirectory(
  source: string | number,
  maxEntries = Infinity,
): ZipDirectory | null {
  // an open descriptor is read as it is and left open: its owner closes it
  const fd = typeof source === 'number' ? source : openSync(source, 'r')
  try {
    const size = fstatSync(fd).size
    const tailStart = Math.max(0, size - MAX_TAIL)
    const tail = readAt(fd, tailStart, size - tailStart)
    let eocd = -1
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD_SIG) {
        eocd = i
        break
      }
    }
    if (eocd < 0) return null
    let count = tail.readUInt16LE(eocd + 10)
    let cdSize = tail.readUInt32LE(eocd + 12)
    let cdOffset = tail.readUInt32LE(eocd + 16)
    // JSZip's rule: the zip64 record is consulted only when the end record overflowed
    // (an 0xFFFF / 0xFFFFFFFF sentinel); a locator in front of a plain end record is
    // ignored, so the guard reads the same directory the engine will.
    const overflowed =
      tail.readUInt16LE(eocd + 4) === 0xffff ||
      tail.readUInt16LE(eocd + 6) === 0xffff ||
      tail.readUInt16LE(eocd + 8) === 0xffff ||
      count === 0xffff ||
      cdSize === 0xffffffff ||
      cdOffset === 0xffffffff
    const loc = eocd - 20
    if (overflowed && loc >= 0 && tail.readUInt32LE(loc) === EOCD64_LOCATOR_SIG) {
      const rec = readAt(fd, u64(tail, loc + 8), 56)
      if (rec.length === 56 && rec.readUInt32LE(0) === EOCD64_SIG) {
        count = u64(rec, 32)
        cdSize = u64(rec, 40)
        cdOffset = u64(rec, 48)
      }
    }
    if (count > maxEntries || cdSize > MAX_DIRECTORY_BYTES) return { count, entries: [] }
    if (cdOffset + cdSize > size) return null
    const cd = readAt(fd, cdOffset, cdSize)
    const entries: ZipDirectoryEntry[] = []
    let p = 0
    for (let i = 0; i < count && p + 46 <= cd.length; i++) {
      if (cd.readUInt32LE(p) !== CENTRAL_SIG) break
      let compressed = cd.readUInt32LE(p + 20)
      let uncompressed = cd.readUInt32LE(p + 24)
      const method = cd.readUInt16LE(p + 10)
      let local = cd.readUInt32LE(p + 42)
      const nameLen = cd.readUInt16LE(p + 28)
      const extraLen = cd.readUInt16LE(p + 30)
      const commentLen = cd.readUInt16LE(p + 32)
      const name = cd.subarray(p + 46, p + 46 + nameLen).toString('utf8')
      let q = p + 46 + nameLen
      const extraEnd = Math.min(q + extraLen, cd.length)
      while (q + 4 <= extraEnd) {
        const id = cd.readUInt16LE(q)
        const len = cd.readUInt16LE(q + 2)
        if (id === ZIP64_EXTRA_ID) {
          let r = q + 4
          if (uncompressed === 0xffffffff && r + 8 <= extraEnd) {
            uncompressed = u64(cd, r)
            r += 8
          }
          if (compressed === 0xffffffff && r + 8 <= extraEnd) {
            compressed = u64(cd, r)
            r += 8
          }
          if (local === 0xffffffff && r + 8 <= extraEnd) local = u64(cd, r)
        }
        q += 4 + len
      }
      if (!name.endsWith('/')) entries.push({ name, compressed, uncompressed, method, local })
      p += 46 + nameLen + extraLen + commentLen
    }
    return { count, entries }
  } finally {
    if (fd !== source) closeSync(fd)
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
 * once, without waiting (a FIFO put in its place is refused, never waited on), and read only
 * through that handle.
 */
export function assertPackageWithinLimits(path: string, ext: string): void {
  const family = FAMILY[ext]
  if (!family) return
  const fd = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0))
  try {
    if (!fstatSync(fd).isFile())
      throw new CliError(EXIT.file, `${path} is not a regular file`, undefined, {
        reason: 'invalid_file',
      })
    assertOpenWithinLimits(fd, path, PACKAGE_LIMITS[family])
  } finally {
    closeSync(fd)
  }
}

/** `assertPackageWithinLimits` on the open file `fd`. */
function assertOpenWithinLimits(
  fd: number,
  path: string,
  limits: (typeof PACKAGE_LIMITS)[keyof typeof PACKAGE_LIMITS],
): void {
  const dir = readZipDirectory(fd, limits.maxParts)
  if (!dir) return
  if (dir.count > limits.maxParts || !dir.entries.length) {
    throw refuse(
      `${path}: ${dir.count} zip entries exceeds the ${limits.maxParts} limit`,
      { entries: dir.count, limit: limits.maxParts },
      'reduce the number of parts (embedded media, sheets, slides) in the package',
    )
  }
  const { entries } = dir
  const escaping = entries.find((e) => unsafeName(e.name))
  if (escaping) {
    throw refuse(
      `${path}: zip entry "${escaping.name}" escapes the package`,
      { entry: escaping.name },
      'repair the file in Office or re-save it; gladoffice does not open packages with unsafe entry paths',
    )
  }
  let total = 0
  let totalCompressed = 0
  for (const e of entries) {
    if (e.uncompressed > limits.maxPartBytes) {
      throw refuse(
        `${path}: part ${e.name} declares ${e.uncompressed} uncompressed bytes (limit ${limits.maxPartBytes})`,
        { entry: e.name, bytes: e.uncompressed, limit: limits.maxPartBytes },
        'remove or shrink the oversized part; gladoffice refuses packages over detail.limit bytes',
      )
    }
    if (
      e.uncompressed > RATIO_FLOOR_BYTES &&
      e.uncompressed / Math.max(1, e.compressed) > MAX_COMPRESSION_RATIO
    ) {
      throw refuse(
        `${path}: part ${e.name} inflates ${e.compressed} → ${e.uncompressed} bytes, beyond the ${MAX_COMPRESSION_RATIO}:1 limit`,
        {
          entry: e.name,
          compressed: e.compressed,
          bytes: e.uncompressed,
          limit: MAX_COMPRESSION_RATIO,
        },
        'this looks like a decompression bomb; open the file in Office to verify it before retrying',
      )
    }
    total += e.uncompressed
    totalCompressed += e.compressed
  }
  if (total > limits.maxTotalBytes) {
    throw refuse(
      `${path}: total uncompressed size ${total} exceeds the ${limits.maxTotalBytes} limit`,
      { bytes: total, limit: limits.maxTotalBytes },
      'split the document or remove embedded media; gladoffice refuses packages over detail.limit bytes',
    )
  }
  if (total > RATIO_FLOOR_BYTES && total / Math.max(1, totalCompressed) > MAX_COMPRESSION_RATIO) {
    throw refuse(
      `${path}: package inflates ${totalCompressed} → ${total} bytes, beyond the ${MAX_COMPRESSION_RATIO}:1 limit`,
      { compressed: totalCompressed, bytes: total, limit: MAX_COMPRESSION_RATIO },
      'this looks like a decompression bomb; open the file in Office to verify it before retrying',
    )
  }
  assertPartsInflateAsDeclared(fd, path, entries)
}

/** One small part's text (a relationships or content-types part), or null when it is missing, too large or broken. */
export function readZipEntryText(
  source: string | number,
  entry: ZipDirectoryEntry,
  maxBytes = 1024 * 1024,
): string | null {
  if (entry.uncompressed > maxBytes || entry.compressed > maxBytes) return null
  // an open descriptor is read as it is and left open: its owner closes it
  const fd = typeof source === 'number' ? source : openSync(source, 'r')
  try {
    const head = readAt(fd, entry.local, 30)
    if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) return null
    const start = entry.local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
    const raw = readAt(fd, start, entry.compressed)
    if (entry.method === 0) return raw.toString('utf8')
    if (entry.method !== 8) return null
    return inflateRawSync(raw, { maxOutputLength: maxBytes }).toString('utf8')
  } catch {
    return null
  } finally {
    if (fd !== source) closeSync(fd)
  }
}

/**
 * The declared sizes are only what the archive says: inflate every deflated part, stopping
 * one byte past its declared size, so a lying header (64 MB stated as 1 KB) is refused as
 * zip-gate refuses it in the app (security review 2026-11-13). Stored parts take their
 * size from the file itself.
 */
function assertPartsInflateAsDeclared(
  fd: number,
  path: string,
  entries: ZipDirectoryEntry[],
): void {
  for (const e of entries) {
    if (e.method !== 8) continue
    const head = readAt(fd, e.local, 30)
    if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) continue
    const start = e.local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
    let size: number
    try {
      size = inflateRawSync(readAt(fd, start, e.compressed), {
        maxOutputLength: e.uncompressed + 1,
      }).length
    } catch (error) {
      // a broken stream is the engine's to report; only a stream past its size is ours
      if ((error as NodeJS.ErrnoException).code !== 'ERR_BUFFER_TOO_LARGE') continue
      size = e.uncompressed + 1
    }
    if (size > e.uncompressed)
      throw refuse(
        `${path}: part ${e.name} inflates past the ${e.uncompressed} bytes it declares`,
        { entry: e.name, declared: e.uncompressed },
        'this looks like a decompression bomb with a forged size; open the file in Office to verify it before retrying',
      )
  }
}
