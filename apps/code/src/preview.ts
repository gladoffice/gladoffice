// SPDX-License-Identifier: Apache-2.0
// Previews run in a sandboxed frame (Markdown, HTML) or as an image (SVG), so
// a document can neither run scripts nor make network requests.
import DOMPurify from 'dompurify'
import { Marked, marked } from 'marked'
import type { MathSupport } from './math'
import { extensionOf } from './languages'

export type PreviewKind = 'markdown' | 'html' | 'svg'

export function previewKindFor(name: string): PreviewKind | null {
  const extension = extensionOf(name)
  if (extension === 'md' || extension === 'markdown') return 'markdown'
  if (extension === 'html' || extension === 'htm') return 'html'
  if (extension === 'svg') return 'svg'
  return null
}

// Inline images (data:/blob:) still show; nothing leaves the page.
const policy =
  "default-src 'none'; script-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data: 'self'"
const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
const markdownStyle =
  '<style>body{font:15px/1.6 system-ui,sans-serif;margin:16px;color:#242424;background:#fff}img{max-width:100%}pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>'

// YAML (---) or TOML (+++) front matter at the very top is metadata, not text.
const frontMatter = /^\uFEFF?(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1[ \t]*(\r?\n|$)/

/** A complete document for the preview frame's srcdoc. */
export function previewDocument(
  kind: 'markdown' | 'html',
  text: string,
  math?: MathSupport,
): string {
  if (kind === 'html') return `<!doctype html>${head}${text}`
  const parser = math ? new Marked(math.extension) : marked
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
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const textStyle =
  '<style>body{margin:0;color:#000;background:#fff}pre{font:10pt/1.45 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}</style>'

/**
 * The page File › Print prints: the rendered preview for Markdown, HTML and SVG,
 * the text itself for anything else. Document content, so it never takes the
 * chrome theme.
 */
export function printDocument(name: string, text: string, math?: MathSupport): string {
  const kind = previewKindFor(name)
  if (kind === 'markdown' || kind === 'html') return previewDocument(kind, text, math)
  const title = `<title>${escapeHtml(name)}</title>`
  const body =
    kind === 'svg'
      ? `<img src="${svgImageUrl(text)}" style="max-width:100%">`
      : `<pre>${escapeHtml(text)}</pre>`
  return `<!doctype html><html><head>${head}${title}${textStyle}</head><body>${body}</body></html>`
}
