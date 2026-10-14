// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. A headless Tiptap markdown editor of the CLI's own replaces the
// markdown app's editor (removed in phase 2); the editor now lives in @gladoffice/markdown-docx.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensureDom } from '../dom'
import { assertAllowed, type PathContext } from '../fs'
import type { Warning } from '../result'
import { diagramSession } from './diagrams'
import { imageSize } from './image-size'

/**
 * Markdown ↔ HTML ↔ Word through @gladoffice/markdown-docx (a headless Tiptap editor,
 * shared with Code & Text) under jsdom. Local images next to the markdown file are
 * embedded (path policy applies); remote ones fall back to their alt text. Mermaid and
 * WaveDrom fences become pictures drawn in a local browser (./diagrams), else stay code.
 */
async function pipeline() {
  await ensureDom()
  return import('@gladoffice/markdown-docx')
}

export interface MarkdownImageSource {
  /** the markdown file's location, for relative image paths */
  file: string
  ctx: PathContext
}

export async function markdownToDocx(
  markdown: string,
  images?: MarkdownImageSource,
  warn?: (warning: Warning) => void,
  diagrams = diagramSession(),
): Promise<Uint8Array> {
  try {
    const bytes = await (
      await pipeline()
    ).markdownToDocx(markdown, async (src) => loadLocalImage(src, images), diagrams.draw)
    const { fences, drawn, reason } = diagrams.report()
    if (fences > drawn)
      warn?.({
        code: 'diagrams_kept_as_code',
        message: `${fences - drawn} of ${fences} Mermaid or WaveDrom diagrams stayed code blocks: ${reason}`,
        suggestion: 'install Chrome, Chromium or Edge, or set CHROME_PATH to one, then convert again',
      })
    return bytes
  } finally {
    await diagrams.close()
  }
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
  return (await pipeline()).htmlToMarkdown(html)
}

export async function markdownToHtml(markdown: string, title: string): Promise<string> {
  return (await pipeline()).markdownToHtml(markdown, title)
}
