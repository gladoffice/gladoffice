// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { AgentToolDef } from '../shared/ipc'
import { insertColumnBreak, insertPageBreak, insertTextWrappingBreak } from '../editor/page-break'

export const BREAK_KINDS = ['page', 'column', 'textWrapping', 'line'] as const
export type BreakKind = (typeof BREAK_KINDS)[number]

/** Layout › Breaks (and Shift+Enter) at a spot inside a paragraph. */
export const INSERT_BREAK_TOOL: AgentToolDef = {
  name: 'insert_break',
  description:
    'Insert a break inside a paragraph, like Layout › Breaks: page (the text after it starts a new page), column (the text after it moves to the next column), textWrapping (the next line starts below floating pictures) or line (a line break inside the paragraph, Shift+Enter). It goes right after afterText, else at the end of the block. To start a whole block on a new page, setParagraphFormat pageBreakBefore is simpler; a section break is insert_section_break.',
  inputSchema: {
    type: 'object',
    properties: {
      blockIndex: { type: 'integer', minimum: 0, description: 'block that gets the break' },
      kind: { type: 'string', enum: [...BREAK_KINDS] },
      afterText: {
        type: 'string',
        description: 'exact text in that block the break follows; omitted = end of the block',
      },
    },
    required: ['blockIndex', 'kind'],
  },
}

/** The editor's own break command, run at the caret. */
export function runBreakCommand(editor: Editor, kind: BreakKind): boolean {
  switch (kind) {
    case 'page':
      return insertPageBreak(editor)
    case 'column':
      return insertColumnBreak(editor)
    case 'textWrapping':
      return insertTextWrappingBreak(editor)
    case 'line':
      return editor.commands.keyboardShortcut('Shift-Enter')
  }
}
