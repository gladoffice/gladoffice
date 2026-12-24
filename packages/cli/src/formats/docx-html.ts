// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Word document as HTML and Markdown for export and preview, and filling it from HTML (docx.ts).
import {
  hasHiddenText,
  keptLines,
  noteMarker,
  noteNumbering,
  noteRefHtml,
  type ExportNote,
} from '@gladoffice/docs-core/export-content'
import { CliError, EXIT, type Warning } from '../result'
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { OpenDocument } from './docx'
import { formulaLatexOf } from './formula-latex'

interface ExportHtml {
  html: string
  /** blocks the export could not carry, by kind */
  skipped: { images: number; fields: number }
  /** formulas whose LaTeX was not recoverable; emitted as their token text */
  formulasAsText: number
  notes: ExportNote[]
}

interface ExportHtmlOptions {
  /**
   * Reference marks: "html" writes linked superscripts, "markers" writes a plain
   * placeholder (noteMarker) that survives the HTML → Markdown step.
   */
  notes?: 'html' | 'markers'
  /** pictures as data: URLs (an HTML file); otherwise they are counted in skipped.images */
  images?: boolean
}

/**
 * The whole document as HTML for a human-facing export. The AI protocol's
 * serializer describes protected blocks (images, fields, formulas without
 * LaTeX) with "[Protected …]" notes meant for the model; here they become a
 * math node, a picture, the field's visible text, or nothing, and inline
 * <formula> tags take the markdown editor's math markup.
 */
export function documentHtml(doc: OpenDocument, opts: ExportHtmlOptions = {}): ExportHtml {
  const top = doc.editor.state.doc
  const parts: string[] = []
  const skipped = { images: 0, fields: 0 }
  let formulasAsText = 0
  const { footnotes: footnote, endnotes: endnote } = doc.side
  const numbering = noteNumbering(doc.editor.getJSON(), { footnote, endnote })
  const noteRef = (kind: string, id: string): string =>
    (opts.notes === 'markers' ? noteMarker : noteRefHtml)(numbering.label(kind, id))
  // a picture inside a paragraph (with its text, or a rule): a data: picture in an HTML
  // file, otherwise counted as dropped, as a picture of its own is
  const inlineImage = (attrs: Record<string, unknown>): string => {
    const picture = typeof attrs.dataUrl === 'string' ? attrs.dataUrl : ''
    if (attrs.rule) return ''
    if (!opts.images || !picture.startsWith('data:image/')) {
      skipped.images++
      return ''
    }
    const width = Number(attrs.widthPx) || 0
    const height = Number(attrs.heightPx) || 0
    // the picture's description (wp:docPr descr), as Word's Alt Text
    const alt = /<wp:docPr\b[^>]*\bdescr="([^"]*)"/.exec(String(attrs.xml ?? ''))?.[1] ?? ''
    return (
      `<img src="${escapeMarkup(picture)}" alt="${alt}"` +
      (width && height ? ` width="${Math.round(width)}" height="${Math.round(height)}"` : '') +
      '>'
    )
  }
  let runStart = -1
  const flush = (end: number) => {
    if (runStart >= 0)
      parts.push(
        doc.mods.protocol.serializeRangeToHtml(doc.editor, runStart, end, null, {
          noteRef: opts.notes ? noteRef : undefined,
          inlineImage,
          reader: true,
        }),
      )
    runStart = -1
  }
  top.forEach((node, _offset, index) => {
    if (node.type.name !== 'docProtected') {
      if (runStart < 0) runStart = index
      return
    }
    flush(index - 1)
    // pending tracked deletions are dropped, as serializeRangeToHtml drops them
    if (doc.mods.protocol.isTrackedDeleted(node)) return
    const formula = node.attrs.formulaDisplay as { tokens?: string[]; latex?: string } | null
    const picture = node.attrs.imageDataUrl as string | null
    if (formula?.latex || formula?.tokens?.length) {
      for (const each of doc.mods.equation.equationsOf(formula)) {
        const latex = formulaLatexOf(each)
        if (latex) {
          parts.push(`<div data-type="block-math" data-latex="${escapeMarkup(latex)}"></div>`)
        } else {
          formulasAsText++
          parts.push(`<p>${escapeMarkup((each.tokens ?? []).join(' '))}</p>`)
        }
      }
    } else if (node.attrs.blockType === 'image') {
      if (opts.images && picture?.startsWith('data:image/')) {
        const width = Number(node.attrs.imageWidthPx) || 0
        const height = Number(node.attrs.imageHeightPx) || 0
        const alt = String(node.attrs.previewText ?? '')
        parts.push(
          `<p><img src="${escapeMarkup(picture)}" alt="${escapeMarkup(alt)}"` +
            (width && height
              ? ` width="${Math.round(width)}" height="${Math.round(height)}"`
              : '') +
            '></p>',
        )
      } else skipped.images++
    } else {
      const preview = keptLines(node).join(' ')
      if (preview) parts.push(`<p>${escapeMarkup(preview)}</p>`)
      else skipped.fields++
    }
  })
  flush(top.childCount - 1)
  const html = parts
    .join('\n')
    // the protocol escapes & < > in formula text but not quotes, which would end the attribute
    .replace(
      /<formula>([\s\S]*?)<\/formula>/g,
      (_m, latex: string) =>
        `<span data-type="inline-math" data-latex="${latex.replace(/"/g, '&quot;')}"></span>`,
    )
  return { html, skipped, formulasAsText, notes: opts.notes ? numbering.list() : [] }
}

/** Says that an export left out text Word hides. */
export function warnHiddenText(doc: OpenDocument, warn: (warning: Warning) => void): void {
  if (hasHiddenText(doc.editor.getJSON()))
    warn({ code: 'formatting_dropped', message: 'hidden text is left out' })
}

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
  return nodes.length
}
