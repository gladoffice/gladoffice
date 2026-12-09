// SPDX-License-Identifier: Apache-2.0
// Save As › Plain text (docs/spec/docs-format-entry.md), shared by Docs and the CLI's
// `convert x.docx --to txt` (docs/spec/conversions.md, CLI matrix).
import type { JSONContent } from '@tiptap/core'

/**
 * The text of each block, table cells separated by tabs, without tracked deletions;
 * `formatted` says the document had something plain text cannot keep.
 */
export function documentPlainText(document: JSONContent): { text: string; formatted: boolean } {
  let formatted = false
  const text = (node: JSONContent): string => {
    if (node.type === 'text') {
      if (node.marks?.length) formatted = true
      return node.marks?.some((mark) => mark.type === 'del') ? '' : (node.text ?? '')
    }
    if (node.type === 'hardBreak') return '\n'
    formatted = true
    return inline(node)
  }
  const inline = (node: JSONContent) => (node.content ?? []).map(text).join('')
  const lines = (document.content ?? []).flatMap((block): string[] => {
    if (block.type === 'docParagraph') return [inline(block)]
    formatted = true
    if (block.type === 'docTable')
      return (block.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => (cell.content ?? []).map(inline).join(' ')).join('\t'),
      )
    return [inline(block)]
  })
  return { text: lines.join('\n') + '\n', formatted }
}
