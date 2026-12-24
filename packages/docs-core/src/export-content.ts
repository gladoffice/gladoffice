// SPDX-License-Identifier: Apache-2.0
// What an export hands to a reader (docs/spec/docs-export-lifecycle.md, What an export leaves
// out), shared by Docs and the CLI.
import type { JSONContent } from '@tiptap/core'
import {
  bookmarkNamesOf,
  type Block,
  type FieldDisplay,
  type LeftOutText,
  type NoteInfo,
  type Run,
  type TableModel,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { runsToInline } from './editor/convert/to-pm-inline'
import { tableModelToPmNode } from './editor/convert/to-pm'
import { leftOutSplitter } from './editor/left-out'
import { formatNoteNumber, type NoteKind } from './note-format'

/** The document's notes, whose text stands outside its content. */
export type DocumentNotes = Partial<Record<NoteKind, Pick<NoteInfo, 'id' | 'text' | 'leftOut'>[]>>

/** A note an export lists; `label` is what its marks show. */
export type ExportNote = { kind: NoteKind; id: string; label: string; text: string }

/** Text or a note mark that Word hides (w:vanish, its style's included). */
const isHidden = ({ attrs, marks }: JSONContent): boolean =>
  !!attrs?.hidden || !!marks?.some((mark) => mark.type === 'docTextStyle' && mark.attrs?.vanish)

const isDeleted = (node: JSONContent): boolean =>
  !!node.marks?.some((mark) => mark.type === 'del') ||
  ['blockRevision', 'rowRevision', 'cellRevision'].some(
    (key) => node.attrs?.[key]?.kind === 'del',
  ) ||
  (node.type === 'docTable' && !!node.content?.length && node.content.every(isDeleted))

/** The parts of a line, a table row's cells for one, as one paragraph. */
const paragraph = (parts: JSONContent[][]): JSONContent => ({
  type: 'docParagraph',
  content: parts
    .filter((part) => part.length)
    .flatMap((part, i) => (i ? [{ type: 'text', text: ' ' }, ...part] : part)),
})

/** A box's paragraphs, a table row in it as one: the content of each, a row's cells apart. */
const boxLines = (box: TextboxDisplay): JSONContent[][][] =>
  box.paras.map((para) =>
    [para.runs, ...(para.cells ?? []).flatMap((cell) => cell.paras)].map(runsToInline),
  )

/**
 * The lines of a block the editor keeps as it is (text boxes, captions, form lines), from the
 * live model of a text box, caption or contents line, which its edits change.
 */
function keptLines({ attrs = {} }: JSONContent): JSONContent[][][] {
  const boxes = (attrs.textboxes as TextboxDisplay[] | null) ?? []
  const field = attrs.fieldDisplay as FieldDisplay | null | undefined
  const drawn = attrs.diagramDisplay || attrs.chartDisplay
  if (boxes.length && !drawn)
    return [[runsToInline((attrs.strayRuns as Run[] | null) ?? [])], ...boxes.flatMap(boxLines)]
  const typed = field?.deleted ? [] : [field?.num, field?.left, field?.right]
  const split = leftOutSplitter(attrs.leftOut)
  const marks: JSONContent[] = []
  const text = (field?.left === undefined || drawn ? [attrs.previewText] : typed)
    .flatMap((each) => (each ? [...split(String(each)), { text: ' ' }] : []))
    .map((part) => {
      if (part.before === undefined) return part.text
      return part.note ? (marks.push({ type: 'docNoteRef', attrs: part.note }), '\uFDD3') : ''
    })
    .join('')
  const lines = text.split('\n').map((line) => [
    line
      .replace(/\s+/g, ' ')
      .trim()
      .split(/(\uFDD3)/)
      .filter(Boolean)
      .flatMap((each) =>
        each === '\uFDD3' ? (marks.shift() ?? []) : { type: 'text', text: each },
      ),
  ])
  return [...lines, ...boxes.flatMap(boxLines)]
}

/**
 * The document as an export writes it, whatever the format: without tracked deletions and hidden
 * text, blocks the editor keeps whole as paragraphs (`attrs.kept`; pictures and equations stay
 * as they are), and with `notes` each note mark as text the format's own function below
 * replaces. `blocks`, the file's, have the bookmarks of tables and kept blocks; a block with
 * bookmarks that links lead to has their names as `attrs.targets`. `hidden`: hidden text was
 * left out.
 */
export function exportContent(document: JSONContent, notes?: DocumentNotes, blocks: Block[] = []) {
  let hidden = false
  const links = new Set<unknown>()
  const labels: Record<NoteKind, Map<string, string>> = { footnote: new Map(), endnote: new Map() }

  const visit = (node: JSONContent): JSONContent[] => {
    if (isDeleted(node)) return []
    if (isHidden(node)) {
      hidden = true
      return []
    }
    for (const mark of node.marks ?? []) if (mark.type === 'link') links.add(mark.attrs?.href)
    if (node.type === 'docNoteRef' && notes) {
      const kind: NoteKind = node.attrs?.kind === 'endnote' ? 'endnote' : 'footnote'
      const id = String(node.attrs?.id)
      // as Word numbers them by default
      const format = kind === 'endnote' ? 'lowerRoman' : undefined
      if (!labels[kind].has(id))
        labels[kind].set(id, formatNoteNumber(format, labels[kind].size + 1))
      return [noteMarker(labels[kind].get(id)!)]
    }
    if (node.type === 'docNestedTable')
      return (tableModelToPmNode(node.attrs?.model as TableModel) as JSONContent)
        .content!.flatMap(visit)
        .map((row) =>
          paragraph(
            row.content!.flatMap((cell) => cell.content!.map((each) => each.content ?? [])),
          ),
        )
    if (node.type === 'docCellBoxes')
      return (node.attrs!.boxes as TextboxDisplay[]).flatMap(boxLines).map(line)
    if (node.type === 'docProtected' && node.attrs?.blockType !== 'image' && !isEquation(node)) {
      hidden ||= hasHidden(node.attrs?.leftOut)
      const lines = keptLines(node).map(line).filter(showsText)
      const attrs = { kept: true, docxIndex: node.attrs?.docxIndex }
      return (lines.length ? lines : [{ type: 'docParagraph' }]).map((each) => ({ ...each, attrs }))
    }
    return [node.content ? { ...node, content: node.content.flatMap(visit) } : node]
  }
  const line = (parts: JSONContent[][]) => paragraph(parts.map((part) => part.flatMap(visit)))

  const content = (document.content ?? []).flatMap((node) =>
    // a paragraph deleted as a whole leaves no empty one behind
    TEXT_BLOCKS.has(node.type!) && node.content?.length && node.content.every(isDeleted)
      ? []
      : visit(node),
  )
  if (links.size) setTargets(content, links, blocks)
  const listed = (['footnote', 'endnote'] as const).flatMap((kind) =>
    [...labels[kind]].flatMap(([id, label]): ExportNote[] => {
      const note = notes![kind]?.find((each) => each.id === id)
      if (!note) return []
      hidden ||= hasHidden(note.leftOut)
      const shown = leftOutSplitter(note.leftOut)(note.text)
      const text = shown.map((part) => (part.before === undefined ? part.text : '')).join('')
      return [{ kind, id, label, text: text.trim() }]
    }),
  )
  return { document: { ...document, content }, notes: listed, hidden }
}

const TEXT_BLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])

const isEquation = (node: JSONContent) =>
  !!node.attrs?.formulaDisplay?.latex || !!node.attrs?.formulaDisplay?.tokens?.length

const hasHidden = (pieces: unknown) =>
  !!(pieces as LeftOutText[] | null)?.some((piece) => piece.hidden)

const showsText = ({ content }: JSONContent) =>
  !!content?.some((node) =>
    node.type === 'text' ? /\S/.test(node.text!) : node.type !== 'hardBreak',
  )

function setTargets(content: JSONContent[], links: Set<unknown>, blocks: Block[]) {
  const sources = new Map(blocks.map((block) => [block.docxIndex, block.originalXml]))
  let waiting: string[] = []
  for (const node of content) {
    const attrs = node.attrs ?? {}
    const outside = attrs.kept || !TEXT_BLOCKS.has(node.type!)
    const { bookmarks, hiddenBookmarks } = outside
      ? bookmarkNamesOf(sources.get(attrs.docxIndex) ?? '')
      : attrs
    const names = [...(bookmarks ?? []), ...(hiddenBookmarks ?? [])]
    waiting.push(...names.filter((name) => links.delete(`#${name}`)))
    // a bookmark that stands between blocks belongs to the next one
    if (!waiting.length || (attrs.kept && !node.content)) continue
    node.attrs = { ...attrs, targets: waiting }
    waiting = []
  }
}

/**
 * A note mark until its format writes it: a link, which no address before it takes for its own;
 * code and table cells have its text alone. Text outside Latin-1 would make the Markdown reader
 * four times slower.
 */
const noteMarker = (label: string): JSONContent => ({
  type: 'text',
  text: `·GLADNOTE${label}Z·`,
  marks: [{ type: 'link', attrs: { href: `#gladnote-${label}` } }],
})
const NOTE_MARKER =
  /(?:\[|<a [^>]*href="#gladnote-[^>]*>)·GLADNOTE([a-z\d]+)Z·(?:\]\(#gladnote-\w+\)|<\/a>)|·GLADNOTE([a-z\d]+)Z·/g

/** The notes of a plain text: `[1]`, and the list after the text. */
export function notesText(text: string, notes: ExportNote[]): string {
  const list = notes.map((note) => `[${note.label}] ${note.text}\n`)
  return text.replace(NOTE_MARKER, '[$1$2]') + (list.length ? '\n' : '') + list.join('')
}

/** The notes as GFM footnotes ([^1]). */
export function notesMarkdown(markdown: string, notes: ExportNote[]): string {
  const body = markdown.replace(NOTE_MARKER, '[^$1$2]')
  if (notes.length === 0) return body
  // a note is plain text; a _ inside a word (an address) is no emphasis
  const plain = (text: string) =>
    text.replace(/[\\`*[\]<]|(?<![a-z\d])_|_(?![a-z\d])/gi, '\\$&').replace(/\n/g, '\n    ')
  const defs = notes.map((n) => `[^${n.label}]: ${plain(n.text)}`)
  return `${body.trimEnd()}\n\n${defs.join('\n')}\n`
}

/** The notes of an HTML page or fragment, linked both ways with their marks. */
export function notesInHtml(html: string, notes: ExportNote[]): string {
  const waiting = new Set(notes.map((note) => note.label))
  const listed = new Set(waiting)
  const body = html.replace(NOTE_MARKER, (_marker, linked?: string, bare?: string) => {
    const label = (linked ?? bare)!
    const id = waiting.delete(label) ? ` id="ref-${label}"` : ''
    return `<sup${id}>${listed.has(label) ? `<a href="#note-${label}">${label}</a>` : label}</sup>`
  })
  const end = body.lastIndexOf('</body>')
  const at = end < 0 ? body.length : end
  return body.slice(0, at) + notesHtml(notes) + body.slice(at)
}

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
