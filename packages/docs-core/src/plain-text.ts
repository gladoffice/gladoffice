// SPDX-License-Identifier: Apache-2.0
// Save As › Plain text (docs/spec/docs-format-entry.md), shared by Docs and the CLI's
// `convert x.docx --to txt` (docs/spec/conversions.md, CLI matrix).
import type { JSONContent } from '@tiptap/core'
import { displayMathAlign } from '@gladoffice/docx-engine'
import { hasHiddenText, notesLeftOut, readerContent, type DocumentNotes } from './export-content'
import { noteMarkText } from './note-format'
import { equationsOf, formulaLatex, inlineMathLatex } from './editor/equation'

// the paragraph attributes a reader sees; the others are bookkeeping for the save (block-attrs.ts)
const SEEN = [
  'align',
  'lineSpacing',
  'lineRule',
  'lineRawTwips',
  'indentLeft',
  'indentRight',
  'indentFirstLine',
  'spaceBefore',
  'spaceAfter',
  'shadingFill',
  'pageBreakBefore',
]

const styled = (attrs: Record<string, unknown> = {}) =>
  (attrs.styleId != null && attrs.styleId !== 'Normal') ||
  SEEN.some((key) => attrs[key] != null && attrs[key] !== false)

/**
 * The text of each block, table cells separated by tabs, equations as `$LaTeX$`, without
 * tracked deletions and hidden text; `formatted` says the document had something plain text
 * cannot keep. A block the editor keeps as it is (text boxes, captions, form lines) gives its
 * visible text, a note mark is `[1]`, and the notes follow the text.
 * Await `latexParserReady` first: it reads the LaTeX of a file's equations.
 */
export function documentPlainText(
  document: JSONContent,
  notes: DocumentNotes = {},
): { text: string; formatted: boolean } {
  let formatted = hasHiddenText(document)
  // by `kind:id`, in the order of the marks
  const labels = new Map<string, string>()
  const text = (node: JSONContent): string => {
    if (node.type === 'text') {
      if (node.marks?.length) formatted = true
      return node.text ?? ''
    }
    if (node.type === 'hardBreak') return '\n'
    formatted = true
    if (node.type === 'docInlineMath') {
      const latex = inlineMathLatex(node.attrs)
      const mark = displayMathAlign(String(node.attrs?.omml ?? '')) ? '$$' : '$'
      return latex ? `${mark}${latex}${mark}` : String(node.attrs?.text ?? '')
    }
    if (node.type === 'docRuby') return String(node.attrs?.base ?? '')
    if (node.type === 'docNoteRef') {
      const kind = node.attrs?.kind === 'endnote' ? 'endnote' : 'footnote'
      const label = `[${noteMarkText(kind, Number(node.attrs?.num) || 1)}]`
      labels.set(`${kind}:${node.attrs?.id}`, label)
      return label
    }
    return inline(node)
  }
  const inline = (node: JSONContent) => (node.content ?? []).map(text).join('')
  const reader = readerContent(document)
  const lines = (reader.content ?? []).flatMap((block): string[] => {
    if (block.type === 'docParagraph') {
      if (styled(block.attrs)) formatted = true
      return [inline(block)]
    }
    formatted = true
    if (block.type === 'docTable')
      return (block.content ?? []).map((row) =>
        (row.content ?? []).map((cell) => (cell.content ?? []).map(inline).join(' ')).join('\t'),
      )
    const equation = block.attrs?.formulaDisplay
    if (equation) {
      return equationsOf(equation).map((each) => {
        const latex = formulaLatex(each)
        return latex ? `$$${latex}$$` : (each.tokens ?? []).join(' ')
      })
    }
    // a picture's is its description
    const visible = block.attrs?.blockType === 'image' ? '' : String(block.attrs?.previewText ?? '')
    const kept = visible.split('\n').map((line) => line.replace(/\s+/g, ' ').trim())
    return visible.trim() ? kept.filter(Boolean) : [inline(block)]
  })
  const leftOut = notesLeftOut(document)
  const marked = [...labels.keys()]
  const list = (['footnote', 'endnote'] as const).flatMap((kind) => {
    // one without a mark here has it in a block kept as it is
    const place = (id: string) => marked.indexOf(`${kind}:${id}`) + 1 || marked.length + 1
    return (notes[kind] ?? [])
      .filter(({ id }) => !leftOut.has(`${kind}:${id}`))
      .sort((a, b) => place(a.id) - place(b.id))
      .map(({ id, text }) => [labels.get(`${kind}:${id}`), text].filter(Boolean).join(' '))
  })
  if (list.length) lines.push('', ...list)
  return { text: lines.join('\n') + '\n', formatted }
}
