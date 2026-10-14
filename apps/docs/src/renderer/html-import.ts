// SPDX-License-Identifier: Apache-2.0
// HTML into a Word document through the Markdown import: `.html` files, HTML
// `w:altChunk` parts (docs/spec/docs-alt-chunks.md) and the AI's create_document
// (docs/spec/docs-shared-agent.md) share it.
import { encodeText } from '@gladoffice/platform'
import { htmlToMarkdown } from '@gladoffice/markdown-docx'
import {
  importMarkdownFile,
  type MarkdownDiagnostic,
  type MarkdownImportResult,
} from './markdown-files'

const ACTIVE = 'script,iframe,object,embed,form,input,button,video,audio,canvas,svg'
const REMOVED = `${ACTIVE},style,link`
const diagnostic = (code: string, severity: 'warning' | 'error'): MarkdownDiagnostic => ({
  code,
  path: 'doc',
  severity,
})

export interface HtmlImportOptions {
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
  const template = document.createElement('template')
  template.innerHTML = text
  const html = template.content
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
