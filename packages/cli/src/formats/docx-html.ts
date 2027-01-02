// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Word document as HTML and Markdown for export and preview, and filling it from HTML (docx.ts).
import type { JSONContent } from '@tiptap/core'
import { COVER_END_HTML, coverPageEnd } from '@gladoffice/docs-core/book-export'
import { linkedHtml, exportContent, type ExportNote } from '@gladoffice/docs-core/export-content'
import { safeLinkHref } from '@gladoffice/docs-core/editor/link-actions'
import { withNumberedHeadings } from '@gladoffice/docs-core/numbered-headings'
import type { PmNode } from '@gladoffice/docs-core/editor/convert'
import type { FormulaDisplay } from '@gladoffice/docx-engine'
import { CliError, EXIT, type Warning } from '../result'
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { OpenDocument } from './docx'
import { listsAccess } from './docx-access'
import { formulaLatexOf } from './formula-latex'

interface ExportHtml {
  html: string
  /** blocks the export could not carry, by kind */
  skipped: { images: number; fields: number }
  /** formulas whose LaTeX was not recoverable; emitted as their token text */
  formulasAsText: number
  /** the notes, whose marks notesInHtml or notesMarkdown writes */
  notes: ExportNote[]
  /** hidden text was left out */
  hidden: boolean
}

/**
 * The whole document as HTML for a human-facing export. The AI protocol's
 * serializer describes protected blocks (images, fields, formulas without
 * LaTeX) with "[Protected …]" notes meant for the model; here they become a
 * math node, a picture, the field's visible text, or nothing, and inline
 * <formula> tags take the markdown editor's math markup.
 */
export function documentHtml(
  doc: OpenDocument,
  warn: (warning: Warning) => void,
  /** pictures as data: URLs (an HTML file); otherwise they are counted in skipped.images */
  opts: {
    images?: boolean
    /** `COVER_END_HTML` after the cover page (a book) */
    cover?: boolean
    /** for Markdown: Chinese list numbers as text */
    labelsAsText?: boolean
  } = {},
): ExportHtml {
  const source = doc.editor.getJSON()
  const exported = exportContent(
    source,
    { footnote: doc.side.footnotes, endnote: doc.side.endnotes },
    doc.parsed.blocks,
  )
  const { notes, hidden, leftOut } = exported
  const charts = source.content!.filter((n) => n.attrs?.chartDisplay && !leftOut.has(n)).length
  if (charts)
    warn({
      code: 'charts_as_text',
      message: `${charts} chart(s) are not drawn here: only the title of each is kept`,
    })
  const { numbering: defs, styles } = doc.parsed
  const document = withNumberedHeadings(exported.document, { defs, styles }, opts.labelsAsText)
  if (hidden) warnHiddenText(warn)
  const skipped = { images: 0, fields: 0 }
  let formulasAsText = 0
  const inlineImage = (attrs: Record<string, unknown>): string => {
    if (attrs.rule) return ''
    const picture = String(attrs.dataUrl ?? attrs.imageDataUrl ?? '')
    const own = attrs.alt as { text: string } | null | undefined
    const alt =
      /<wp:docPr\b[^>]*\bdescr="([^"]*)"/.exec(String(attrs.xml ?? ''))?.[1] ??
      escapeMarkup(own?.text ?? String(attrs.previewText ?? ''))
    if (!opts.images || !picture.startsWith('data:image/')) {
      skipped.images++
      const href = safeLinkHref(attrs.imageHref)
      return href ? linkedHtml(alt || escapeMarkup(href), href) : ''
    }
    const width = Number(attrs.widthPx ?? attrs.imageWidthPx)
    const height = Number(attrs.heightPx ?? attrs.imageHeightPx)
    const size =
      width && height ? ` width="${Math.round(width)}" height="${Math.round(height)}"` : ''
    return linkedHtml(`<img src="${escapeMarkup(picture)}" alt="${alt}"${size}>`, attrs.imageHref)
  }
  const block = ({ attrs = {} }: { attrs?: Record<string, unknown> }): string => {
    if (attrs.blockType === 'image') {
      const image = inlineImage(attrs)
      return image && `<p>${image}</p>`
    }
    return doc.mods.equation
      .equationsOf(attrs.formulaDisplay as FormulaDisplay)
      .map((each) => {
        const latex = formulaLatexOf(each)
        if (latex) return `<div data-type="block-math" data-latex="${escapeMarkup(latex)}"></div>`
        formulasAsText++
        return `<p>${escapeMarkup((each.tokens ?? []).join(' '))}</p>`
      })
      .join('\n')
  }
  const blocks = document.content!
  const shown = blocks.filter((node) => {
    const empty = node.attrs?.kept && !node.content
    if (empty) skipped.fields++
    return !empty
  })
  const coverEnd = opts.cover ? coverPageEnd(blocks, doc.parsed.blocks) : -1
  const onCover = new Set(blocks.slice(0, coverEnd + 1))
  const cover = shown.filter((node) => onCover.has(node))
  const write = (nodes: JSONContent[]) =>
    doc.mods.protocol.blocksToHtml(nodes as PmNode[], {
      inlineImage,
      block,
      styles,
      firstLine: (node) => doc.mods.paraUnits.firstLineEm(node, doc.parsed),
    })
  const html =
    `${cover.length ? write(cover) + COVER_END_HTML : ''}${write(shown.slice(cover.length))}`
      // the protocol escapes & < > in formula text but not quotes, which would end the attribute
      .replace(
        /<formula>([\s\S]*?)<\/formula>/g,
        (_m, latex: string) =>
          `<span data-type="inline-math" data-latex="${latex.replace(/"/g, '&quot;')}"></span>`,
      )
  return { html, skipped, formulasAsText, notes, hidden }
}

/** Says that an export left out text Word hides. */
export const warnHiddenText = (warn: (warning: Warning) => void): void =>
  warn({ code: 'formatting_dropped', message: 'hidden text is left out' })

/** Replaces the whole body with a restricted-HTML fragment (the create_document contract). */
export function fillFromHtml(
  doc: OpenDocument,
  html: string,
  warn: (warning: Warning) => void,
): number {
  const nodes = doc.mods.protocol.parseHtmlFragment(html, doc.numIds, (count) =>
    warn({
      code: 'formulas_as_text',
      message: `${count} formula(s) stay text: MathML without its LaTeX, or LaTeX no equation can be made from`,
      suggestion: 'write each as <formula>LaTeX</formula> to get a Word equation',
    }),
  )
  if (nodes.length === 0) {
    throw new CliError(EXIT.usage, 'no content could be parsed from the HTML', undefined, {
      reason: 'invalid_argument',
    })
  }
  const last = doc.editor.state.doc.childCount - 1
  doc.mods.protocol.replaceBlockRange(doc.editor, 0, last, nodes)
  doc.mods.listOps.settlePendingNumbers(doc.editor, listsAccess(doc))
  return nodes.length
}
