// SPDX-License-Identifier: Apache-2.0
// What an export hands to a reader (docs/spec/docs-export-lifecycle.md, What an export leaves
// out), shared by Docs and the CLI.
import type { Run, TableModel, TextboxDisplay } from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { runsToInline } from './editor/convert/to-pm-inline'
import { tableModelToPmNode } from './editor/convert/to-pm'
import { formatNoteNumber, type NoteKind } from './note-format'

interface ContentNode {
  type?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: ContentNode[]
}

/** Text Word hides (w:vanish, its style's included). */
const isHidden = (node: ContentNode): boolean =>
  !!node.marks?.some((mark) => mark.type === 'docTextStyle' && mark.attrs?.vanish)

const isDeleted = (node: ContentNode): boolean =>
  !!node.marks?.some((mark) => mark.type === 'del') ||
  ['blockRevision', 'rowRevision', 'cellRevision'].some(
    (key) => (node.attrs?.[key] as { kind?: string } | null | undefined)?.kind === 'del',
  ) ||
  (node.type === 'docTable' && !!node.content?.length && node.content.every(isDeleted))

const paragraph = (parts: ContentNode[][], attrs = {}): ContentNode => ({
  type: 'docParagraph',
  attrs,
  content: parts
    .filter((part) => part.length)
    .flatMap((part, i) => (i ? [{ type: 'text', text: ' ' }, ...part] : part)),
})

/** A nested table and a cell's text boxes, which the editor keeps whole, as paragraphs. */
function inParagraphs(node: ContentNode): ContentNode[] {
  if (node.type === 'docNestedTable')
    return (tableModelToPmNode(node.attrs?.model as TableModel).content ?? []).map((row) =>
      paragraph(
        (row.content ?? []).flatMap((cell) => childrenOf(cell).map((para) => para.content ?? [])),
        isDeleted(row) ? { blockRevision: { kind: 'del' } } : {},
      ),
    )
  if (node.type === 'docCellBoxes')
    return ((node.attrs?.boxes ?? []) as TextboxDisplay[]).flatMap((box) =>
      boxParas(box).map((para) => paragraph(para.map(runsToInline))),
    )
  return [node]
}

const childrenOf = (node: ContentNode): ContentNode[] => (node.content ?? []).flatMap(inParagraphs)

/** A box's paragraphs, a table row in it as one: the runs of each, a row's cells apart. */
const boxParas = (box: TextboxDisplay): Run[][][] =>
  box.paras.map((para) => [para.runs, ...(para.cells ?? []).flatMap((cell) => cell.paras)])

/**
 * The lines a reader sees in a block the editor keeps as it is (text boxes, captions, form
 * lines); a text box's come from its live model, which its edits change.
 */
export function keptLines({ attrs = {} }: ContentNode): string[] {
  // a picture's preview is its description
  if (attrs.blockType === 'image') return []
  const shown = (runs: Run[]) => runs.map((r) => (r.del || r.vanish ? '' : r.text)).join('')
  const boxes = (attrs.textboxes as TextboxDisplay[] | null) ?? []
  const beside =
    boxes.length && !attrs.diagramDisplay && !attrs.chartDisplay
      ? shown((attrs.strayRuns as Run[] | null) ?? [])
      : String(attrs.previewText ?? '')
  return [
    ...beside.split('\n'),
    ...boxes.flatMap(boxParas).map((para) => para.map(shown).join(' ')),
  ].flatMap((line) => line.replace(/\s+/g, ' ').trim() || [])
}

export const hasHiddenText = (node: ContentNode): boolean =>
  isHidden(node) || !!node.attrs?.hiddenText || childrenOf(node).some(hasHiddenText)

/**
 * The node's content as a reader gets it: without tracked deletions and hidden text, what a
 * table cell holds as paragraphs.
 */
export function readerContent<T extends ContentNode>(node: T): T {
  if (!node.content) return node
  return {
    ...node,
    content: childrenOf(node)
      .filter((child) => !isHidden(child) && !isDeleted(child))
      .map(readerContent),
  }
}

/** The document's notes, whose text stands outside its content. */
export type DocumentNotes = Partial<Record<NoteKind, { id: string; text: string }[]>>

/** The notes whose marks stand in the content, as `kind:id`. */
const noteKeys = (node: ContentNode): string[] =>
  node.type === 'docNoteRef'
    ? [`${node.attrs?.kind}:${node.attrs?.id}`]
    : childrenOf(node).flatMap(noteKeys)

/** The notes an export leaves out with their marks, as `kind:id`. */
function notesLeftOut(document: ContentNode): Set<string> {
  const shown = new Set(noteKeys(readerContent(document)))
  return new Set(noteKeys(document).filter((key) => !shown.has(key)))
}

export interface ExportNote {
  kind: NoteKind
  label: string
  text: string
}

/**
 * Numbers a document's notes for an export in the order of their marks: footnotes 1, 2, 3 and
 * endnotes i, ii, iii, as Word does by default. `list`, after the body is written, has every
 * note but those left out with their marks, last those whose mark the body does not show (it
 * stands in a block kept as it is).
 */
export function noteNumbering(document: ContentNode, notes: DocumentNotes = {}) {
  const labels = new Map<string, string>()
  const count: Record<NoteKind, number> = { footnote: 0, endnote: 0 }
  const label = (mark: unknown, id: unknown): string => {
    const kind: NoteKind = mark === 'endnote' ? 'endnote' : 'footnote'
    const key = `${kind}:${id}`
    if (!labels.has(key))
      labels.set(key, formatNoteNumber(kind === 'endnote' ? 'lowerRoman' : '', ++count[kind]))
    return labels.get(key)!
  }
  const list = (): ExportNote[] => {
    const leftOut = notesLeftOut(document)
    const marked = [...labels.keys()]
    return (['footnote', 'endnote'] as const).flatMap((kind) => {
      const place = (id: string) => marked.indexOf(`${kind}:${id}`) + 1 || marked.length + 1
      return (notes[kind] ?? [])
        .filter(({ id }) => !leftOut.has(`${kind}:${id}`))
        .sort((a, b) => place(a.id) - place(b.id))
        .map(({ id, text }) => ({ kind, label: label(kind, id), text }))
    })
  }
  return { label, list }
}

/** The Markdown placeholder of a note label; letters and digits only, so no converter escapes it. */
export const noteMarker = (label: string): string => `GLADNOTE${label}Z`
const NOTE_MARKER = /GLADNOTE([a-z\d]+)Z/g

/** The notes as GFM footnotes ([^1]), placeholders in the body replaced. */
export function notesMarkdown(markdown: string, notes: ExportNote[]): string {
  const body = markdown.replace(NOTE_MARKER, '[^$1]')
  if (notes.length === 0) return body
  const defs = notes.map((n) => `[^${n.label}]: ${n.text.replace(/\n/g, '\n    ')}`)
  return `${body.trimEnd()}\n\n${defs.join('\n')}\n`
}

export const noteRefHtml = (label: string): string =>
  `<sup id="ref-${label}"><a href="#note-${label}">${label}</a></sup>`

/** An HTML page with placeholders in its body: linked marks, and the notes at its end. */
export const withNotesHtml = (page: string, notes: ExportNote[]): string =>
  page
    .replace(NOTE_MARKER, (_marker, label: string) => noteRefHtml(label))
    .replace('</body>', () => `${notesHtml(notes)}\n</body>`)

/**
 * The notes as an HTML list after the body, each linked back to its reference mark
 * (`ref-<anchor>`), when the body has one; the anchor is the label unless labels can repeat.
 */
export function notesHtml(notes: { label?: string; anchor?: string; text: string }[]): string {
  if (notes.length === 0) return ''
  const items = notes.map(({ label = '', anchor = label, text }) => {
    const key = escapeMarkup(anchor)
    const back = label && `<a href="#ref-${key}">${escapeMarkup(label)}</a>. `
    return `<li id="note-${key}">${back}${escapeMarkup(text).replace(/\n/g, '<br>')}</li>`
  })
  return `\n<hr>\n<ol class="notes" style="list-style:none;padding-left:0">\n${items.join('\n')}\n</ol>`
}
