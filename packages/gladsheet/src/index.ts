// SPDX-License-Identifier: Apache-2.0
// @gladoffice/gladsheet: the .gladsheet codec (docs/spec/gladsheet.md, docs/format/gladsheet.md).
// A lossless, git-friendly projection of an Excel package: xlsx bytes in, entries out, and back;
// layout marks and the check make what a text merge cannot see visible.

/** A .gladsheet's entries (the ZIP's entries, or the files of the folder form) by path. */
export type GladsheetFiles = Map<string, Uint8Array>

export { xlsxToGladsheet, type EncodeOptions } from './encode'
export { gladsheetToXlsx } from './decode'
export { readGladsheetInfo } from './info'
export { packGladsheet, unpackGladsheet } from './container'
export { isGladsheetZip, GLADSHEET_MIMETYPE } from './sniff'
export {
  checkGladsheet,
  gladsheetFolderFormat,
  gladsheetListedEntries,
  hasNewerMinor,
} from './check'
export { GladsheetError, type GladsheetErrorCode, type GladsheetIssue } from './errors'
export { GLADSHEET_MINOR, GLADSHEET_SCHEMA } from './fields'
