// SPDX-License-Identifier: Apache-2.0
// What an export hands to a reader (docs/spec/docs-export-lifecycle.md, What an export leaves
// out), shared by Docs and the CLI.
import type { JSONContent } from '@tiptap/core'
import {
  bookmarkNamesOf,
  type Block,
  type ChartDisplay,
  type FieldDisplay,
  type LeftOutText,
  type NoteInfo,
  type Run,
  type NoteRun,
  type TableModel,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { safeLinkHref } from './editor/link-actions'
import { escapeLineStarts, writtenAddress } from '@gladoffice/markdown-docx/line-starts'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { runsToInline } from './editor/convert/to-pm-inline'
import { tableModelToPmNode } from './editor/convert/to-pm'
import { joinDeletedMarks } from './editor/revision-fields'
import { leftOutSplitter } from './editor/left-out'
import { formatNoteNumber, type NoteKind } from './note-format'

/** The document's notes, whose text stands outside its content. */
export type DocumentNotes = Partial<Record<NoteKind, NoteInfo[]>>

/**
 * A note an export lists; `label` is what its marks show. File > Export shows the page's instead:
 * `num`, the number its first mark has there, or its own `mark`.
 */
export interface ExportNote {
  kind: NoteKind
  id: string
  label: string
  text: string
  richParas?: NoteInfo['richParas']
  num?: number
  mark?: string
}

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
  const stray = [runsToInline((attrs.strayRuns as Run[] | null) ?? [])]
  const chart = attrs.chartDisplay as ChartDisplay | null | undefined
  if (boxes.length && !chart && !attrs.diagramDisplay) return [stray, ...boxes.flatMap(boxLines)]
  const typed = field?.deleted ? [] : [field?.num, field?.left, field?.right]
  const split = leftOutSplitter(attrs.leftOut)
  const marks: JSONContent[] = []
  const preview = attrs.diagramDisplay || (field?.left === undefined && !chart)
  const text = (preview ? [attrs.previewText] : typed)
    .flatMap((each, i) =>
      each == null ? [] : [...split(String(each), each !== field?.num || i > 0), { text: ' ' }],
    )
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
  if (chart) {
    const title = [[{ type: 'text', text: chart.title ?? '' }]]
    lines.splice(field?.beforeDrawing ? lines.length : 0, 0, title)
    lines.push(stray)
  }
  return [...lines, ...boxes.flatMap(boxLines)]
}

/**
 * The document as an export writes it, whatever the format: without tracked deletions and hidden
 * text, blocks the editor keeps whole as paragraphs (`attrs.kept`; pictures and equations stay
 * as they are), and with `notes` each note mark with its `label`. `blocks`,
 * the file's, have the bookmarks of tables and kept blocks; a block with bookmarks that links lead
 * to has their names as `attrs.targets`. Of the other kinds of node, which no writer knows, the
 * words are left. `leftOut` has the nodes deleted or hidden, `hidden` says that some were hidden;
 * `joined` has, for a paragraph, those before it that go on in it, as their marks are deleted.
 */
export function exportContent(document: JSONContent, notes?: DocumentNotes, blocks: Block[] = []) {
  let hidden = false
  const leftOut = new Set<JSONContent>()
  const joined = new Map<JSONContent, JSONContent[]>()
  const links = new Set<unknown>()
  const cited = { footnote: new Map<string, ExportNote>(), endnote: new Map<string, ExportNote>() }

  const visit = (node: JSONContent): JSONContent[] => {
    const deleted = isDeleted(node)
    if (deleted || isHidden(node)) {
      hidden ||= !deleted
      leftOut.add(node)
      return []
    }
    for (const mark of node.marks ?? []) if (mark.type === 'link') links.add(mark.attrs?.href)
    if (node.type === 'docNoteRef' && notes) {
      const kind: NoteKind = node.attrs?.kind === 'endnote' ? 'endnote' : 'footnote'
      const { mark, num, label: own } = node.attrs!
      const id = String(node.attrs!.id)
      if (!cited[kind].has(id)) {
        // as Word numbers them by default
        const format = kind === 'endnote' ? 'lowerRoman' : undefined
        const label = formatNoteNumber(format, cited[kind].size + 1)
        const shown = mark == null ? { num } : { mark: own }
        cited[kind].set(id, { kind, id, label, text: '', ...shown })
      }
      return [{ type: 'docNoteRef', attrs: { kind, id, label: cited[kind].get(id)!.label } }]
    }
    const table = (node.attrs?.model ?? node.attrs?.table) as TableModel | undefined
    if (table)
      return (tableModelToPmNode(table) as JSONContent)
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
      // the paragraph's place in a list, which numbered-headings.ts counts once
      const first = node.attrs?.strayList ? { ...attrs, strayList: node.attrs.strayList } : attrs
      return (lines.length ? lines : [{ type: 'docParagraph' }]).map((each, i) => ({
        ...each,
        attrs: i ? attrs : first,
      }))
    }
    if (!WRITTEN.has(node.type!)) {
      const { text, base, rt } = node.attrs ?? {}
      // a phonetic guide as Word writes it in plain text: the reading in brackets after its text
      const words = text ?? (rt ? `${base}(${rt})` : base)
      const out = words
        ? [{ type: 'text', text: String(words), marks: node.marks }]
        : written(node.content ?? []).flatMap((each) => each.out)
      return out.map((each) => withMark(each, { type: node.type! }))
    }
    if (node.type === 'docInlineImage' && node.attrs?.textboxes) return []
    // a text box among its words: its text in paragraphs of its own behind them
    const boxes = (node.content ?? [])
      .filter((each) => each.attrs?.textboxes && !isDeleted(each) && !isHidden(each))
      .flatMap((each) => (each.attrs!.textboxes as TextboxDisplay[]).flatMap(boxLines))
    return [
      node.content ? { ...node, content: written(node.content).flatMap((each) => each.out) } : node,
      ...boxes.map(line).filter(showsText),
    ]
  }
  /** What is written of the nodes beside one another, each with the nodes it is `from`. */
  const written = (nodes: JSONContent[]) =>
    joinDeletedMarks(
      nodes.flatMap((node) => {
        const out = visit(node)
        return leftOut.has(node) ? [] : { type: node.type, attrs: node.attrs, from: [node], out }
      }),
      ({ from, out: [paragraph] }) => {
        if (paragraph!.content?.length) return false
        for (const node of from) leftOut.add(node)
        return true
      },
      (first, next) => {
        const [before, after] = [first.out[0]!, next.out[0]!]
        joined.set(next.from[0]!, first.from)
        const content = [...(before.content ?? []), ...(after.content ?? [])]
        const { bookmarks, hiddenBookmarks } = before.attrs ?? {}
        const names = [bookmarks, hiddenBookmarks, after.attrs?.bookmarks].flatMap((n) => n ?? [])
        const attrs = names.length ? { ...after.attrs, bookmarks: names } : after.attrs
        const from = [...first.from, ...next.from]
        const boxes = [...first.out.slice(1), ...next.out.slice(1)]
        return { ...next, from, out: [{ ...after, attrs, content }, ...boxes] }
      },
    )
  const line = (parts: JSONContent[][]) => paragraph(parts.map((part) => part.flatMap(visit)))

  const content = written(document.content ?? []).flatMap(({ type, from, out }) => {
    const inline = TEXT_BLOCKS.has(type!) ? from.flatMap((node) => node.content ?? []) : []
    if (!inline.length || !inline.every(isDeleted))
      return out.map((each) => (each.type === 'text' ? paragraph([[each]]) : each))
    // a paragraph deleted as a whole leaves no empty one behind
    for (const node of from) leftOut.add(node)
    return []
  })
  if (links.size) setTargets(content, links, blocks)
  const listed = (['footnote', 'endnote'] as const).flatMap((kind) =>
    [...cited[kind].values()].flatMap((mark): ExportNote[] => {
      const note = notes![kind]?.find((each) => each.id === mark.id)
      if (!note) return []
      hidden ||= hasHidden(note.leftOut)
      const shown = leftOutSplitter(note.leftOut)(note.text)
      const text = shown.map((part) => (part.before === undefined ? part.text : '')).join('')
      const richParas = note.richParas?.map((para) => para.filter((r) => !r.hidden && !r.del))
      const visible = richParas
        ?.map((para) => para.map((r) => r.text).join(''))
        .join('\n')
        .trim()
      return [
        { ...mark, text: text.trim(), richParas: visible === text.trim() ? richParas : undefined },
      ]
    }),
  )
  return { document: { ...document, content }, notes: listed, hidden, leftOut, joined }
}

/** A node whose texts have one more mark: a writer that lacks it says so. */
const withMark = (node: JSONContent, mark: { type: string }): JSONContent =>
  node.type === 'text'
    ? { ...node, marks: [...(node.marks ?? []), mark] }
    : { ...node, content: node.content?.map((each) => withMark(each, mark)) }

const TEXT_BLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])

/** The kinds each writer knows: a text's, a table's, a picture or equation; an index mark is none. */
const WRITTEN = new Set([
  ...TEXT_BLOCKS,
  ...['text', 'hardBreak', 'docNoteRef', 'docInlineMath', 'docInlineImage', 'docXeMark'],
  ...['docTable', 'docTableRow', 'docTableCell', 'docTableHeader', 'docProtected'],
])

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
    for (const child of node.content ?? [])
      for (const mark of child.marks ?? [])
        if (mark.type === 'bookmark') names.push(...mark.attrs!.names)
    waiting.push(...names.filter((name) => links.delete(`#${name}`)))
    // a bookmark that stands between blocks belongs to the next one
    if (!waiting.length || (attrs.kept && !node.content)) continue
    node.attrs = { ...attrs, targets: waiting }
    waiting = []
  }
}

export function linkedHtml(html: string, url: unknown) {
  const href = safeLinkHref(url)
  if (!href) return html
  const target = href.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"'
  return `<a href="${escapeMarkup(href)}"${target}>${html}</a>`
}

type NoteBody = Pick<ExportNote, 'text' | 'richParas'>
function noteBody({ text, richParas }: NoteBody, plain?: (text: string) => string) {
  const escape = plain ?? escapeMarkup
  if (!richParas) return text.split('\n').map(escape).join('\n')
  const format = (run: NoteRun) =>
    [run.bold, run.italic, run.strike, run.underline].map(Boolean).join() + (run.href ?? '')
  return richParas
    .map((para) =>
      para
        // Word cuts a word in runs of one format, and ** beside ** or a space marks nothing
        .reduce<NoteRun[]>((runs, run) => {
          const last = runs.at(-1)
          if (!last || format(last) !== format(run)) return [...runs, run]
          return [...runs.slice(0, -1), { ...last, text: last.text + run.text }]
        }, [])
        .map((run) => {
          const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text)!
          if (!words) return escape(run.text)
          let value = escape(words)
          if (run.italic) value = plain ? `*${value}*` : `<em>${value}</em>`
          if (run.bold) value = plain ? `**${value}**` : `<strong>${value}</strong>`
          if (run.strike) value = plain ? `~~${value}~~` : `<s>${value}</s>`
          if (!plain) value = linkedHtml(run.underline ? `<u>${value}</u>` : value, run.href)
          const href = plain && safeLinkHref(run.href)
          return before + (href ? `[${value}](${writtenAddress(href)})` : value) + after
        })
        .join(''),
    )
    .join('\n')
    .trim()
}

/** The Markdown with its notes as GFM footnotes ([^1]). */
export function notesMarkdown(body: string, notes: ExportNote[]): string {
  if (notes.length === 0) return body
  // a _ inside a word (an address) is no emphasis
  const plain = (line: string) =>
    escapeLineStarts(line.replace(/[\\`*[\]<]|^>|(?<![a-z\d])_|_(?![a-z\d])/gi, '\\$&'))
  const defs = notes.map((n) => `[^${n.label}]: ${noteBody(n, plain).split('\n').join('\n\n    ')}`)
  return `${body.trimEnd()}\n\n${defs.join('\n')}\n`
}

/** The notes of an HTML page or fragment, linked both ways with their marks (`noteRef`). */
export function notesInHtml(html: string, notes: ExportNote[]): string {
  const waiting = new Set(notes.map((note) => note.label))
  const listed = new Set(waiting)
  const body = html.replace(/<sup data-note="(\w+)"><\/sup>/g, (_mark, label: string) => {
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
export function notesHtml(notes: (NoteBody & { label: string; anchor?: string })[]): string {
  if (notes.length === 0) return ''
  const items = notes.map(({ label, anchor = label, ...body }) => {
    const key = escapeMarkup(anchor)
    return (
      `<li id="note-${key}"><a href="#ref-${key}">${escapeMarkup(label)}</a>. ` +
      `${noteBody(body).replace(/\n/g, '<br>')}</li>`
    )
  })
  return `\n<hr>\n<ol class="notes" style="list-style:none;padding-left:0">\n${items.join('\n')}\n</ol>`
}
