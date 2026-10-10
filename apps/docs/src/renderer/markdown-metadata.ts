// SPDX-License-Identifier: Apache-2.0
import { Extension, Mark } from '@tiptap/core'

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
  addAttributes: () => ({
    source: { default: null, rendered: false },
    placeholder: { default: '', rendered: false },
  }),
  // References that cannot be embedded are deliberately rendered as inert text.
  renderHTML: () => ['span', 0],
})

/** Register alongside editorExtensions; metadata stays off the DOM and in the undoable model. */
export const MarkdownMetadata = Extension.create({
  name: 'markdownMetadata',
  addGlobalAttributes: () => [
    { types: ['doc'], attributes: { markdownId: { default: null, rendered: false } } },
    {
      types: [
        'docParagraph',
        'docHeading',
        'docListItem',
        'docProtected',
        'docTable',
        'docTableCell',
      ],
      attributes: { markdown: { default: null, rendered: false } },
    },
  ],
  addExtensions: () => [MarkdownCode, MarkdownImage],
})
