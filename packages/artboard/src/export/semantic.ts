// SPDX-License-Identifier: Apache-2.0
// "Generate semantic code" for Web & App designs: the design's structured
// description (the HTML export's README) and a render of its first page go to the
// user's own AI provider, which answers with one responsive, semantic HTML file.
import type { ArtboardDocument, CanvasElement, DocKind } from '../types'
import { designPalette } from '../utils/recolor'
import { t } from '../i18n'
import { buildReadme } from './html/readme'

export interface SemanticRequest {
  system: string
  text: string
  image?: { base64: string; mime: string } | undefined
}

export const SEMANTIC_SYSTEM = [
  'You are a senior front-end developer. Rebuild the design described below as ONE',
  'self-contained, responsive HTML file with semantic markup (header, nav, main, section,',
  'footer, headings, lists, links, buttons, images with alt text). Put all CSS in one',
  '<style>: flexbox or grid, relative units, mobile first with a breakpoint for wide',
  "screens, the design's colours as CSS custom properties and its fonts with system",
  'fallbacks. No JavaScript and no external URLs; keep pictures as described placeholders.',
  'Reply with the HTML file only, in one ```html code block.',
].join(' ')

function families(els: CanvasElement[], out: Set<string>): Set<string> {
  for (const el of els) {
    if (el.type === 'text' && el.fontFamily) out.add(el.fontFamily)
    if (el.type === 'group') families(el.children, out)
  }
  return out
}

/** The design as text: pages, their texts and links, colours and fonts. */
export function semanticPrompt(doc: ArtboardDocument, kind: DocKind): string {
  const fonts = new Set<string>()
  for (const page of doc.pages) families(page.elements, fonts)
  const readme = buildReadme({
    doc,
    kind,
    pageFiles: doc.pages.map((_, i) => (i ? `page-${i + 1}.html` : 'index.html')),
    colors: designPalette(doc),
    fonts: [...fonts].map((family) => ({ family, weights: [400, 700] })),
    assets: [],
  })
  return `${readme}\n\nThe attached image is the first page as designed.`
}

/** The HTML file in a reply: its ```html block, or the reply itself if it is one. */
export function extractHtml(reply: string): string | null {
  const fenced = /```html\s*([\s\S]*?)```/i.exec(reply)?.[1]
  const html = fenced ?? (/^\s*(<!doctype html|<html)/i.test(reply) ? reply : null)
  return html?.trim() ? `${html.trim()}\n` : null
}

export async function generateSemanticCode(
  doc: ArtboardDocument,
  kind: DocKind,
  io: {
    complete: (request: SemanticRequest) => Promise<string>
    renderFirstPage: () => Promise<{ base64: string; mime: string } | undefined>
  },
): Promise<string> {
  const image = await io.renderFirstPage().catch(() => undefined)
  const reply = await io.complete({
    system: SEMANTIC_SYSTEM,
    text: semanticPrompt(doc, kind),
    image,
  })
  const html = extractHtml(reply)
  if (!html) throw new Error(t('The AI reply had no HTML file.'))
  return html
}
