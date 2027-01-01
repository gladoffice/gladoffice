// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. A headless Tiptap markdown editor of the CLI's own replaces the
// markdown app's editor (removed in phase 2); the editor now lives in @gladoffice/markdown-docx.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import { cutText } from '@gladoffice/platform/cut-text'
import { documentLanguage } from '@gladoffice/templates/detect-lang'
import { ensureDom } from '../dom'
import { isAllowed, type PathContext } from '../fs'
import type { Warning } from '../result'
import { diagramSession } from './diagrams'
import { imageSize } from './image-size'
import { officePicture } from './picture-convert'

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

interface MarkdownImageSource {
  /** the markdown file's location, for relative image paths */
  file: string
  ctx: PathContext
}

export const picturesDropped = (sources: string[]): Warning => ({
  code: 'pictures_dropped',
  message: `${sources.length} picture(s) could not be read and are left out with their alt text: ${sources
    .slice(0, 3)
    .map((src) => cutText(src, 200))
    .join(', ')}${sources.length > 3 ? ', …' : ''}`,
  suggestion: 'put the pictures next to the source file',
})

export async function markdownToDocx(
  markdown: string,
  images?: MarkdownImageSource,
  warn?: (warning: Warning) => void,
  diagrams = diagramSession(),
): Promise<Uint8Array> {
  const dropped: string[] = []
  const load = async (src: string) => {
    const found = await loadLocalImage(src, images).catch(() => null)
    if (!found) dropped.push(src || '(no source)')
    return found
  }
  try {
    const bytes = await (await pipeline()).markdownToDocx(markdown, load, diagrams.draw)
    if (dropped.length) warn?.(picturesDropped(dropped))
    const { fences, drawn, reason } = diagrams.report()
    if (fences > drawn)
      warn?.({
        code: 'diagrams_kept_as_code',
        message: `${fences - drawn} of ${fences} Mermaid or WaveDrom diagrams stayed code blocks: ${reason}`,
        suggestion:
          'install Chrome, Chromium or Edge, or set CHROME_PATH to one, then convert again',
      })
    return bytes
  } finally {
    await diagrams.close()
  }
}

/**
 * The pictures of an HTML body that are files beside the Markdown file, as `data:` URLs (for
 * writers that embed only those, such as the EPUB export); `dropped` names the pictures that
 * are still not `data:` or `blob:` URLs (remote, missing or unreadable).
 */
export async function inlineLocalImages(
  html: string,
  images: MarkdownImageSource,
): Promise<{ html: string; dropped: string[] }> {
  await ensureDom()
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html')
  const dropped: string[] = []
  for (const img of doc.body.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? ''
    if (/^(data|blob):/i.test(src)) continue
    let found: Awaited<ReturnType<typeof loadLocalImage>> = null
    try {
      found = await loadLocalImage(src, images)
    } catch {
      // outside the allowed roots or unreadable: left out like a remote picture
    }
    if (found) img.setAttribute('src', `data:${found.mime};base64,${found.base64}`)
    else dropped.push(src || '(no source)')
  }
  return { html: doc.body.innerHTML, dropped }
}

async function loadLocalImage(src: string, images?: MarkdownImageSource) {
  const path = images && localPicture(src, images)
  if (!path) return null
  // without its camera data (docs/spec/office-hidden-data.md)
  const bytes = await officePicture(stripPictureMetadata(new Uint8Array(readFileSync(path))))
  const size = imageSize(bytes)
  if (!size) return null
  return {
    base64: Buffer.from(bytes).toString('base64'),
    mime: size.mime,
    widthPx: size.width,
    heightPx: size.height,
  }
}

/** the file of a picture that a Markdown file names, inside the allowed roots */
export function localPicture(src: string, images: MarkdownImageSource): string | null {
  if (!src) return null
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
  // a Mac writes names with their accents apart (NFD), which a copied folder or text keeps;
  // only candidates inside the roots are looked at: nothing outside them is probed
  return (
    candidates
      .flatMap((c) => [c, c.normalize('NFC'), c.normalize('NFD')])
      .map((c) => (isAbsolute(c) ? c : resolve(dirname(images.file), c)))
      .find((c) => isAllowed(c, images.ctx.env) && existsSync(c)) ?? null
  )
}

/** HTML (the docs editor's restricted subset or a plain page body) → GFM. */
export async function htmlToMarkdown(html: string): Promise<string> {
  return (await pipeline()).htmlToMarkdown(html)
}

/** The language an exported page's words are in; '' when they do not tell. */
export const textLanguage = (words: string): string => documentLanguage(words, '').lang

export async function markdownToHtml(markdown: string, title: string): Promise<string> {
  return (await pipeline()).markdownToHtml(markdown, title, textLanguage)
}

export async function renderMathInHtml(html: string): Promise<string> {
  return (await pipeline()).renderMathInHtml(html)
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
/** a presentation made from a document's outline has no place for its pictures */
export const picturesLeftOut = (count: number): Warning => ({
  code: 'pictures_dropped',
  message: `${count} picture(s) of the document are not on the slides`,
  suggestion: 'add them with design apply',
})

export const MARKDOWN_WARNING_CODES = ['diagrams_kept_as_code', 'pictures_dropped'] as const
