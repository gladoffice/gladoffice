// SPDX-License-Identifier: Apache-2.0
// What an export hands to a reader (docs/spec/docs-export-lifecycle.md, What an export leaves
// out), shared by Docs and the CLI.
import type {
  FieldDisplay,
  NoteInfo,
  Run,
  TableModel,
  TextboxDisplay,
} from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { runsToInline } from './editor/convert/to-pm-inline'
import { tableModelToPmNode } from './editor/convert/to-pm'
import { leftOutSplitter } from './editor/left-out'
import { formatNoteNumber, type NoteKind } from './note-format'

interface ContentNode {
  type?: string
  attrs?: Record<string, unknown> & { leftOut?: { hidden: boolean }[] | null }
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
 * lines), from the live model of a text box, caption or contents line, which its edits change.
 */
export function keptLines({ attrs = {} }: ContentNode): string[] {
  // a picture's preview is its description
  if (attrs.blockType === 'image') return []
  // a note's mark here is a bare number, whose note no list has
  const shown = (runs: Run[]) =>
    runs.map((r) => (r.del || r.vanish || r.noteRef ? '' : r.text)).join('')
  const boxes = (attrs.textboxes as TextboxDisplay[] | null) ?? []
  const field = attrs.fieldDisplay as FieldDisplay | null | undefined
  const drawn = attrs.diagramDisplay || attrs.chartDisplay
  const typed = field?.deleted ? [] : [field?.num, field?.left, field?.right]
  const split = leftOutSplitter(attrs.leftOut)
  const beside =
    boxes.length && !drawn
      ? shown((attrs.strayRuns as Run[] | null) ?? [])
      : (field?.left === undefined || drawn ? [attrs.previewText] : typed)
          .flatMap((text) => [...split(String(text ?? '')), { text: ' ' }])
          .map((part) => (part.before === undefined ? part.text : ''))
          .join('')
  return [
    ...beside.split('\n'),
    ...boxes.flatMap(boxParas).map((para) => para.map(shown).join(' ')),
  ].flatMap((line) => line.replace(/\s+/g, ' ').trim() || [])
}

export const hasHiddenText = (node: ContentNode): boolean =>
  isHidden(node) ||
  !!node.attrs?.leftOut?.some((piece) => piece.hidden) ||
  childrenOf(node).some(hasHiddenText)

/** The node's content as a reader gets it: without tracked deletions and hidden text. */
export function readerContent<T extends ContentNode>(node: T): T {
  if (!node.content) return node
  return {
    ...node,
    content: childrenOf(node)
      .filter((child) => !isHidden(child) && !isDeleted(child))
      .map(readerContent),
  }
}

type DocumentNote = Pick<NoteInfo, 'id' | 'text' | 'leftOut'>

/** The document's notes, whose text stands outside its content. */
export type DocumentNotes = Partial<Record<NoteKind, DocumentNote[]>>

const shownText = (text: string, leftOut: unknown): string =>
  leftOutSplitter(leftOut)(text)
    .map((part) => (part.before === undefined ? part.text : ''))
    .join('')

/** A note's text without its hidden and moved-away pieces. */
export const noteText = ({ text, leftOut }: DocumentNote): string => shownText(text, leftOut)

export type ExportNote = { label: string; text: string }

/**
 * Numbers a document's notes for an export in the order of their marks: footnotes 1, 2, 3 and
 * endnotes i, ii, iii, as Word does by default. `list` has, after the body is written, the
 * notes whose marks it shows.
 */
export function noteNumbering(notes: DocumentNotes = {}) {
  const labels = new Map<string, string>()
  const count: Record<NoteKind, number> = { footnote: 0, endnote: 0 }
  const label = (mark: unknown, id: unknown): string => {
    const kind: NoteKind = mark === 'endnote' ? 'endnote' : 'footnote'
    const key = `${kind}:${id}`
    if (!labels.has(key))
      labels.set(key, formatNoteNumber(kind === 'endnote' ? 'lowerRoman' : '', ++count[kind]))
    return labels.get(key)!
  }
  const list = (): ExportNote[] =>
    (['footnote', 'endnote'] as const).flatMap((kind) => {
      const texts = new Map(notes[kind]?.map((note) => [`${kind}:${note.id}`, noteText(note)]))
      return [...labels].flatMap(([key, label]) =>
        texts.has(key) ? { label, text: texts.get(key)! } : [],
      )
    })
  return { label, list }
}

/**
 * The Markdown placeholder of a note label, which no converter escapes. Bold text ends only
 * before punctuation; a mark outside Latin-1 makes the Markdown reader four times slower.
 */
export const noteMarker = (label: string): string => `·GLADNOTE${label}Z·`
const NOTE_MARKER = /·GLADNOTE([a-z\d]+)Z·/g

/** The notes as GFM footnotes ([^1]), placeholders in the body replaced. */
export function notesMarkdown(markdown: string, notes: ExportNote[]): string {
  const body = markdown.replace(NOTE_MARKER, '[^$1]')
  if (notes.length === 0) return body
  // a note is plain text; a _ inside a word (an address) is no emphasis
  const plain = (text: string) =>
    text.replace(/[\\`*[\]<]|(?<![a-z\d])_|_(?![a-z\d])/gi, '\\$&').replace(/\n/g, '\n    ')
  const defs = notes.map((n) => `[^${n.label}]: ${plain(n.text)}`)
  return `${body.trimEnd()}\n\n${defs.join('\n')}\n`
}

export const noteRefHtml = (label: string): string =>
  `<sup id="ref-${label}"><a href="#note-${label}">${label}</a></sup>`

/**
 * The notes as an HTML list after the body, each linked back to its reference mark
 * (`ref-<anchor>`); the anchor is the label unless labels can repeat.
 */
export function notesHtml(notes: { label: string; anchor?: string; text: string }[]): string {
  if (notes.length === 0) return ''
  const items = notes.map(({ label, anchor = label, text }) => {
    const key = escapeMarkup(anchor)
    return (
      `<li id="note-${key}"><a href="#ref-${key}">${escapeMarkup(label)}</a>. ` +
      `${escapeMarkup(text).replace(/\n/g, '<br>')}</li>`
    )
  })
  return `\n<hr>\n<ol class="notes" style="list-style:none;padding-left:0">\n${items.join('\n')}\n</ol>`
}
