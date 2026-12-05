// SPDX-License-Identifier: Apache-2.0
// @gladoffice/gladdoc: the .gladdoc codec (docs/spec/gladdoc.md, docs/format/gladdoc.md). A
// lossless, git-friendly projection of a Word package: docx bytes in, entries out, and back.

/** A .gladdoc's entries (the ZIP's entries, or the files of the folder form) by path. */
export type GladdocFiles = Map<string, Uint8Array>

export { docxToGladdoc, type EncodeOptions } from './encode'
export { gladdocToDocx } from './decode'
export { readGladdocInfo } from './info'
export { packGladdoc, unpackGladdoc } from './container'
export { isGladdocZip, GLADDOC_MIMETYPE } from './sniff'
export { checkGladdoc, gladdocFolderFormat, gladdocListedEntries, hasNewerMinor } from './check'
export { GladdocError, type GladdocErrorCode, type GladdocIssue } from './errors'
export { GLADDOC_MINOR, GLADDOC_SCHEMA } from './fields'
