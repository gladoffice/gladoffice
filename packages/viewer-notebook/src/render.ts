// SPDX-License-Identifier: Apache-2.0
/**
 * A notebook as HTML (docs/spec/viewers.md, Notebook), for the viewer and for Save As HTML:
 * Markdown cells through marked and DOMPurify, code highlighted, and the outputs: streams
 * and errors with their ANSI colours, PNG, JPEG and SVG pictures (always as `<img>`, so an
 * SVG's script never runs), HTML sanitized (in the viewer inside a sandboxed frame),
 * Markdown, LaTeX as source and plain text. JavaScript and widget outputs are never run:
 * their plain-text form shows, if they have one.
 */
import { escapeMarkup } from '@gladoffice/platform/escape'
import { toBase64 } from '@gladoffice/platform/base64'
import { ansiHtml } from './ansi'
import { highlighter } from './highlight'
import type { Cell, MimeBundle, Notebook, Output } from './nbformat'

export interface Tools {
  markdown(text: string, attachments?: Record<string, MimeBundle>): Promise<string>
  highlight(code: string): string
  sanitize(html: string): Promise<string>
  /** an HTML output as the page of a frame that runs no script and loads nothing */
  framed(html: string, css: string): Promise<{ page: string; clean: string }>
  /** the text of an HTML fragment */
  htmlText(html: string): string
}

/** an attachment's name as Jupyter stores it; one with a stray % stays as written */
function decodedName(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

/** marked, DOMPurify and the highlighter for the notebook's language */
export async function loadTools(language: string): Promise<Tools> {
  // the email viewer's sanitizer comes with marked (docs/spec/viewers.md, Budgets)
  const [{ Marked }, highlight, { bodyDocument, htmlText, sanitizeHtml }] = await Promise.all([
    import('marked'),
    highlighter(language),
    import('@gladoffice/viewer-email/sanitize'),
  ])
  const marked = new Marked({ gfm: true, async: false })
  const sanitize = (html: string) => sanitizeHtml(html, [], { whole: false })
  return {
    highlight,
    sanitize,
    htmlText,
    async framed(html, css) {
      const clean = await sanitizeHtml(html)
      return { clean, page: bodyDocument(clean, css) }
    },
    markdown(text, attachments = {}) {
      // pictures the cell carries (`attachment:name`) become data URLs
      const source = text.replace(/\(attachment:([^)\s]+)/g, (match, name: string) => {
        const bundle = attachments[decodedName(name)] ?? {}
        const mime = Object.keys(bundle).find((m) => /^image\/(png|jpeg|gif)$/.test(m))
        return mime ? `(data:${mime};base64,${bundle[mime]!.replace(/\s/g, '')}` : match
      })
      return sanitize(marked.parse(source) as string)
    },
  }
}

type Mode = 'view' | 'export'

const BASE64 = /^[A-Za-z0-9+/=\s]*$/

/** the HTML output frame's page: the notebook's own look, the same in both themes */
const FRAME_CSS =
  'html{background:#fff;color:#1f1f1f}body{margin:8px;font:13px/1.45 system-ui,sans-serif}' +
  'table{border-collapse:collapse}th,td{padding:4px 8px;border-bottom:1px solid #ddd;text-align:right}' +
  'img{max-width:100%}'

/** a rough height for an HTML output's frame, which cannot measure its sandboxed page */
function frameHeight(html: string): number {
  const lines = (html.match(/<(tr|br|p|li|h[1-6]|div)\b/gi) ?? []).length
  return Math.min(480, Math.max(48, 26 * (lines + 1)))
}

async function dataHtml(
  data: MimeBundle,
  tools: Tools,
  mode: Mode,
  frameTitle: string,
): Promise<string> {
  for (const mime of ['image/png', 'image/jpeg', 'image/gif'])
    if (data[mime] !== undefined && BASE64.test(data[mime]))
      return `<img class="nb-picture" alt="" src="data:${mime};base64,${data[mime].replace(/\s/g, '')}">`
  if (data['image/svg+xml'] !== undefined)
    return `<img class="nb-picture" alt="" src="data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(data['image/svg+xml']))}">`
  if (data['text/html'] !== undefined) {
    if (mode === 'export')
      return `<div class="nb-html">${await tools.sanitize(data['text/html'])}</div>`
    const { clean, page } = await tools.framed(data['text/html'], FRAME_CSS)
    // the view frames the page on the content origin (NotebookView.svelte; architecture.md,
    // Outside content); until then the frame has no address and shows nothing
    return (
      `<iframe class="nb-html" title="${escapeMarkup(frameTitle)}" sandbox=""` +
      ` referrerpolicy="no-referrer" style="height:${frameHeight(clean)}px"` +
      ` data-nb-page="${escapeMarkup(page)}"></iframe>`
    )
  }
  if (data['text/markdown'] !== undefined)
    return `<div class="nb-markdown">${await tools.markdown(data['text/markdown'])}</div>`
  if (data['text/latex'] !== undefined)
    return `<pre class="nb-text">${escapeMarkup(data['text/latex'])}</pre>`
  if (data['text/plain'] !== undefined)
    return `<pre class="nb-text">${ansiHtml(data['text/plain'])}</pre>`
  return ''
}

async function outputHtml(
  output: Output,
  tools: Tools,
  mode: Mode,
  frameTitle: string,
): Promise<string> {
  if (output.type === 'stream')
    return `<pre class="nb-text nb-stream${output.name === 'stderr' ? ' nb-stderr' : ''}">${ansiHtml(output.text)}</pre>`
  if (output.type === 'error') {
    const text = output.traceback.length
      ? output.traceback.join('\n')
      : `${output.ename}: ${output.evalue}`
    return `<pre class="nb-text nb-error">${ansiHtml(text)}</pre>`
  }
  const body = await dataHtml(output.data, tools, mode, frameTitle)
  if (!body) return ''
  const prompt = output.executionCount !== null ? `Out[${output.executionCount}]:` : ''
  return `<div class="nb-result"><span class="nb-prompt">${prompt}</span><div class="nb-output">${body}</div></div>`
}

async function cellHtml(cell: Cell, tools: Tools, mode: Mode, frameTitle: string): Promise<string> {
  if (cell.type === 'markdown')
    return `<div class="nb-cell nb-markdown">${await tools.markdown(cell.source, cell.attachments)}</div>`
  if (cell.type === 'raw') return `<pre class="nb-cell nb-raw">${escapeMarkup(cell.source)}</pre>`
  const outputs = await Promise.all(cell.outputs.map((o) => outputHtml(o, tools, mode, frameTitle)))
  return (
    `<div class="nb-cell nb-code" data-execution-count="${cell.executionCount ?? ''}">` +
    `<div class="nb-input"><span class="nb-prompt">In [${cell.executionCount ?? ' '}]:</span>` +
    `<pre class="nb-source"><code>${tools.highlight(cell.source)}</code></pre></div>` +
    (outputs.some(Boolean) ? `<div class="nb-outputs">${outputs.join('')}</div>` : '') +
    '</div>'
  )
}

/** the cells as HTML, in order */
export async function cellsHtml(
  notebook: Notebook,
  tools: Tools,
  mode: Mode,
  frameTitle = 'HTML output',
): Promise<string> {
  const cells = await Promise.all(
    notebook.cells.map((cell) => cellHtml(cell, tools, mode, frameTitle)),
  )
  return cells.join('\n')
}

/** the plain text of rendered Markdown, for the PDF */
export const markdownText = async (tools: Tools, text: string) =>
  tools.htmlText(await tools.markdown(text))

/** the exported page's own look: document content, fixed colours */
const PAGE_CSS = `
body{margin:0;background:#fff;color:#1f1f1f;font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:960px;margin:0 auto;padding:24px 16px}
.nb-cell{margin:0 0 16px}
.nb-input,.nb-result{display:grid;grid-template-columns:80px minmax(0,1fr);gap:8px}
.nb-prompt{color:#5b6b7f;font:12px/1.6 ui-monospace,monospace;text-align:right;padding-top:8px}
.nb-source{margin:0;padding:8px 12px;background:#f6f8fa;border:1px solid #e1e4e8;border-radius:6px;overflow:auto}
pre,code{font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.nb-outputs{margin-top:4px}
.nb-outputs>pre{margin:4px 0 0 88px}
.nb-text{margin:0;padding:4px 0;white-space:pre-wrap;overflow-wrap:anywhere}
.nb-stderr{background:#fff5f5}
.nb-error{background:#fff5f5;padding:8px}
.nb-picture{max-width:100%;height:auto}
.nb-html{overflow:auto}
.nb-html table{border-collapse:collapse}.nb-html th,.nb-html td{padding:4px 8px;border-bottom:1px solid #ddd}
.nb-raw{white-space:pre-wrap}
.nb-markdown img{max-width:100%}
.tok-keyword{color:#8250df}.tok-string,.tok-string2{color:#0a7d33}.tok-comment{color:#6e7781;font-style:italic}
.tok-number,.tok-bool,.tok-atom{color:#b35900}.tok-definition,.tok-function{color:#0550ae}
.tok-typeName,.tok-className{color:#cf222e}.tok-meta{color:#953800}
.ansi-black{color:#3e424d}.ansi-red{color:#c4231a}.ansi-green{color:#00804a}.ansi-yellow{color:#8a6100}
.ansi-blue{color:#1f5fbf}.ansi-magenta{color:#a1309f}.ansi-cyan{color:#00798a}.ansi-white{color:#6e7781}
.ansi-bg-red{background:#ffe3e0}.ansi-bg-green{background:#dcf5e5}.ansi-bg-yellow{background:#fff2c2}
.ansi-bg-blue{background:#e0ecff}.ansi-bg-magenta{background:#f6e0f5}.ansi-bg-cyan{background:#dcf3f6}
.ansi-bold{font-weight:700}
@media (max-width:600px){.nb-input,.nb-result{grid-template-columns:1fr}.nb-prompt{text-align:left}.nb-outputs>pre{margin-left:0}}
`

/** Save As HTML: one self-contained page; its policy loads nothing from outside and runs no script */
export async function notebookPage(
  notebook: Notebook,
  title: string,
  tools: Tools,
): Promise<string> {
  const policy =
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'"
  return (
    '<!doctype html>\n<html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${escapeMarkup(title)}</title><style>${PAGE_CSS}</style></head>\n<body><main class="nb">\n` +
    (await cellsHtml(notebook, tools, 'export')) +
    '\n</main></body></html>\n'
  )
}
