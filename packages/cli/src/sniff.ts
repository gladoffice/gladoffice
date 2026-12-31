// SPDX-License-Identifier: Apache-2.0
// What an Office input really is, by its bytes, before an engine reads it: an empty or
// truncated file, a text file renamed .docx, a legacy or encrypted file and a workbook given
// to a Word command each get one sentence saying so (docs/spec/ai.md, Outside agents),
// instead of the parser's "end of central directory not found".
import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  statSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import { readAt, type ZipSource } from '@gladoffice/platform/file-zip'
import { GLADDOC_MIMETYPE, isGladdocZip } from '@gladoffice/gladdoc/sniff'
import { GLADSHEET_MIMETYPE, isGladsheetZip } from '@gladoffice/gladsheet/sniff'
import {
  GLADAUDIO_MIMETYPE,
  GLADIMAGE_MIMETYPE,
  isGladaudioPackage,
  isGladimagePackage,
  isGladPackage,
} from '@gladoffice/platform/zip-head'
import { isCompoundFile, isEncryptedPackage } from '@gladoffice/platform/magic'
import { FAMILY, PACKAGE_LIMITS, readPartBytes, readZipDirectory, readZipEntryText } from './limits'
import { CliError, EXIT } from './result'

export type OfficeFamily = 'docx' | 'xlsx' | 'pptx'

const NAME: Record<OfficeFamily, string> = {
  docx: 'a Word document',
  xlsx: 'an Excel workbook',
  pptx: 'a PowerPoint presentation',
}
const READER: Record<OfficeFamily, string> = {
  docx: 'gladoffice docs read',
  xlsx: 'gladoffice sheet read',
  pptx: 'gladoffice slides read',
}
const MAIN_PART: Record<string, OfficeFamily> = {
  'word/document.xml': 'docx',
  'xl/workbook.xml': 'xlsx',
  'ppt/presentation.xml': 'pptx',
}

/**
 * `read` with `path` opened once, without waiting, and its size; undefined when it is not a
 * regular file. A FIFO put in a file's place after its check is never waited on, and nothing
 * after the open names the path again.
 */
export function withOpen<T>(path: string, read: (fd: number, size: number) => T): T | undefined {
  const fd = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0))
  try {
    const stat = fstatSync(fd)
    return stat.isFile() ? read(fd, stat.size) : undefined
  } finally {
    closeSync(fd)
  }
}

/** The first `length` bytes of an open file. */
function headOf(fd: number, length: number): Buffer {
  const buf = Buffer.alloc(length)
  return buf.subarray(0, readSync(fd, buf, 0, length, 0))
}

/** The first `length` bytes of `path` (none unless it is a regular file), opened without waiting. */
export const head = (path: string, length: number): Buffer =>
  withOpen(path, (fd) => headOf(fd, length)) ?? Buffer.alloc(0)

/** The most a package folder's `mimetype` file may hold: a media type and a line end. */
const MAX_MIMETYPE_BYTES = 256

/**
 * The text of a package folder's `mimetype` file, or undefined unless it is a small regular
 * file: a link is not followed, a large file is never read to learn it is not one, and a FIFO
 * put in its place after the check is opened without waiting and not read.
 */
export function folderMimetype(dir: string): string | undefined {
  const path = join(dir, 'mimetype')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat?.isFile() || stat.size > MAX_MIMETYPE_BYTES) return undefined
  let fd: number
  try {
    fd = openSync(
      path,
      fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
    )
  } catch {
    return undefined
  }
  try {
    if (!fstatSync(fd).isFile()) return undefined
    const buf = Buffer.alloc(MAX_MIMETYPE_BYTES + 1)
    const got = readSync(fd, buf, 0, buf.length, 0)
    return got > MAX_MIMETYPE_BYTES ? undefined : buf.subarray(0, got).toString('latin1')
  } finally {
    closeSync(fd)
  }
}

const MAIN_TYPE: [RegExp, OfficeFamily][] = [
  [
    /wordprocessingml\.(document|template)\.main|ms-word\.(document|template)\.macroEnabled/i,
    'docx',
  ],
  [/spreadsheetml\.(sheet|template)\.main|ms-excel\.(sheet|template)\.macroEnabled/i, 'xlsx'],
  [
    /presentationml\.(presentation|slideshow|template)\.main|ms-powerpoint\.(presentation|slideshow|template)\.macroEnabled/i,
    'pptx',
  ],
]

/**
 * A main part under another name (valid OOXML; LibreOffice and others write them): the
 * package relationship officeDocument names it, and its content type says the family, as
 * the engines resolve it (docx-engine resolveMainDocumentPath).
 */
function mainPartByRelationship(
  entries: NonNullable<ReturnType<typeof readZipDirectory>>['entries'],
  text: (entry: (typeof entries)[number]) => string | null,
): OfficeFamily | undefined {
  const find = (name: string) => entries.find((e) => e.name === name)
  const relsEntry = find('_rels/.rels')
  const typesEntry = find('[Content_Types].xml')
  const rels = relsEntry && text(relsEntry)
  const types = typesEntry && text(typesEntry)
  if (!rels || !types) return undefined
  for (const rel of rels.match(/<Relationship\b[^>]*>/g) ?? []) {
    if (!/Type="[^"]*\/officeDocument"/.test(rel) || /TargetMode="External"/.test(rel)) continue
    const target = /Target="([^"]+)"/.exec(rel)?.[1]?.replace(/^\//, '')
    if (!target || !find(target)) continue
    const override = (types.match(/<Override\b[^>]*>/g) ?? []).find((o) =>
      o.includes(`PartName="/${target}"`),
    )
    const type = override && /ContentType="([^"]+)"/.exec(override)?.[1]
    if (!type) continue
    for (const [pattern, family] of MAIN_TYPE) if (pattern.test(type)) return family
  }
  return undefined
}

type Sniffed = { family: OfficeFamily } | { problem: string; encrypted?: boolean }

/** The family the file's own parts say, or what is wrong with it: read through one handle. */
const sniffOffice = (path: string): Sniffed =>
  withOpen(path, sniffOpen) ?? { problem: 'is not a regular file' }

/** Identify an open file or the byte snapshot clean will write. */
function sniffOpen(
  source: ZipSource,
  size: number,
  family?: OfficeFamily,
  parts?: Record<string, Buffer>,
): Sniffed {
  if (size === 0) return { problem: 'is empty (0 bytes)' }
  const start = readAt(source, 0, Math.min(512, size))
  if (isGladPackage(start))
    return {
      problem:
        'is a GladOffice design (.glad), not an Office document; read it with `gladoffice design read`',
    }
  if (isGladdocZip(start))
    return {
      problem:
        'is a GladOffice document (.gladdoc), not an Office package; read it with `gladoffice docs read` or make a .docx with `gladoffice convert <file> --to docx`',
    }
  if (isGladsheetZip(start))
    return {
      problem:
        'is a GladOffice workbook (.gladsheet), not an Office package; read it with `gladoffice sheet read` or make an .xlsx with `gladoffice convert <file> --to xlsx`',
    }
  if (start[0] === 0x50 && start[1] === 0x4b) {
    const dir = readZipDirectory(source, family && PACKAGE_LIMITS[family])
    if (!dir)
      return {
        problem:
          'is cut off: its ZIP directory is missing (an incomplete download or copy); get the whole file again',
      }
    if (parts) for (const entry of dir.entries) parts[entry.name] = readPartBytes(source, entry)
    for (const entry of dir.entries) {
      const family = MAIN_PART[entry.name]
      if (family) return { family }
    }
    // part names ignore letter case; a workbook's are put right before it is read (xlsx-package.ts)
    if (dir.entries.some((entry) => entry.name.toLowerCase() === 'xl/workbook.xml'))
      return { family: 'xlsx' }
    const named = mainPartByRelationship(dir.entries, (entry) =>
      readZipEntryText(source, entry, parts?.[entry.name]),
    )
    if (named) return { family: named }
    return {
      problem:
        'is a ZIP archive without word/document.xml, xl/workbook.xml or ppt/presentation.xml, so not an Office document',
    }
  }
  if (start.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
    const encrypted = isEncryptedPackage(readAt(source, 0, size))
    return {
      encrypted,
      problem: encrypted
        ? 'is a password-protected Office file: read and edit it with --password <pw>, or save it without a password in Office first'
        : 'is an OLE compound file: a legacy .doc, .xls or .ppt; save it as .docx, .xlsx or .pptx in Office first',
    }
  }
  if (start.subarray(0, 5).toString('latin1') === '%PDF-')
    return { problem: 'is a PDF, not a ZIP package; read it with `gladoffice pdf read`' }
  const text = !start.includes(0)
  return {
    problem: text
      ? 'is plain text, not a ZIP package as Office files are'
      : 'is not a ZIP package as Office files are',
  }
}

/** The forms of a GladOffice package kept in git (docs/spec/gladdoc.md): a ZIP file or a folder. */
export type PackageForm = 'zip' | 'folder'

/** The packages kept in git, by their extension: the stored `mimetype` and its ZIP sniff. */
const GIT_PACKAGES = {
  gladdoc: { mimetype: GLADDOC_MIMETYPE, isZip: isGladdocZip },
  gladsheet: { mimetype: GLADSHEET_MIMETYPE, isZip: isGladsheetZip },
  gladaudio: { mimetype: GLADAUDIO_MIMETYPE, isZip: isGladaudioPackage },
  gladimage: { mimetype: GLADIMAGE_MIMETYPE, isZip: isGladimagePackage },
}

/**
 * Whether `path` is a `.gladdoc`, `.gladsheet`, `.gladaudio` or `.gladimage` (`kind`),
 * whatever its name: a folder by its `mimetype` file, a file by its stored `mimetype` entry.
 */
export function packageForm(
  path: string,
  kind: keyof typeof GIT_PACKAGES,
): PackageForm | undefined {
  if (!existsSync(path)) return undefined
  const { mimetype, isZip } = GIT_PACKAGES[kind]
  const stat = statSync(path)
  if (stat.isDirectory()) return folderMimetype(path)?.trim() === mimetype ? 'folder' : undefined
  return stat.isFile() && stat.size > 0 && isZip(head(path, 512)) ? 'zip' : undefined
}

/**
 * The kind a file's bytes say when they are an Office package, a PDF or a `.glad` package,
 * else undefined (text, or anything else). `info` describes a .docx saved as .txt as the
 * docx it is.
 */
export function sniffFormat(path: string): OfficeFamily | 'pdf' | 'glad' | undefined {
  return withOpen(path, (fd, size) => {
    if (size === 0) return undefined
    const start = headOf(fd, 512)
    if (start.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf'
    if (isGladPackage(start)) return 'glad'
    const found = sniffOpen(fd, size)
    return 'family' in found ? found.family : undefined
  })
}

/** Whether `path` is an encrypted Office package: its first 8 bytes tell a ZIP apart, so only
 * a compound file is read whole. */
export const isEncryptedFile = (path: string): boolean => withOpen(path, isEncryptedAt) === true

/** isEncryptedFile for a file already open. */
export const isEncryptedAt = (fd: number, size: number): boolean =>
  isCompoundFile(headOf(fd, 8)) && isEncryptedPackage(readAt(fd, 0, size))

/**
 * Refuses an Office input that is broken or of another kind than `expected` (the command's)
 * or than its own extension says. A file whose extension is not an Office one and that is not
 * a ZIP package is left to the command (sheet read takes a CSV).
 */
export function assertOfficeInput(
  path: string,
  ext: string,
  expected?: OfficeFamily,
  opened?: { source: ZipSource; size: number; parts?: Record<string, Buffer> },
): void {
  const named = FAMILY[ext]
  const want = expected ?? named
  if (!want) return
  // a .gladdoc under any name is a Word document to the docs commands (formats/gladdoc.ts),
  // a .gladsheet a workbook to the sheet commands (formats/gladsheet.ts)
  if (!opened && want === 'docx' && packageForm(path, 'gladdoc')) return
  if (!opened && want === 'xlsx' && packageForm(path, 'gladsheet')) return
  const found = opened
    ? sniffOpen(opened.source, opened.size, want, opened.parts)
    : sniffOffice(path)
  const name = basename(path)
  if ('problem' in found) {
    // an encrypted file's kind and password are formats/docx-password.ts's to check
    if (!opened && found.encrypted) return
    if (!named) return
    throw new CliError(EXIT.conversion, `${name} ${found.problem}`, undefined, {
      reason: 'invalid_file',
      suggestion: 'check the file: it cannot be opened as it is',
    })
  }
  if (found.family === want && (!named || named === found.family)) return
  const renamed = named && named !== found.family ? ` named .${ext}` : ''
  throw new CliError(
    EXIT.usage,
    `${name} is ${NAME[found.family]}${renamed}, not ${NAME[want]}`,
    { found: found.family, expected: want },
    {
      reason: 'invalid_file',
      suggestion:
        found.family === want
          ? `rename it to .${found.family}`
          : `use the ${found.family === 'docx' ? 'docs' : found.family === 'xlsx' ? 'sheet' : 'slides'} tools for it (\`${READER[found.family]}\`)`,
    },
  )
}
