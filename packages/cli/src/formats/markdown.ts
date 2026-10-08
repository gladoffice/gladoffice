// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: a headless Tiptap markdown editor of the CLI's own replaces the
// markdown app's editor (removed in phase 2).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensureDom } from '../dom'
import { assertAllowed, type PathContext } from '../fs'
import { imageSize } from './image-size'

/**
 * Markdown ↔ HTML ↔ Word through a headless Tiptap editor: StarterKit, GFM
 * tables and task lists, inline images and `$…$` / `$$…$$` math, with
 * @tiptap/markdown as the parser and serializer. Word output maps the editor
 * JSON with markdown-docx.ts. Local images next to the markdown file are
 * embedded (path policy applies); remote ones fall back to their alt text.
 */
async function markdownModules() {
  await ensureDom()
  const [core, starter, table, list, image, math, markdown, docx] = await Promise.all([
    import('@tiptap/core'),
    import('@tiptap/starter-kit'),
    import('@tiptap/extension-table'),
    import('@tiptap/extension-list'),
    import('@tiptap/extension-image'),
    import('@tiptap/extension-mathematics'),
    import('@tiptap/markdown'),
    import('./markdown-docx'),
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

type Mods = Awaited<ReturnType<typeof markdownModules>>
type Editor = import('@tiptap/core').Editor

async function withEditor<T>(
  content: string,
  contentType: 'markdown' | 'html',
  fn: (editor: Editor, mods: Mods) => Promise<T> | T,
): Promise<T> {
  const mods = await markdownModules()
  const editor = new mods.Editor({ extensions: mods.extensions, content, contentType })
  try {
    return await fn(editor, mods)
  } finally {
    editor.destroy()
  }
}

export interface MarkdownImageSource {
  /** the markdown file's location, for relative image paths */
  file: string
  ctx: PathContext
}

export async function markdownToDocx(
  markdown: string,
  images?: MarkdownImageSource,
): Promise<Uint8Array> {
  return withEditor(markdown, 'markdown', (editor, mods) =>
    mods.docx.exportDocxBytes(editor.getJSON(), async (src) => loadLocalImage(src, images)),
  )
}

async function loadLocalImage(src: string, images?: MarkdownImageSource) {
  if (!images || !src) return null
  // only real URL schemes are remote; a Windows drive letter (C:\...) is a path
  if (/^(https?|data|blob):/i.test(src)) return null
  const local = src.startsWith('file:') ? fileURLToPath(src) : src
  const candidates = [local]
  try {
    const decoded = decodeURI(local)
    if (decoded !== local) candidates.push(decoded)
  } catch {
    // a literal % in the file name is not an escape; the raw spelling is tried
  }
  const path = candidates
    .map((c) => (isAbsolute(c) ? c : resolve(dirname(images.file), c)))
    .find((c) => existsSync(c))
  if (!path) return null
  assertAllowed(path, images.ctx.env, 'read')
  const bytes = new Uint8Array(readFileSync(path))
  const size = imageSize(bytes)
  if (!size) return null
  return {
    base64: Buffer.from(bytes).toString('base64'),
    mime: size.mime,
    widthPx: size.width,
    heightPx: size.height,
  }
}

/** HTML (the docs editor's restricted subset or a plain page body) → GFM. */
export async function htmlToMarkdown(html: string): Promise<string> {
  return withEditor(html, 'html', (editor) => editor.getMarkdown())
}

export async function markdownToHtml(markdown: string, title: string): Promise<string> {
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
