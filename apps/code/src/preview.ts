// SPDX-License-Identifier: Apache-2.0
// Previews run in a sandboxed frame (Markdown, HTML) or as an image (SVG), so
// a document can neither run scripts nor make network requests.
import DOMPurify from 'dompurify'
import { Marked, marked } from 'marked'
import type { Diagrams } from './diagrams'
import type { MathSupport } from './math'

/** What the preview renders beyond plain Markdown, once loaded. */
export interface PreviewExtras {
  math?: MathSupport
  diagrams?: Diagrams
  /** the alt text of a rendered diagram, in the reader's language */
  diagramLabel?: string
}
import { extensionOf } from './languages'

export type PreviewKind = 'markdown' | 'html' | 'svg'

export function previewKindFor(name: string): PreviewKind | null {
  const extension = extensionOf(name)
  if (extension === 'md' || extension === 'markdown') return 'markdown'
  if (extension === 'html' || extension === 'htm') return 'html'
  if (extension === 'svg') return 'svg'
  return null
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** A rendered Mermaid block becomes an image; one still rendering stays source. */
function diagramRenderer(diagrams: Diagrams, label: string) {
  return {
    renderer: {
      code({ text, lang }: { text: string; lang?: string }): string | false {
        if (lang?.trim() !== 'mermaid') return false
        const diagram = diagrams.get(text)
        if (diagram && 'svg' in diagram)
          return `<p><img class="diagram" alt="${escapeHtml(label)}" src="${svgDataUrl(diagram.svg)}"></p>\n`
        const note = diagram ? `<p class="diagram-error">${escapeHtml(diagram.error)}</p>` : ''
        return `${note}<pre><code class="language-mermaid">${escapeHtml(text)}</code></pre>\n`
      },
    },
  }
}

const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

// Inline images (data:/blob:) still show; nothing leaves the page.
// Fonts (KaTeX) come only from our own origin, named explicitly: in a srcdoc frame
// Firefox does not match 'self' to it.
const ownOrigin = typeof location === 'undefined' ? '' : ` ${location.origin}`
const policy = `default-src 'none'; script-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data: 'self'${ownOrigin}`
const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
const markdownStyle =
  '<style>body{font:15px/1.6 system-ui,sans-serif;margin:16px;color:#242424;background:#fff}img{max-width:100%}pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>'

// YAML (---) or TOML (+++) front matter at the very top is metadata, not text.
const frontMatter = /^\uFEFF?(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1[ \t]*(\r?\n|$)/

/** A complete document for the preview frame's srcdoc. */
export function previewDocument(
  kind: 'markdown' | 'html',
  text: string,
  { math, diagrams, diagramLabel = 'Diagram' }: PreviewExtras = {},
): string {
  if (kind === 'html') return `<!doctype html>${head}${text}`
  const parser = math || diagrams ? new Marked() : marked
  if (math) parser.use(math.extension)
  if (diagrams) parser.use(diagramRenderer(diagrams, diagramLabel))
  // KaTeX's MathML keeps the source formula in <annotation>, plain text; never
  // annotation-xml, which can carry HTML.
  const html = DOMPurify.sanitize(parser.parse(text.replace(frontMatter, ''), { async: false }), {
    ADD_TAGS: ['semantics', 'annotation'],
    ADD_ATTR: ['encoding'],
  })
  const mathStyle = math ? `<style>${math.css}</style>` : ''
  return `<!doctype html><html><head>${head}${markdownStyle}${mathStyle}</head><body>${html}</body></html>`
}

/** A sanitised SVG as a data URL; as an image it cannot run script or load anything. */
export function svgImageUrl(text: string): string {
  const svg = DOMPurify.sanitize(text, { USE_PROFILES: { svg: true, svgFilters: true } })
  return svgDataUrl(svg)
}

const textStyle =
  '<style>body{margin:0;color:#000;background:#fff}pre{font:10pt/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}</style>'

/**
 * The page File › Print prints: the rendered preview for Markdown, HTML and SVG,
 * the text itself for anything else. Document content, so it never takes the
 * chrome theme.
 */
export function printDocument(name: string, text: string, extras?: PreviewExtras): string {
  const kind = previewKindFor(name)
  if (kind === 'markdown' || kind === 'html') return previewDocument(kind, text, extras)
  const title = `<title>${escapeHtml(name)}</title>`
  const body =
    kind === 'svg'
      ? `<img src="${svgImageUrl(text)}" style="max-width:100%">`
      : `<pre>${escapeHtml(text)}</pre>`
  return `<!doctype html><html><head>${head}${title}${textStyle}</head><body>${body}</body></html>`
}
