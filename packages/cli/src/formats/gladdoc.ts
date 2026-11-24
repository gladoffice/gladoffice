// SPDX-License-Identifier: Apache-2.0
/**
 * `.gladdoc` in the CLI (docs/spec/gladdoc.md, CLI and MCP): a ZIP or a folder decoded to
 * docx bytes for the docx path, and docx bytes encoded back in the form asked, with the
 * files the document held before as `previous` so surviving blocks keep their ids.
 */
import { existsSync, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import {
  docxToGladdoc,
  gladdocToDocx,
  packGladdoc,
  unpackGladdoc,
  type GladdocFiles,
} from '@gladoffice/gladdoc'
import { readInput, writeChecked } from '../fs'
import { readPackageFolder, writePackageFolder } from '../package-folder'
import { CliError, EXIT } from '../result'
import { gladdocForm, type GladdocForm } from '../sniff'

export type { GladdocForm }

/** A `.gladdoc` read from disk: its form and its entries. */
export interface GladdocSource {
  form: GladdocForm
  files: GladdocFiles
}

/** The codec's typed error, worded with its file and line. */
function codecError(err: unknown, path: string): never {
  if (err instanceof CliError) throw err
  const e = err as { code?: string; path?: string; line?: number; message?: string }
  const where = e.path ? ` (${e.path}${e.line ? `:${e.line}` : ''})` : ''
  throw new CliError(
    EXIT.conversion,
    `${basename(path)} is not a valid .gladdoc${where}: ${e.message ?? String(err)}`,
    { gladdoc_error: e.code, file: e.path, line: e.line },
    {
      reason: 'invalid_file',
      suggestion: `list every problem with \`gladoffice gladdoc check ${basename(path)}\``,
    },
  )
}

/** The entries of a `.gladdoc` at `abs`, or undefined when it is not one. */
export function readGladdoc(abs: string): GladdocSource | undefined {
  const form = gladdocForm(abs)
  if (!form) return undefined
  try {
    return { form, files: form === 'folder' ? readPackageFolder(abs) : unpackGladdoc(readInput(abs)) }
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
export function docsInput(abs: string): { docx: Uint8Array; gladdoc?: GladdocSource } {
  const gladdoc = readGladdoc(abs)
  return gladdoc ? { docx: gladdocDocx(gladdoc, abs), gladdoc } : { docx: readInput(abs) }
}

/** Whether an output path names a `.gladdoc`. */
export const isGladdocPath = (path: string) =>
  extname(path.replace(/[\\/]+$/, '')).toLowerCase() === '.gladdoc'

/**
 * The form a `.gladdoc` output takes: a folder when asked (`--folder`), when the path as
 * given (`spec`) ends in a separator or the resolved path `abs` already is a folder; else
 * the ZIP form.
 */
export function outputForm(spec: string, abs: string, folder = false): GladdocForm {
  if (folder || /[\\/]$/.test(spec)) return 'folder'
  return existsSync(abs) && statSync(abs).isDirectory() ? 'folder' : 'zip'
}

/**
 * Write `docx` as a `.gladdoc` at `abs` in `form`; `previous` is what the file held before,
 * so blocks that survive keep their ids. A folder gets only its changed files.
 */
export async function writeGladdoc(
  abs: string,
  docx: Uint8Array,
  options: { form: GladdocForm; previous?: GladdocFiles },
): Promise<Record<string, unknown>> {
  const name = basename(abs.replace(/[\\/]+$/, ''), '.gladdoc')
  let files: GladdocFiles
  try {
    files = docxToGladdoc(docx, { previous: options.previous, name })
  } catch (err) {
    return codecError(err, abs)
  }
  if (options.form === 'zip') {
    await writeChecked(abs, packGladdoc(files))
    return { form: 'zip', entries: files.size }
  }
  const { written, removed } = await writePackageFolder(abs, files)
  return { form: 'folder', entries: files.size, written, removed }
}
