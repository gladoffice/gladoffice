// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Word document as HTML and Markdown for export and preview, and filling it from HTML (docx.ts).
import { romanNumeral } from '@gladoffice/artboard/utils/roman'
import type { NoteKind } from '@gladoffice/docs-core/ai/note-ops'
import { hasHiddenText, readerContent } from '@gladoffice/docs-core/export-content'
import type { JSONContent } from '@tiptap/core'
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
  /**
   * footnotes and endnotes in reference order (unreferenced ones last), labels as marked;
   * without those whose mark is deleted or hidden
   */
  notes: Array<{ kind: NoteKind; label: string; text: string }>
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

/** The Markdown placeholder of a note label; letters and digits only, so no converter escapes it. */
const noteMarker = (label: string): string => `GLADNOTE${label}Z`

/**
 * The whole document as HTML for a human-facing export. The AI protocol's
 * serializer describes protected blocks (images, fields, formulas without
 * LaTeX) with "[Protected …]" notes meant for the model; here they become a
 * math node, a picture, the field's visible text, or nothing, and inline
 * <formula> tags take the markdown editor's math markup. Footnotes are numbered
 * 1, 2, 3 and endnotes i, ii, iii, as Word numbers them by default.
 */
export function documentHtml(doc: OpenDocument, opts: ExportHtmlOptions = {}): ExportHtml {
  const top = doc.editor.state.doc
  const parts: string[] = []
  const skipped = { images: 0, fields: 0 }
  let formulasAsText = 0
  const labels = new Map<string, string>()
  const count: Record<NoteKind, number> = { footnote: 0, endnote: 0 }
  const noteRef = (kind: string, id: string): string => {
    const k: NoteKind = kind === 'endnote' ? 'endnote' : 'footnote'
    const key = `${k}:${id}`
    let label = labels.get(key)
    if (!label) {
      count[k]++
      label = k === 'endnote' ? romanNumeral(count[k]) : String(count[k])
      labels.set(key, label)
    }
    return opts.notes === 'markers'
      ? noteMarker(label)
      : `<sup id="ref-${label}"><a href="#note-${label}">${label}</a></sup>`
  }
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
      const preview = String(node.attrs.previewText ?? '')
        .replace(/\s+/g, ' ')
        .trim()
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
  // every note is exported: referenced ones in reference order, the rest after them, except
  // one whose mark stands in the document and was left out
  const notes: ExportHtml['notes'] = []
  if (opts.notes) {
    const json = doc.editor.getJSON()
    const shown = new Set(noteKeys(readerContent(json)))
    const leftOut = new Set(noteKeys(json).filter((key) => !shown.has(key)))
    for (const kind of ['footnote', 'endnote'] as const) {
      const list = kind === 'footnote' ? doc.side.footnotes : doc.side.endnotes
      const ordered = list
        .filter((note) => !leftOut.has(`${kind}:${note.id}`))
        .sort(
          (a, b) =>
            (labels.has(`${kind}:${a.id}`) ? 0 : 1) - (labels.has(`${kind}:${b.id}`) ? 0 : 1),
        )
      for (const note of ordered) {
        if (!labels.has(`${kind}:${note.id}`)) noteRef(kind, note.id)
        notes.push({ kind, label: labels.get(`${kind}:${note.id}`)!, text: note.text })
      }
    }
  }
  return { html, skipped, formulasAsText, notes }
}

/** The notes whose marks stand in the content, as `kind:id`. */
const noteKeys = (node: JSONContent): string[] =>
  node.type === 'docNoteRef'
    ? [`${node.attrs?.kind}:${node.attrs?.id}`]
    : (node.content ?? []).flatMap(noteKeys)

/** Says that an export left out text Word hides. */
export function warnHiddenText(doc: OpenDocument, warn: (warning: Warning) => void): void {
  if (hasHiddenText(doc.editor.getJSON()))
    warn({ code: 'formatting_dropped', message: 'hidden text is left out' })
}

/** The notes as GFM footnotes ([^1]), placeholders in the body replaced. */
export function notesMarkdown(markdown: string, notes: ExportHtml['notes']): string {
  let out = markdown
  for (const n of notes) out = out.split(noteMarker(n.label)).join(`[^${n.label}]`)
  if (notes.length === 0) return out
  const defs = notes.map((n) => `[^${n.label}]: ${n.text.replace(/\n/g, '\n    ')}`)
  return `${out.trimEnd()}\n\n${defs.join('\n')}\n`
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
