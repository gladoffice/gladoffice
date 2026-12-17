// SPDX-License-Identifier: Apache-2.0
// Typed errors and issues of the .gladsheet codec (docs/spec/gladsheet.md): a code, the entry
// path and, in a text entry, the line; review issues also name the sheet and the cells. The
// shell and the CLI word them.

/**
 * The issue codes (docs/format/gladsheet.md, Validation): `not-gladsheet`, `zip`, `xlsx` (the
 * xlsx cannot be read), `field` and `schema` (workbook.json), `conflict` (a git conflict
 * marker), `syntax` (a line the grammar does not allow), `missing` (an entry the workbook refers
 * to), `media` (bytes that do not match the name), `xml`; warnings `duplicate-id` and
 * `sheet-order` (repaired on read), `newer-minor` (a minor newer than this reader's: unknown
 * fields are ignored and the file is read-only) and `unknown-entry` (an entry that is not part of
 * the workbook: a save leaves it out); review `rows-moved` and `stale-refs` (layout marks),
 * `missing-sheet` (a reference to a sheet the workbook does not have) and `dangling-ref` (a
 * relationship whose target is gone).
 */
export const GLADSHEET_ISSUE_CODES = [
  'not-gladsheet',
  'zip',
  'xlsx',
  'field',
  'schema',
  'conflict',
  'syntax',
  'missing',
  'media',
  'xml',
  'duplicate-id',
  'sheet-order',
  'newer-minor',
  'unknown-entry',
  'rows-moved',
  'stale-refs',
  'missing-sheet',
  'dangling-ref',
] as const
export type GladsheetErrorCode = (typeof GLADSHEET_ISSUE_CODES)[number]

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
