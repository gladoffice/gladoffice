// SPDX-License-Identifier: Apache-2.0
// Typed errors and issues of the .gladdoc codec (docs/spec/gladdoc.md): a code, the entry
// path and, in a text entry, the line. The shell and the CLI word them.

export type GladdocErrorCode =
  /** not a .gladdoc: no or a wrong `mimetype`, not a ZIP */
  | 'not-gladdoc'
  /** the ZIP is malformed or over the limits */
  | 'zip'
  /** the docx cannot be read (not a ZIP, no main part) */
  | 'docx'
  /** a field document.json does not define, or a field of the wrong type */
  | 'field'
  /** a `schema` newer (or other) than this reader's */
  | 'schema'
  /** a line left by a git conflict (`<<<<<<<`, `=======`, `>>>>>>>`) */
  | 'conflict'
  /** a `.gdt` line the grammar does not allow */
  | 'syntax'
  /** an entry the document refers to is missing */
  | 'missing'
  /** a `media/` entry whose bytes do not match its name */
  | 'media'
  /** an XML entry that is not well-formed */
  | 'xml'
  /** a block id used twice (repaired on read: a warning) */
  | 'duplicate-id'
  /** a `minor` newer than this reader's (a warning): unknown fields are ignored, the file is read-only */
  | 'newer-minor'
  /** an entry that is not part of the document (a warning): a save leaves it out */
  | 'unknown-entry'
  /** a reference to a comment, footnote or endnote the document does not have (a warning) */
  | 'dangling-ref'

export interface GladdocIssue {
  code: GladdocErrorCode
  /** the entry path, e.g. `text/document.gdt` or `document.json` */
  path: string
  /** 1-based line in a text entry */
  line?: number
  message: string
  /** an error refuses the file; a warning is repaired on read */
  severity: 'error' | 'warning'
}

export class GladdocError extends Error {
  readonly code: GladdocErrorCode
  readonly path: string | undefined
  readonly line: number | undefined
  /** the message without the path and line */
  readonly detail: string
  constructor(code: GladdocErrorCode, message: string, path?: string, line?: number) {
    super(path ? `${path}${line ? `:${line}` : ''}: ${message}` : message)
    this.name = 'GladdocError'
    this.code = code
    this.path = path
    this.line = line
    this.detail = message
  }
}

export const errorOf = (issue: GladdocIssue): GladdocError =>
  new GladdocError(issue.code, issue.message, issue.path, issue.line)
