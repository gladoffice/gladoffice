// SPDX-License-Identifier: Apache-2.0
// Previews run in a sandboxed frame (Markdown, HTML) or as an image (SVG), so
// a document can neither run scripts nor make network requests.
import DOMPurify from 'dompurify'
import { marked } from 'marked'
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
  "default-src 'none'; script-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data:"
const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
const markdownStyle =
  '<style>body{font:15px/1.6 system-ui,sans-serif;margin:16px;color:#242424;background:#fff}img{max-width:100%}pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>'

// YAML (---) or TOML (+++) front matter at the very top is metadata, not text.
const frontMatter = /^\uFEFF?(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1[ \t]*(\r?\n|$)/

/** A complete document for the preview frame's srcdoc. */
export function previewDocument(kind: 'markdown' | 'html', text: string): string {
  if (kind === 'html') return `<!doctype html>${head}${text}`
  const html = DOMPurify.sanitize(marked.parse(text.replace(frontMatter, ''), { async: false }))
  return `<!doctype html><html><head>${head}${markdownStyle}</head><body>${html}</body></html>`
}

/** A sanitised SVG as a data URL; as an image it cannot run script or load anything. */
export function svgImageUrl(text: string): string {
  const svg = DOMPurify.sanitize(text, { USE_PROFILES: { svg: true, svgFilters: true } })
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
