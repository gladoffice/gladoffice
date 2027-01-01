// SPDX-License-Identifier: Apache-2.0
// HTML into a Word document: `.html` files through the Markdown import, HTML `w:altChunk`
// parts (docs/spec/docs-alt-chunks.md) and the AI's create_document
// (docs/spec/docs-shared-agent.md) with their colours.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { encodeText } from '@gladoffice/platform'
import { numberListItems } from '@gladoffice/docs-core/editor/list-starts'
import { MARKUP_LIMITS, assertHtmlNesting } from '@gladoffice/markdown-docx/off-thread'
import { buildBlankDocx, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { defaultPaper } from '@gladoffice/platform/region-settings'
import {
  importMarkdownFile,
  inlineImage,
  type MarkdownDiagnostic,
  type MarkdownImportResult,
} from './markdown-files'
import { FILE_TOO_COMPLEX, FILE_TOO_LARGE } from './markdown-metadata'
import { noteLook } from './html-look'
import { readPage } from './html-page'

const ACTIVE = 'script,iframe,object,embed,form,input,button,video,audio,canvas,svg'
const REMOVED = `${ACTIVE},style,link`
const FLATTENED = { 'html-subscript-superscript-flattened': 'sub,sup', 'html-term-flattened': 'dt' }
const diagnostic = (code: string, severity: 'warning' | 'error'): MarkdownDiagnostic => ({
  code,
  path: 'doc',
  severity,
})

interface HtmlImportOptions {
  /** Show merged table cells unmerged instead of refusing the page. */
  unmergeCells?: boolean
  /** Leave out what the page's own markup hides, for a file that is not saved back. */
  dropHidden?: boolean
}

/**
 * Detached parsing never mounts authored nodes, runs scripts or fetches resources.
 * Both ways to Word embed only `data:` pictures; any other picture becomes its
 * alternative text, so nothing is requested later either.
 */
function readHtml(
  text: string,
  options: HtmlImportOptions,
):
  | { ok: true; html: Document; diagnostics: MarkdownDiagnostic[] }
  | { ok: false; diagnostics: MarkdownDiagnostic[] } {
  // the Markdown limits (docs/spec/quality.md, Malformed files): Tiptap's HTML parse needs
  // a DOM, so it stays on the page, after a size check and an element count
  if (text.length > MARKUP_LIMITS.maxChars)
    return { ok: false, diagnostics: [diagnostic(FILE_TOO_LARGE, 'error')] }
  try {
    assertHtmlNesting(text)
  } catch {
    return { ok: false, diagnostics: [diagnostic(FILE_TOO_COMPLEX, 'error')] }
  }
  const html = new DOMParser().parseFromString(trustedHtml(text), 'text/html')
  if (html.querySelectorAll('*').length > MARKUP_LIMITS.maxHtmlElements)
    return { ok: false, diagnostics: [diagnostic(FILE_TOO_COMPLEX, 'error')] }
  const diagnostics: MarkdownDiagnostic[] = []
  if (options.dropHidden) {
    // only what the body holds: a body hidden whole waits for its script to show it
    const hidden = [
      ...html.body.querySelectorAll<HTMLElement>('template,noscript,[hidden],[style]'),
    ].filter((el) =>
      // the element's own `display` wins over the `hidden` attribute
      el.style.display
        ? el.style.display === 'none'
        : el.matches('template,noscript,[hidden]:not([hidden="until-found" i])'),
    )
    for (const element of hidden) element.remove()
  }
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
  for (const [code, selector] of Object.entries(FLATTENED)) {
    const texts = [...html.querySelectorAll(selector)].map(
      (el) => /\S*$/.exec(el.previousSibling?.textContent ?? '')![0] + el.textContent!.trim(),
    )
    if (texts.length) diagnostics.push({ ...diagnostic(code, 'warning'), path: texts.join(', ') })
  }
  splitAtNumbers(html.body)
  return { ok: true, html, diagnostics }
}

export async function importHtml(
  text: string,
  options: HtmlImportOptions = {},
): Promise<MarkdownImportResult> {
  const read = readHtml(text, options)
  if (!read.ok) return read
  const { html, diagnostics } = read
  const { htmlToMarkdown } = await import('@gladoffice/markdown-docx')
  const markdown = await htmlToMarkdown(html.body.innerHTML)
  const imported = await importMarkdownFile(encodeText(markdown, 'utf-8', false))
  if (!imported.ok) return imported
  readPage(html, imported.source)
  imported.source.warnings.push(...diagnostics)
  imported.diagnostics.push(...diagnostics)
  return imported
}

/** Markdown numbers only a list's first item: a list whose numbers jump becomes several. */
function splitAtNumbers(root: Element): void {
  numberListItems(root)
  for (const item of root.querySelectorAll<HTMLElement>('ol > li[data-glad-number]')) {
    const list = item.parentElement!
    const before = item.previousElementSibling as HTMLElement | null
    const number = Number(item.dataset.gladNumber)
    if (before && Number(before.dataset.gladNumber) + 1 === number) continue
    const rest = before ? (list.cloneNode() as Element) : list
    rest.setAttribute('start', String(number))
    if (rest === list) continue
    while (item.nextSibling) rest.append(item.nextSibling)
    rest.prepend(item)
    list.after(rest)
  }
}

/**
 * HTML that is not saved back as HTML goes to Word without the step through Markdown text, which
 * has no colours. Null when it cannot be imported.
 */
export async function htmlToDocxBytes(
  text: string,
  options: HtmlImportOptions = {},
): Promise<Uint8Array | null> {
  try {
    const read = readHtml(text, options)
    if (!read.ok) return null
    const { body } = read.html
    noteLook(body)
    const { htmlToDocument, mapDocToSaveBlocks } = await import('@gladoffice/markdown-docx')
    const document = await htmlToDocument(body.innerHTML)
    const blank = await parseDocx(await buildBlankDocx({ paperSize: defaultPaper() }))
    const mapping = await mapDocToSaveBlocks(document, blank, inlineImage, undefined, true)
    return await saveDocx(blank, mapping.blocks, mapping.options)
  } catch {
    return null
  }
}
