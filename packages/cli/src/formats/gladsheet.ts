// SPDX-License-Identifier: Apache-2.0
/**
 * `.gladsheet` in the CLI (docs/spec/gladsheet.md, CLI and MCP): a ZIP or a folder decoded to
 * xlsx bytes for the workbook path, and xlsx bytes encoded back in the form asked, with the
 * files the workbook held before as `previous` so surviving sheets and rows keep their ids
 * and the save writes its layout marks.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import {
  checkGladsheet,
  gladsheetToXlsx,
  GladsheetError,
  gladsheetFolderFormat,
  hasNewerMinor,
  packGladsheet,
  readGladsheetInfo,
  unpackGladsheet,
  xlsxToGladsheet,
  type GladsheetFiles,
  type GladsheetIssue,
} from '@gladoffice/gladsheet'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { writeOutput } from '../fs'
import { withOfficePassword } from './docx-password'
import {
  isPackagePath,
  packageError,
  readOnlyPackage,
  readFolderInput,
  readOwnedFolder,
  readPackage,
  writePackage,
} from '../package-folder'
import { packageForm, type PackageForm } from '../sniff'

/** A `.gladsheet` read from disk: its form and its entries. */
export interface GladsheetSource {
  form: PackageForm
  files: GladsheetFiles
}

/** The codec's typed error, worded with its file and line. */
function codecError(err: unknown, path: string): never {
  if (!(err instanceof GladsheetError)) throw err
  throw packageError(err, path, '.gladsheet', 'gladsheet check')
}

/**
 * The entries of a `.gladsheet` at `abs`, or undefined when it is not one: a folder's as far
 * as its workbook owns them (a note beside it, readable or not, is never read), a ZIP's whole.
 */
export async function readGladsheet(abs: string): Promise<GladsheetSource | undefined> {
  const form = packageForm(abs, 'gladsheet')
  if (!form) return undefined
  try {
    const files =
      form === 'folder'
        ? await readFolderInput(abs, gladsheetFolderFormat)
        : readPackage(abs, form, unpackGladsheet)
    return { form, files }
  } catch (err) {
    return codecError(err, abs)
  }
}

/**
 * The entries a `.gladsheet` at an output already holds, for its sheet and row ids
 * (`previous`): a folder's only as far as its workbook owns them, read lazily (a note beside
 * it, readable or not, is never read; a medium is there by name, unread); a ZIP's whole.
 */
export async function previousGladsheet(abs: string): Promise<GladsheetFiles | undefined> {
  if (packageForm(abs, 'gladsheet') !== 'folder') return (await readGladsheet(abs))?.files
  try {
    return await readOwnedFolder(abs, gladsheetFolderFormat, undefined, { unreadMedia: true })
  } catch (err) {
    return codecError(err, abs)
  }
}

/** The xlsx a `.gladsheet` stands for (no cached formula results unless it has `cache/`). */
export function gladsheetXlsx(source: GladsheetSource, abs: string): Uint8Array {
  try {
    return gladsheetToXlsx(source.files)
  } catch (err) {
    return codecError(err, abs)
  }
}

/** The Info a `.gladsheet` holds: roles, license, every language (docs/spec/gladsheet.md, Info). */
export function gladsheetInfo(source: GladsheetSource, abs: string): DocInfo {
  try {
    return readGladsheetInfo(source.files)
  } catch (err) {
    return codecError(err, abs)
  }
}

/** Whether an output path names a `.gladsheet`. */
export const isGladsheetPath = (path: string) => isPackagePath(path, '.gladsheet')

/** The file name a decoded copy of the `.gladsheet` at `abs` gets: its name without the extension. */
const workbookName = (abs: string) => basename(abs.replace(/[\\/]+$/, ''), '.gladsheet')

/** `fn` with a temporary folder, removed afterwards. */
export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-gladsheet-'))
  try {
    return await fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Write a workbook at `output` as `sheet apply` writes it. A `.gladsheet` stores no
 * formula results and its xlsx asks for a full calculation on open (docs/spec/editors/spreadsheet.md,
 * Formula results in the saved file). `converted` (an xlsx delivered from it) leaves out the
 * values its cache sidecar gave; `fill` gives it the engine's.
 */
export async function writeComputed(
  xlsx: Uint8Array,
  output: string,
  options: { converted?: boolean; fill?: boolean } = {},
) {
  const { writeWorkbook } = await import('./xlsx')
  return writeWorkbook(Buffer.from(xlsx), [], output, options)
}

/**
 * The workbook engine reads files: `fn` gets the input's xlsx path, the file itself or, for a
 * `.gladsheet`, a decoded copy named like it in a temporary folder removed afterwards;
 * `computed` gives the copy its formulas' results (what a reader of cached values needs).
 * An encrypted workbook is read with `password` and the files `fn` writes keep it.
 */
export async function withSheetFile<T>(
  abs: string,
  fn: (xlsx: string, gladsheet?: GladsheetSource) => Promise<T>,
  options: { computed?: boolean; password?: string } = {},
): Promise<T> {
  const gladsheet = await readGladsheet(abs)
  if (!gladsheet)
    return withOfficePassword(abs, options.password, () => fn(abs), { family: 'xlsx', keep: true })
  return withTempDir(async (dir) => {
    const copy = join(dir, `${workbookName(abs)}.xlsx`)
    const xlsx = gladsheetXlsx(gladsheet, abs)
    if (options.computed) await writeComputed(xlsx, copy)
    else writeOutput(copy, xlsx)
    return fn(copy, gladsheet)
  })
}

/** The issues a person should check (a git merge the text could not see), for a result. */
const reviewIssues = (files: GladsheetFiles): GladsheetIssue[] =>
  checkGladsheet(files).filter((i) => i.severity === 'review')

/**
 * Write `xlsx` as a `.gladsheet` at `abs` in `form`; `previous` is what the file held before,
 * so sheets and rows that survive keep their ids and the save writes its layout marks;
 * `reviewed` collapses the marks a check flagged; `info` is the Info a setDocumentInfo set,
 * kept with what Excel cannot hold. A folder gets only its changed files. The result names
 * the review issues the written files still have.
 */
export async function writeGladsheet(
  abs: string,
  xlsx: Uint8Array,
  options: { form: PackageForm; previous?: GladsheetFiles; reviewed?: boolean; info?: DocInfo },
): Promise<Record<string, unknown>> {
  // a file of a newer minor is read-only: a copy goes to another path
  // (the output's own entries, its folder's read lazily: `previous` may be another file's)
  const existing = await previousGladsheet(abs)
  if (existing && hasNewerMinor(existing)) throw readOnlyPackage(abs)
  let files: GladsheetFiles
  try {
    files = xlsxToGladsheet(xlsx, {
      previous: options.previous,
      ...(options.reviewed ? { reviewed: true } : {}),
      ...(options.info ? { info: options.info } : {}),
    })
  } catch (err) {
    return codecError(err, abs)
  }
  const written = await writePackage(abs, files, options.form, packGladsheet, gladsheetFolderFormat)
  const review = reviewIssues(files)
  return review.length ? { ...written, review } : written
}
