// SPDX-License-Identifier: Apache-2.0
/**
 * `.gladdoc` in the CLI (docs/spec/gladdoc.md, CLI and MCP): a ZIP or a folder decoded to
 * docx bytes for the docx path, and docx bytes encoded back in the form asked, with the
 * files the document held before as `previous` so surviving blocks keep their ids.
 */
import {
  docxToGladdoc,
  gladdocToDocx,
  GladdocError,
  gladdocFolderFormat,
  hasNewerMinor,
  packGladdoc,
  unpackGladdoc,
  type GladdocFiles,
} from '@gladoffice/gladdoc'
import { readInput } from '../fs'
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

/** A `.gladdoc` read from disk: its form and its entries. */
interface GladdocSource {
  form: PackageForm
  files: GladdocFiles
}

/** The codec's typed error, worded with its file and line. */
function codecError(err: unknown, path: string): never {
  if (!(err instanceof GladdocError)) throw err
  throw packageError(err, path, '.gladdoc', 'docs check')
}

/**
 * The entries of a `.gladdoc` at `abs`, or undefined when it is not one: a folder's as far as
 * its document owns them (a note beside it, readable or not, is never read), a ZIP's whole.
 */
export async function readGladdoc(abs: string): Promise<GladdocSource | undefined> {
  const form = packageForm(abs, 'gladdoc')
  if (!form) return undefined
  try {
    const files =
      form === 'folder'
        ? await readFolderInput(abs, gladdocFolderFormat)
        : readPackage(abs, form, unpackGladdoc)
    return { form, files }
  } catch (err) {
    return codecError(err, abs)
  }
}

/**
 * The entries a `.gladdoc` at an output already holds, for its block ids (`previous`): a
 * folder's only as far as its document owns them, read lazily (a note beside it, readable or
 * not, is never read; a medium is there by name, unread); a ZIP's whole.
 */
export async function previousGladdoc(abs: string): Promise<GladdocFiles | undefined> {
  if (packageForm(abs, 'gladdoc') !== 'folder') return (await readGladdoc(abs))?.files
  try {
    return await readOwnedFolder(abs, gladdocFolderFormat, undefined, { unreadMedia: true })
  } catch (err) {
    return codecError(err, abs)
  }
}

/** The docx a `.gladdoc` stands for. */
export function gladdocDocx(source: GladdocSource, abs: string): Uint8Array {
  try {
    return gladdocToDocx(source.files)
  } catch (err) {
    return codecError(err, abs)
  }
}

/** The docx bytes of a docs input: decoded when it is a `.gladdoc`, else the file itself. */
export async function docsInput(
  abs: string,
): Promise<{ docx: Uint8Array; gladdoc?: GladdocSource }> {
  const gladdoc = await readGladdoc(abs)
  return gladdoc ? { docx: gladdocDocx(gladdoc, abs), gladdoc } : { docx: readInput(abs) }
}

/** Whether an output path names a `.gladdoc`. */
export const isGladdocPath = (path: string) => isPackagePath(path, '.gladdoc')

/**
 * Write `docx` as a `.gladdoc` at `abs` in `form`; `previous` is what the file held before,
 * so blocks that survive keep their ids. A folder gets only its changed files.
 */
export async function writeGladdoc(
  abs: string,
  docx: Uint8Array,
  options: { form: PackageForm; previous?: GladdocFiles },
): Promise<Record<string, unknown>> {
  // a file of a newer minor is read-only: a copy goes to another path
  // (the output's own entries, its folder's read lazily: `previous` may be another file's)
  const existing = await previousGladdoc(abs)
  if (existing && hasNewerMinor(existing)) throw readOnlyPackage(abs)
  let files: GladdocFiles
  try {
    files = docxToGladdoc(docx, { previous: options.previous })
  } catch (err) {
    return codecError(err, abs)
  }
  return writePackage(abs, files, options.form, packGladdoc, gladdocFolderFormat)
}
