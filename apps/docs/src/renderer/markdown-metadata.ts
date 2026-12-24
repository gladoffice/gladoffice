// SPDX-License-Identifier: Apache-2.0
import { Extension, Mark, type JSONContent } from '@tiptap/core'
import { htmlInert } from '@gladoffice/docs-core/editor/html-inert'

/**
 * A file refused by the Markdown limits (docs/spec/quality.md, Malformed files): here, not in
 * markdown-files.ts, so Docs' opening names them without loading the Markdown import.
 */
export const FILE_TOO_LARGE = 'file-too-large'
/** bytes not valid in the file's encoding, read as U+FFFD: the first Save asks where */
export const INVALID_BYTES = 'invalid-bytes'
export const FILE_TOO_COMPLEX = 'file-too-complex'

/** Syntax containers flattened by the DOCX editing model, retained in document order. */
export interface MarkdownContainer {
  id: string
  type: string
  attrs?: Record<string, unknown>
}
export interface MarkdownBlockMetadata {
  containers: MarkdownContainer[]
  kind: string
  attrs?: Record<string, unknown>
  /** a picture's link */
  marks?: JSONContent['marks']
  /** the space or line end between a picture and the one before it */
  gap?: string
  group?: string
  groupType?: string
  groupAttrs?: Record<string, unknown>
  listLead?: boolean
  taskPrefix?: boolean
}

const MarkdownCode = Mark.create({
  name: 'markdownCode',
  code: true,
  parseHTML: () => [{ tag: 'code' }],
  renderHTML: () => ['code', 0],
})
const MarkdownImage = Mark.create({
  name: 'markdownImage',
  inclusive: false,
  addAttributes: () =>
    htmlInert({
      source: { default: null, rendered: false },
      placeholder: { default: '', rendered: false },
    }),
  // References that cannot be embedded are deliberately rendered as inert text.
  renderHTML: () => ['span', 0],
})
/** The `$…$` source of a formula no equation can be made from: saved as the formula it is. */
const MarkdownFormula = Mark.create({
  name: 'markdownFormula',
  inclusive: false,
  // read back, so the source stays a formula through cut and paste
  parseHTML: () => [{ tag: 'span[data-markdown-formula]' }],
  renderHTML: () => ['span', { 'data-markdown-formula': '' }, 0],
})

/** Register alongside editorExtensions; metadata stays off the DOM and in the undoable model. */
export const MarkdownMetadata = Extension.create({
  name: 'markdownMetadata',
  addGlobalAttributes: () => [
    {
      types: ['doc'],
      attributes: htmlInert({ markdownId: { default: null, rendered: false } }),
    },
    {
      types: [
        'docParagraph',
        'docHeading',
        'docListItem',
        'docProtected',
        'docTable',
        'docTableCell',
      ],
      // pasted HTML never supplies Markdown metadata (html-inert.ts)
      attributes: htmlInert({ markdown: { default: null, rendered: false } }),
    },
    {
      // a line end of the source inside a paragraph, not a break of the text
      types: ['hardBreak'],
      attributes: htmlInert({ markdownSoft: { default: null, rendered: false } }),
    },
  ],
  addExtensions: () => [MarkdownCode, MarkdownImage, MarkdownFormula],
})
