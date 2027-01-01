// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The headless markdown editor of the CLI (packages/cli/src/formats/markdown.ts), shared
// with Code & Text; reading local files stays in the CLI.
import type { Editor, JSONContent } from '@tiptap/core'
import { withEditor, writtenMarkdown } from './editor'
import { placeFootnotes } from './footnotes'
import type { SourceBlock } from './source-blocks'
import type { ImageLoader } from './docx'
import type { DiagramRenderer } from './diagrams-core'
import { escapeMarkup } from '@gladoffice/platform/escape'

export { parseMarkdown } from './editor'
export { withSource, type SourceBlock } from './source-blocks'
export { renderMathInHtml } from './math-html'
export { mapDocToSaveBlocks } from './docx'
export type { ImageLoader } from './docx'
export { DIAGRAM_LANGS, isDiagramLang } from './diagrams-core'
export type { DiagramBlock, DiagramLang, DiagramRenderer } from './diagrams-core'

/** Serialize the shared schema without mounting authored images or other node views. */
export function serializeMarkdown(document: JSONContent, was?: SourceBlock): Promise<string> {
  return withEditor(document, 'html', (editor) => writtenMarkdown(editor, was))
}

/**
 * Markdown → a new .docx, fully local; an image the loader cannot supply becomes its alt
 * text, and a Mermaid or WaveDrom fence the renderer cannot draw (or without one) stays code.
 */
export function markdownToDocx(
  markdown: string,
  loadImage: ImageLoader = async () => null,
  drawDiagram?: DiagramRenderer,
): Promise<Uint8Array> {
  const convert = async (editor: Editor) => {
    const { exportDocxBytes, noteText } = await import('./docx')
    const { doc, footnotes } = placeFootnotes(editor.getJSON(), noteText)
    return exportDocxBytes(doc, loadImage, drawDiagram, footnotes)
  }
  return withEditor(markdown, 'markdown', convert, markdown.includes('[^'))
}

/** HTML (the docs editor's restricted subset or a plain page body) → GFM. */
export function htmlToMarkdown(html: string): Promise<string> {
  return withEditor(html, 'html', (editor) => writtenMarkdown(editor))
}

/** HTML → a document for `mapDocToSaveBlocks`, with the look noted on its elements (html-look.ts). */
export async function htmlToDocument(html: string): Promise<JSONContent> {
  const { lookExtensions } = await import('./html-look')
  return withEditor(html, 'html', (editor) => editor.getJSON(), false, lookExtensions)
}

/** Markdown, or a document of the shared schema, → an HTML page. */
export function markdownToHtml(
  source: string | JSONContent,
  title: string,
  /** the language of its text, as far as it can be told */
  languageOf: (text: string) => string = () => '',
): Promise<string> {
  return withEditor(source, typeof source === 'string' ? 'markdown' : 'html', (editor) => {
    const body = editor.getHTML()
    const lang = languageOf(editor.getText())
    return (
      `<!doctype html>\n<html${lang && ` lang="${escapeMarkup(lang)}"`}><head><meta charset="utf-8">` +
      `<title>${escapeMarkup(title)}</title></head>\n<body>\n${body}\n</body></html>\n`
    )
  })
}
