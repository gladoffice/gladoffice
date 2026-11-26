// SPDX-License-Identifier: Apache-2.0
// Docs' side of the .gladdoc codec (docs/spec/gladdoc.md): a lazy module, loaded only when a
// .gladdoc is opened or saved, so no first-open chunk carries the codec.
import {
  docxToGladdoc,
  GladdocError,
  gladdocToDocx,
  hasNewerMinor,
  packGladdoc,
  unpackGladdoc,
} from '@gladoffice/gladdoc'
import { DocsFormatError } from './docs-formats'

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
 * (same schema, higher minor), so it opens read-only until Save As (docs/spec/shell.md).
 */
export function gladdocToDocxBytes(bytes: Uint8Array): { docx: Uint8Array; newer: boolean } {
  try {
    const files = unpackGladdoc(bytes)
    return { docx: gladdocToDocx(files), newer: hasNewerMinor(files) }
  } catch (error) {
    throw worded(error)
  }
}

/**
 * The current Word package as a `.gladdoc`. `previous` is the `.gladdoc` the file held
 * (opened or last saved): blocks that survive keep their ids.
 */
export function docxToGladdocBytes(docx: Uint8Array, previous?: Uint8Array): Uint8Array {
  try {
    return packGladdoc(docxToGladdoc(docx, previous ? { previous: unpackGladdoc(previous) } : {}))
  } catch (error) {
    throw worded(error)
  }
}
