// SPDX-License-Identifier: Apache-2.0
// HTML into a Word document through the Markdown import: `.html` files, HTML
// `w:altChunk` parts (docs/spec/docs-alt-chunks.md) and the AI's create_document
// (docs/spec/docs-shared-agent.md) share it.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { encodeText } from '@gladoffice/platform'
import { MARKUP_LIMITS, assertHtmlNesting } from '@gladoffice/markdown-docx/off-thread'
import {
  importMarkdownFile,
  type MarkdownDiagnostic,
  type MarkdownImportResult,
} from './markdown-files'
import { FILE_TOO_COMPLEX, FILE_TOO_LARGE } from './markdown-metadata'

const ACTIVE = 'script,iframe,object,embed,form,input,button,video,audio,canvas,svg'
const REMOVED = `${ACTIVE},style,link`
const diagnostic = (code: string, severity: 'warning' | 'error'): MarkdownDiagnostic => ({
  code,
  path: 'doc',
  severity,
})

interface HtmlImportOptions {
  /** Show merged table cells unmerged instead of refusing the page. */
  unmergeCells?: boolean
}

/**
 * Detached parsing never mounts authored nodes, runs scripts or fetches resources.
 * The Markdown import embeds only `data:` pictures; any other picture becomes its
 * alternative text, so nothing is requested later either.
 */
export async function importHtml(
  text: string,
  options: HtmlImportOptions = {},
): Promise<MarkdownImportResult> {
  // the Markdown limits (docs/spec/quality.md, Malformed files): Tiptap's HTML parse needs
  // a DOM, so it stays on the page, after a size check and an element count
  if (text.length > MARKUP_LIMITS.maxChars)
    return { ok: false, diagnostics: [diagnostic(FILE_TOO_LARGE, 'error')] }
  try {
    assertHtmlNesting(text)
  } catch {
    return { ok: false, diagnostics: [diagnostic(FILE_TOO_COMPLEX, 'error')] }
  }
  const template = document.createElement('template')
  template.innerHTML = trustedHtml(text)
  const html = template.content
  if (html.querySelectorAll('*').length > MARKUP_LIMITS.maxHtmlElements)
    return { ok: false, diagnostics: [diagnostic(FILE_TOO_COMPLEX, 'error')] }
  const diagnostics: MarkdownDiagnostic[] = []
  const merged = [...html.querySelectorAll('[colspan],[rowspan]')].filter(
    (node) =>
      Number(node.getAttribute('colspan') ?? 1) > 1 ||
      Number(node.getAttribute('rowspan') ?? 1) > 1,
  )
  if (merged.length && !options.unmergeCells)
    return { ok: false, diagnostics: [diagnostic('html-merged-table', 'error')] }
  for (const cell of merged) {
    cell.removeAttribute('colspan')
    cell.removeAttribute('rowspan')
  }
  diagnostics.push(diagnostic('html-semantic-normalization', 'warning'))
  if (html.querySelector('style,link[rel="stylesheet"],[style],[class]'))
    diagnostics.push(diagnostic('html-styling-normalized', 'warning'))
  if (html.querySelector(ACTIVE))
    diagnostics.push(diagnostic('html-active-content-removed', 'warning'))
  if (html.querySelector('img')) diagnostics.push(diagnostic('html-image-reference', 'warning'))
  for (const element of html.querySelectorAll(REMOVED)) element.remove()
  const { htmlToMarkdown } = await import('@gladoffice/markdown-docx')
  const markdown = await htmlToMarkdown(template.innerHTML)
  const imported = await importMarkdownFile(encodeText(markdown, 'utf-8', false))
  if (!imported.ok) return imported
  imported.source.warnings.push(...diagnostics)
  imported.diagnostics.push(...diagnostics)
  return imported
}

/** The converted Word bytes, or null when the HTML cannot be imported. */
export async function htmlToDocxBytes(
  text: string,
  options: HtmlImportOptions = {},
): Promise<Uint8Array | null> {
  try {
    const imported = await importHtml(text, options)
    return imported.ok ? imported.docxBytes : null
  } catch {
    return null
  }
}
