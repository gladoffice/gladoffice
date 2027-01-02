// SPDX-License-Identifier: Apache-2.0
// A Word document's Markdown, for `convert` and `content add`.
import type { Warning } from '../result'
import { closeDocument, documentHtml, notesMarkdown, openDocument } from './docx'
import { htmlToMarkdown } from './markdown'

/** What Markdown has no form for is warned about. */
export async function wordMarkdown(
  docx: Uint8Array,
  warn: (warning: Warning) => void,
  /** pictures as data: URLs; otherwise they are left out */
  { images = false } = {},
) {
  const doc = await openDocument(docx, 'read')
  try {
    const exported = documentHtml(doc, warn, { images, labelsAsText: true })
    // Markdown counts on by itself: another number starts a list of its own
    const html = exported.html.replace(/<\/li><li value="(\d+)"/g, '</li></ol><ol start="$1"><li')
    const markdown = notesMarkdown(await htmlToMarkdown(html), exported.notes)
    // a note's mark has an id
    if (/<su[bp]>/.test(exported.html))
      warn({
        code: 'raised_text_flattened',
        message: 'superscript and subscript have no Markdown form: 10² reads 102 there',
        suggestion: 'convert to HTML when they matter',
      })
    if (exported.html.includes('<span style="text-emphasis:'))
      warn({
        code: 'formatting_dropped',
        message: 'emphasis marks have no Markdown form and were left out',
        suggestion: 'convert to HTML when they matter',
      })
    if (!images && exported.skipped.images > 0)
      warn({
        code: 'pictures_dropped',
        message: `${exported.skipped.images} image(s) have no Markdown form and were dropped`,
        suggestion: 'use `gladoffice docs read --html` when the images matter',
      })
    return {
      markdown: markdown.trimEnd() + '\n',
      detail: {
        blocks: doc.editor.state.doc.childCount,
        skipped: exported.skipped,
        formulas_as_text: exported.formulasAsText,
        notes: exported.notes.length,
      },
    }
  } finally {
    closeDocument(doc)
  }
}
