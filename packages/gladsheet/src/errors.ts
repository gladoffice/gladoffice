// SPDX-License-Identifier: Apache-2.0
// Typed errors and issues of the .gladsheet codec (docs/spec/gladsheet.md): a code, the entry
// path and, in a text entry, the line; review issues also name the sheet and the cells. The
// shell and the CLI word them.

export type GladsheetErrorCode =
  /** not a .gladsheet: no or a wrong `mimetype`, not a ZIP */
  | 'not-gladsheet'
  /** the ZIP is malformed or over the limits */
  | 'zip'
  /** the xlsx cannot be read (not a ZIP, no workbook part) */
  | 'xlsx'
  /** a field workbook.json does not define, or a field of the wrong type */
  | 'field'
  /** a `schema` newer (or other) than this reader's */
  | 'schema'
  /** a line left by a git conflict (`<<<<<<<`, `=======`, `>>>>>>>`) */
  | 'conflict'
  /** a `.gst` (or names.txt, style, mark) line the grammar does not allow */
  | 'syntax'
  /** an entry the workbook refers to is missing (a sheet, a part, a style file, media) */
  | 'missing'
  /** a `media/` entry whose bytes do not match its name */
  | 'media'
  /** an XML entry that is not well-formed */
  | 'xml'
  /** a row id used twice in a sheet (repaired on read: a warning) */
  | 'duplicate-id'
  /** two sheets with the same order (repaired on read: a warning) */
  | 'sheet-order'
  /** review: both branches inserted, deleted or reordered rows of one sheet */
  | 'rows-moved'
  /** review: positional references written against an older row layout of a sheet */
  | 'stale-refs'

export interface GladsheetIssue {
  code: GladsheetErrorCode
  /** an error refuses the file; a warning is repaired on read; review: a person should check */
  severity: 'error' | 'warning' | 'review'
  /** the entry path, e.g. `sheets/k3f9qa.gst` or `workbook.json` */
  path: string
  /** 1-based line in a text entry */
  line?: number
  message: string
  /** the sheet's name, for review issues */
  sheet?: string
  /** A1 references (`Orders!A7:H8`, `Summary!B2`, `Orders!7:8`) or names, for the notice */
  cells?: string[]
}

export class GladsheetError extends Error {
  readonly code: GladsheetErrorCode
  readonly path: string | undefined
  readonly line: number | undefined
  /** the message without the path and line */
  readonly detail: string
  constructor(code: GladsheetErrorCode, message: string, path?: string, line?: number) {
    super(path ? `${path}${line ? `:${line}` : ''}: ${message}` : message)
    this.name = 'GladsheetError'
    this.code = code
    this.path = path
    this.line = line
    this.detail = message
  }
}
