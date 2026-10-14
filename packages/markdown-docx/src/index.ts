// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The headless markdown editor of the CLI (packages/cli/src/formats/markdown.ts), shared
// with Code & Text; reading local files stays in the CLI.
import type { Editor as TiptapEditor, JSONContent } from '@tiptap/core'
import type { ImageLoader } from './docx'
import type { DiagramRenderer } from './diagrams-core'

export { mapDocToSaveBlocks } from './docx'
export type { ImageLoader } from './docx'
export { DIAGRAM_LANGS, isDiagramLang } from './diagrams-core'
export type { DiagramBlock, DiagramLang, DiagramRenderer } from './diagrams-core'

/**
 * Markdown ↔ HTML ↔ Word through a headless Tiptap editor: StarterKit, GFM tables and
 * task lists, inline images and `$…$` / `$$…$$` math, with @tiptap/markdown as the
 * parser and serializer. Needs a DOM: a browser, or jsdom set up by the caller.
 */
async function modules() {
  const [core, starter, table, list, image, math, markdown, docx] = await Promise.all([
    import('@tiptap/core'),
    import('@tiptap/starter-kit'),
    import('@tiptap/extension-table'),
    import('@tiptap/extension-list'),
    import('@tiptap/extension-image'),
    import('@tiptap/extension-mathematics'),
    import('@tiptap/markdown'),
    import('./docx'),
  ])
  const extensions = [
    starter.StarterKit.configure({ link: { openOnClick: false }, underline: false }),
    table.TableKit,
    list.TaskList,
    list.TaskItem.configure({ nested: true }),
    image.Image.configure({ inline: true, allowBase64: true }),
    math.BlockMath,
    math.InlineMath,
    markdown.Markdown,
  ]
  return { Editor: core.Editor, extensions, docx }
}

type Modules = Awaited<ReturnType<typeof modules>>

async function withEditor<T>(
  content: string | JSONContent,
  contentType: 'markdown' | 'html',
  fn: (editor: TiptapEditor, mods: Modules) => Promise<T> | T,
): Promise<T> {
  const mods = await modules()
  // Parsing and serialization need the schema and state, never an image-loading view.
  const editor = new mods.Editor({
    element: null,
    extensions: mods.extensions,
    content,
    contentType,
  })
  try {
    return await fn(editor, mods)
  } finally {
    editor.destroy()
  }
}

/** Shared Markdown syntax tree for browser editors that preserve format metadata. */
export function parseMarkdown(markdown: string): Promise<JSONContent> {
  return withEditor(markdown, 'markdown', (editor) => editor.getJSON())
}

/** Serialize the shared schema without mounting authored images or other node views. */
export function serializeMarkdown(document: JSONContent): Promise<string> {
  return withEditor(document, 'html', (editor) => editor.getMarkdown())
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
  return withEditor(markdown, 'markdown', (editor, mods) =>
    mods.docx.exportDocxBytes(editor.getJSON(), loadImage, drawDiagram),
  )
}

/** HTML (the docs editor's restricted subset or a plain page body) → GFM. */
export function htmlToMarkdown(html: string): Promise<string> {
  return withEditor(html, 'html', (editor) => editor.getMarkdown())
}

export function markdownToHtml(markdown: string, title: string): Promise<string> {
  return withEditor(markdown, 'markdown', (editor) => {
    const body = editor.getHTML()
    return (
      '<!doctype html>\n<html><head><meta charset="utf-8">' +
      `<title>${escapeHtml(title)}</title></head>\n<body>\n${body}\n</body></html>\n`
    )
  })
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  )
}
