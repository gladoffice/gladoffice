// SPDX-License-Identifier: Apache-2.0
// Previews run in a sandboxed frame (Markdown, HTML) or as an image (SVG), so
// a document can neither run scripts nor make network requests: its HTML is made
// inert first (inert-html.ts), and the frame's own CSP is the second wall.
import DOMPurify from 'dompurify'
import { Marked, marked, type Token } from 'marked'
import { DIAGRAM_LANGS, diagramKey, type DiagramLang, type Diagrams } from './diagrams'
import { inertHtml, type InertHtml } from './inert-html'
import type { MathSupport } from './math'

/** What the preview renders beyond plain Markdown, once loaded. */
interface PreviewExtras {
  math?: MathSupport
  diagrams?: Diagrams
  /** the alt text of a rendered diagram, in the reader's language */
  diagramLabel?: string
  /** a table preview of tab-separated text */
  tsv?: boolean
  /**
   * the Markdown's tokens, lexed off the page (`markdownSource` of the text, with the math
   * tokenizers when `math` is set; docs/spec/quality.md, Malformed files); without them
   * the text is parsed here
   */
  tokens?: Token[]
}
import { extensionOf } from './languages'
import { escapeMarkup } from '@gladoffice/platform/escape'

type PreviewKind = 'markdown' | 'html' | 'svg' | 'table'

export function previewKindFor(name: string): PreviewKind | null {
  const extension = extensionOf(name)
  if (extension === 'md' || extension === 'markdown') return 'markdown'
  if (extension === 'html' || extension === 'htm') return 'html'
  if (extension === 'svg') return 'svg'
  if (extension === 'csv' || extension === 'tsv') return 'table'
  return null
}

/**
 * A rendered diagram block becomes an image; one still rendering stays source, and so does
 * one refused for a remote load, noted in `found.remote`.
 */
function diagramRenderer(diagrams: Diagrams, label: string, found: { remote: boolean }) {
  return {
    renderer: {
      code({ text, lang }: { text: string; lang?: string }): string | false {
        const kind = lang?.trim() as DiagramLang
        if (!DIAGRAM_LANGS.includes(kind)) return false
        const diagram = diagrams.get(diagramKey({ lang: kind, source: text }))
        if (diagram && 'svg' in diagram)
          return `<p><img class="diagram" alt="${escapeMarkup(label)}" src="${svgDataUrl(diagram.svg)}"></p>\n`
        if (diagram && 'remote' in diagram) found.remote = true
        const note =
          diagram && 'error' in diagram
            ? `<p class="diagram-error">${escapeMarkup(diagram.error)}</p>`
            : ''
        return `${note}<pre><code class="language-${kind}">${escapeMarkup(text)}</code></pre>\n`
      },
    },
  }
}

const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

// Inline images (data:/blob:) still show; nothing leaves the page. KaTeX's fonts come as
// data URLs (math.ts): the preview is on the content origin.
const policy = `default-src 'none'; script-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; font-src data:`
// a link without its address (inert-html.ts) still looks like one, unless the page says otherwise
const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>:where(a[data-href]){color:LinkText;text-decoration:underline}</style>`
const markdownStyle =
  '<style>body{font:15px/1.6 system-ui,sans-serif;margin:16px;color:#242424;background:#fff}img{max-width:100%}pre{overflow:auto}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}</style>'

// YAML (---) or TOML (+++) front matter at the very top is metadata, not text.
const frontMatter = /^\uFEFF?(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1[ \t]*(\r?\n|$)/

/** The Markdown the preview renders: the text without its front matter. */
export const markdownSource = (text: string): string => text.replace(frontMatter, '')

/** the most rows a table preview shows (the editor holds the rest) */
const TABLE_PREVIEW_ROWS = 2000
/** the most cells it shows: a wide file stops sooner (1,000 columns: 100 rows) */
const TABLE_PREVIEW_CELLS = 100_000

/**
 * Rows of a CSV (commas, or semicolons when the first line has more of them) or TSV
 * (tabs): quoted fields may hold the delimiter, doubled quotes and line breaks.
 * Parsing stops after `limit` rows or `cellLimit` cells; the row that reaches the cell
 * limit is cut there.
 */
export function parseDelimited(
  text: string,
  tsv = false,
  limit = Infinity,
  cellLimit = Infinity,
): string[][] {
  // the first row's own separators: those in quoted fields are text
  const first = /^(?:"[^"]*"|[^"\r\n])*/.exec(text)![0].replace(/"[^"]*"/g, '')
  const delimiter = tsv
    ? '\t'
    : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)
      ? ';'
      : ','
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let cells = 0
  const push = () => {
    if (cells + row.length < cellLimit) row.push(field)
  }
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === delimiter) {
      push()
      field = ''
      // the row that reaches the cell limit ends the parse at once
      if (cells + row.length >= cellLimit) {
        rows.push(row)
        return rows
      }
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      push()
      rows.push(row)
      cells += row.length
      if (rows.length >= limit || cells >= cellLimit) return rows
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    push()
    rows.push(row)
  }
  return rows
}

function tableDocument(
  text: string,
  tsv: boolean,
  rowLimit = TABLE_PREVIEW_ROWS,
  cellLimit = TABLE_PREVIEW_CELLS,
): string {
  const rows = parseDelimited(text, tsv, rowLimit, cellLimit)
  const cells = (row: string[], tag: string) =>
    `<tr>${row.map((c) => `<${tag}>${escapeMarkup(c)}</${tag}>`).join('')}</tr>`
  const [first, ...body] = rows
  const table = first
    ? `<table><thead>${cells(first, 'th')}</thead><tbody>${body.map((r) => cells(r, 'td')).join('')}</tbody></table>`
    : ''
  const style =
    '<style>body{font:13px/1.4 system-ui,sans-serif;margin:0;color:#242424;background:#fff}table{border-collapse:collapse}th,td{border:1px solid #d0d0d0;padding:3px 8px;white-space:pre;text-align:left;vertical-align:top}th{position:sticky;top:0;background:#f3f3f3}</style>'
  return `<!doctype html><html><head>${head}${style}</head><body>${table}</body></html>`
}

/** A complete document for the preview frame's srcdoc, and whether remote content was left out. */
export function previewPage(
  kind: 'markdown' | 'html' | 'table',
  text: string,
  { math, diagrams, diagramLabel = 'Diagram', tsv = false, tokens }: PreviewExtras = {},
): InertHtml {
  if (kind === 'html') {
    const page = inertHtml(text, { wholeDocument: true, inertLinks: true })
    return { html: `<!doctype html>${head}${page.html}`, removed: page.removed }
  }
  if (kind === 'table') return { html: tableDocument(text, tsv), removed: false }
  const parser = math || diagrams ? new Marked() : marked
  if (math) parser.use(math.extension)
  const found = { remote: false }
  if (diagrams) parser.use(diagramRenderer(diagrams, diagramLabel, found))
  // KaTeX's MathML keeps the source formula in <annotation>, plain text; never
  // annotation-xml, which can carry HTML.
  const html = tokens ? parser.parser(tokens) : parser.parse(markdownSource(text), { async: false })
  const body = inertHtml(html, {
    addTags: ['semantics', 'annotation'],
    addAttr: ['encoding'],
    inertLinks: true,
  })
  const mathStyle = math ? `<style>${math.css}</style>` : ''
  return {
    html: `<!doctype html><html><head>${head}${markdownStyle}${mathStyle}</head><body>${body.html}</body></html>`,
    removed: body.removed || found.remote,
  }
}

/** A complete document for the preview frame's srcdoc. */
export const previewDocument = (...args: Parameters<typeof previewPage>): string =>
  previewPage(...args).html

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
  // a table prints every row: the preview's limits only keep the split preview light
  if (kind === 'table') return tableDocument(text, /\.tsv$/i.test(name), Infinity, Infinity)
  if (kind === 'markdown' || kind === 'html')
    return previewDocument(kind, text, { ...extras, tsv: /\.tsv$/i.test(name) })
  if (kind === 'svg')
    return printPage(name, `<img src="${svgImageUrl(text)}" style="max-width:100%">`)
  return textPrintDocument(name, text)
}

/** The text itself as a page to print (also a Markdown file whose preview hit a limit). */
export const textPrintDocument = (name: string, text: string): string =>
  printPage(name, `<pre>${escapeMarkup(text)}</pre>`)

const printPage = (name: string, body: string) =>
  `<!doctype html><html><head>${head}<title>${escapeMarkup(name)}</title>${textStyle}</head><body>${body}</body></html>`
