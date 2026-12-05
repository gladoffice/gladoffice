// SPDX-License-Identifier: Apache-2.0
// Docs' side of the .gladdoc codec (docs/spec/gladdoc.md): a lazy module, loaded only when a
// .gladdoc is opened or saved, so no first-open chunk carries the codec.
import {
  docxToGladdoc,
  GladdocError,
  gladdocToDocx,
  hasNewerMinor,
  packGladdoc,
  readGladdocInfo,
  unpackGladdoc,
} from '@gladoffice/gladdoc'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { DocsFormatError } from './docs-formats'
import { setGitFileInfo } from './git-file-info'

/** A codec error in the words the entry shows (`appDocsGladdocInvalid`). */
function worded(error: unknown): unknown {
  if (!(error instanceof GladdocError)) return error
  return Object.assign(
    new DocsFormatError(error.message, 'appDocsGladdocInvalid', { details: error.message }),
    { cause: error },
  )
}

/**
 * The Word package a `.gladdoc` (its ZIP form) holds. `newer`: a newer GladOffice made it
 * (same schema, higher minor), so it opens read-only until Save As (docs/spec/shell.md). Its
 * Info, with what Word cannot hold (roles, license, every language; gladdoc.md, Info), is
 * stored for Document properties (`openedGitFileInfo`).
 */
export function gladdocToDocxBytes(bytes: Uint8Array): { docx: Uint8Array; newer: boolean } {
  try {
    const files = unpackGladdoc(bytes)
    const docx = gladdocToDocx(files)
    setGitFileInfo(readGladdocInfo(files))
    return { docx, newer: hasNewerMinor(files) }
  } catch (error) {
    throw worded(error)
  }
}

/**
 * The current Word package as a `.gladdoc`. `previous` is the `.gladdoc` the file held
 * (opened or last saved): blocks that survive keep their ids. `info` is the Info chosen in the
 * session, kept with what Word cannot hold (and then what Document properties shows); without
 * it the previous file's is kept.
 */
export function docxToGladdocBytes(
  docx: Uint8Array,
  previous?: Uint8Array,
  info?: DocInfo | null,
): Uint8Array {
  try {
    const bytes = packGladdoc(
      docxToGladdoc(docx, {
        ...(previous ? { previous: unpackGladdoc(previous) } : {}),
        ...(info ? { info } : {}),
      }),
    )
    if (info) setGitFileInfo(info)
    return bytes
  } catch (error) {
    throw worded(error)
  }
}
