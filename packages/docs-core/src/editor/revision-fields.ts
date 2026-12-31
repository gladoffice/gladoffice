// SPDX-License-Identifier: Apache-2.0
// The fields tracked changes record and restore, and the snapshots of them
// (revisions.ts re-exports what other modules import).
import type { RevisionInfo } from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { keptRun } from './convert/run-kept'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import type { Transform } from '@tiptap/pm/transform'

/** transactions carrying this meta are never recorded as revisions */
export const TRACK_IGNORE = 'trackIgnore'

/** Undo, or an edit that records its own changes, and whatever a plugin appends to either */
export const isIgnored = (tr: Transaction): boolean =>
  [tr, tr.getMeta('appendedTransaction') as Transaction | undefined].some(
    (from) => !!from?.getMeta(TRACK_IGNORE) || !!from?.getMeta('history$'),
  )

/** Takes out a row of the table whose content starts at `tableStart`: a cell merged with a row above
 *  is one row shorter, and one merged only with rows below moves down. The library's own
 *  `removeRow` loses merged cells to the right of one merged both across and down. */
export function removeRow(tr: Transform, tableStart: number, row: number): void {
  const table = tr.doc.nodeAt(tableStart - 1)!
  const map = TableMap.get(table)
  let from = tableStart
  for (let i = 0; i < row; i++) from += table.child(i).nodeSize
  const start = tr.mapping.maps.length
  tr.delete(from, from + table.child(row).nodeSize)
  const mapped = (pos: number) => tr.mapping.slice(start).map(tableStart + pos)

  // Derive the map index from the column so a wide merge cannot skip later cells.
  for (let col = 0; col < map.width;) {
    const index = row * map.width + col
    const pos = map.map[index]
    const cell = table.nodeAt(pos)!
    const { colspan, rowspan } = cell.attrs
    if (rowspan > 1) {
      const attrs = { ...cell.attrs, rowspan: rowspan - 1 }
      if (pos === map.map[index - map.width]) {
        tr.setNodeMarkup(mapped(pos), null, attrs)
      } else {
        const next = map.positionAt(row + 1, col, table)
        tr.insert(mapped(next), cell.type.create(attrs, cell.content, cell.marks))
      }
    }
    col += colspan
  }
}

export function takeRow(tr: Transform, pos: number): void {
  const $row = tr.doc.resolve(pos)
  removeRow(tr, $row.start(), $row.index())
}

/** Whether a cell of the inserted or deleted row `index` is merged with a row that has not this
 *  change: it outlives its own row, and changes in it are not the row's. */
export function outlivesRow(table: PmNode, index: number, { attrs: { rowspan } }: PmNode): boolean {
  const { kind, author } = table.child(index).attrs.rowRevision
  return table.children.slice(index + 1, index + rowspan).some(({ attrs: { rowRevision } }) => {
    return rowRevision?.kind !== kind || (rowRevision.author ?? '') !== (author ?? '')
  })
}

export interface RevisionRange {
  /** a change in a cell of a nested table, all of which stand at their table's node: which now, its
   *  text, and what it is known by when others there are settled */
  nested?: { index: number; text: string; name: string }
  insertedBy?: string
  move?: string
  partner?: RevisionRange
  from: number
  to: number
  kind:
    | 'ins'
    | 'del'
    | 'both'
    | 'pPrChange'
    | 'tablePrChange'
    | 'moveFrom'
    | 'moveTo'
    | 'rPrChange'
    | 'rowIns'
    | 'rowDel'
    | 'cellIns'
    | 'cellDel'
    | 'blockIns'
    | 'blockDel'
  author: string
  date?: string
}

/** what a list of changes names of a text's format */
export const TEXT_STYLE_FIELDS = [
  'color',
  'sizeHalfPoints',
  'font',
  'fontAscii',
  'charSpacingTwips',
  'charScalePct',
  'kernHalfPoints',
  'positionHalfPoints',
  'highlight',
  'shading',
  'vertAlign',
  'caps',
  'dstrike',
  'styleId',
] as const

/** the format that is a mark of its own; the rest is the attributes of `docTextStyle` */
export const FLAG_MARKS = ['bold', 'italic', 'underline', 'strike'] as const

/** a run's w:rPr without the file's record of a tracked format change */
export const withoutFormatRecord = (rPr: string | undefined) =>
  rPr?.replace(/<w:rPrChange\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:rPrChange>)/, '')

/** text, or what has a run's format too: a line break, a field without a result */
export const takesFormat = (node: PmNode): boolean =>
  node.isText || node.type.name === 'hardBreak' || !!keptRun(node.attrs).fldXml

export const PARAGRAPH_NODE_TYPES = new Set(['docParagraph', 'docHeading', 'docListItem'])
export const isParagraph = (node: PmNode): boolean => PARAGRAPH_NODE_TYPES.has(node.type.name)

export const PARAGRAPH_FORMAT_FIELDS = [
  'align',
  'lineSpacing',
  'lineRule',
  'lineRawTwips',
  'indentLeft',
  'indentRight',
  'indentFirstLine',
  'spaceBefore',
  'spaceAfter',
  'paraUnits',
  'pageBreakBefore',
  'keepNext',
  'keepLines',
  'widowControl',
  'suppressLineNumbers',
  'contextualSpacing',
  'shadingFill',
  'borders',
  'borderLines',
  'tabStops',
  'dropCap',
  'bidi',
] as const
export const PARAGRAPH_STRUCTURE_FIELDS = [
  'styleId',
  'level',
  'outlineOnly',
  'kind',
  'numId',
  'ilvl',
] as const
/** what stands at a paragraph's ends: a join keeps those of both */
export const PARAGRAPH_ANCHORS = [
  'bookmarks',
  'hiddenBookmarks',
  'commentStarts',
  'commentEnds',
] as const

/** fields the editor holds as JSON text */
const JSON_FIELDS = new Set<string>(['borderLines', 'tabStops', 'dropCap'])

export function parsed(json: string): unknown {
  try {
    return JSON.parse(json)
  } catch {
    return undefined
  }
}

interface ParagraphSnapshot {
  type: string
  format: Record<string, unknown>
  styleId: unknown
  level: unknown
  outlineOnly: unknown
  kind: unknown
  numId: unknown
  ilvl: unknown
}

/** as the file's own record gives them: what is not set is left out, lists are lists */
export function paragraphSnapshot(node: PmNode): ParagraphSnapshot {
  const format: Record<string, unknown> = {}
  for (const field of PARAGRAPH_FORMAT_FIELDS) {
    const value = node.attrs[field]
    if (value != null) format[field] = JSON_FIELDS.has(field) ? parsed(value) : value
  }
  return {
    type: node.type.name,
    format,
    styleId: node.attrs.styleId ?? null,
    level: node.attrs.level ?? null,
    outlineOnly: node.attrs.outlineOnly ?? null,
    kind: node.attrs.kind ?? null,
    numId: node.attrs.numId ?? null,
    ilvl: node.attrs.ilvl ?? null,
  }
}

/** a format change the file holds, also when a further change stands in its place */
export const isFromFile = (change?: Pick<FormatChange, 'id' | 'ofFile'>) =>
  !!(change?.ofFile || change?.id)

type Props = Record<string, unknown>
export interface FormatChange extends Props {
  old?: Props | null
  id?: string
  ofFile?: true
  over?: { change: FormatChange; now: Props } | null
}

/** `change`, under one accepted now that took the properties `now` to `is`: with what that one
 *  changed in the old properties too, so that rejecting it leaves the accepted one */
export function underAccepted(change: FormatChange, now: Props, is: Props): FormatChange {
  const flat = ({ format, ...rest }: Props = {}): Props => ({ ...rest, ...(format as Props) })
  const [was, got] = [flat(now), flat(is)]
  const given = Object.keys({ ...was, ...got })
    .filter((key) => JSON.stringify(was[key] ?? null) !== JSON.stringify(got[key] ?? null))
    .map((key) => [key, got[key] ?? null])
  const onto = (props: Props) => ({ ...flat(props), ...Object.fromEntries(given) })
  const { old, over } = change
  return {
    ...change,
    old: onto(old ?? {}),
    ...(over && { over: { change: underAccepted(over.change, now, is), now: onto(over.now) } }),
  }
}

export function paragraphPropertiesChanged(before: PmNode, after: PmNode): boolean {
  if (before.type !== after.type) return true
  return [...PARAGRAPH_FORMAT_FIELDS, ...PARAGRAPH_STRUCTURE_FIELDS].some(
    (field) => (before.attrs[field] ?? null) !== (after.attrs[field] ?? null),
  )
}

export function joinedAnchors(first: PmNode, last: PmNode): Record<string, string[] | null> {
  return Object.fromEntries(
    PARAGRAPH_ANCHORS.map((name) => {
      const held = (node: PmNode) =>
        node.content.size && !name.startsWith('comment') ? [] : (node.attrs[name] ?? [])
      const both = new Set<string>([...held(first), ...held(last)])
      return [name, both.size ? [...both] : null]
    }),
  )
}

/** a row's raw trPr with the marker of a tracked change behind its own properties */
export function withTrackMarker(
  rawTrPr: string | null,
  kind: 'ins' | 'del',
  { author, date }: { author: string; date: string },
): string {
  const marker = `<w:${kind} w:id="" w:author="${escapeMarkup(author)}" w:date="${date}"/>`
  const raw = rawTrPr?.endsWith('</w:trPr>') ? rawTrPr : '<w:trPr></w:trPr>'
  const at = raw.search(/<w:trPrChange\b|<\/w:trPr>$/)
  return raw.slice(0, at) + marker + raw.slice(at)
}

/** strip a tracked-change marker element from raw trPr/tcPr bytes; empty container → null */
export function stripTrackMarker(
  raw: string | null,
  tag: string,
  container: string,
): string | null {
  if (!raw) return raw
  const out = raw
    .replace(new RegExp(`<${tag}[^>]*/>`, 'g'), '')
    .replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?</${tag}>`, 'g'), '')
  if (new RegExp(`^<${container}(?:\\s[^>]*)?>\\s*</${container}>$`).test(out)) return null
  return out
}

/** the tracked insertion or deletion of the mark that ends the paragraph `node` */
export function markRevision(
  node: { attrs?: Record<string, unknown> | null },
  kind: 'ins' | 'del',
): RevisionInfo | null {
  const raw = node.attrs?.[kind === 'ins' ? 'paraMarkIns' : 'paraMarkDel']
  return raw ? (JSON.parse(String(raw)) as RevisionInfo) : null
}

/**
 * A mark that was settled so that it goes, before a table still to go the same way: it joins its
 * paragraph with the next only once the table is gone (docs-word-fidelity.md, 10, Settling). Until
 * then it is no change of the list, though a file saved meanwhile has it. The kind that waits.
 */
export const waitingMark = ({ attrs }: PmNode): 'ins' | 'del' | null =>
  attrs.paraMarkDel?.includes('"waits":true')
    ? 'del'
    : attrs.paraMarkIns?.includes('"waits":true')
      ? 'ins'
      : null

/** Is the whole of `block`, no paragraph, still to go when its changes of `kind` are settled? */
export function isGoing(block: PmNode | null | undefined, kind: 'ins' | 'del'): boolean {
  const has = (change: (RevisionInfo & { kind?: string; over?: { kind?: string } }) | null) =>
    change?.kind === kind || change?.over?.kind === kind
  if (!block) return false
  const { name } = block.type
  return (
    has(block.attrs.blockRevision) ||
    (name === 'docTable' && block.children.every(({ attrs }) => has(attrs.rowRevision)))
  )
}

/** the marks of ranges (a bookmark, a move) that a file has between two paragraphs; not those of
 * deleted custom XML, which would come to stand round live text */
export function rangeEndsAt(parent: PmNode, index: number): PmNode[] {
  const marks: PmNode[] = []
  for (let at = index; at < parent.childCount; at++) {
    const { invisibleMarker, label } = parent.child(at).attrs
    if (!invisibleMarker || !/^w:(?!customXml).*(?:Start|End|Err)$/.test(label)) break
    marks.push(parent.child(at))
  }
  return marks
}

/** ends the wait of each mark whose table stays, or went by an edit: its paragraph stays too */
export function endWaits(tr: Transaction): void {
  const { doc } = tr
  doc.forEach((node, pos, index) => {
    const kind = waitingMark(node)
    if (!kind) return
    const next = index + 1 + rangeEndsAt(doc, index + 1).length
    if (isGoing(doc.maybeChild(next), kind)) return
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, paraMarkIns: null, paraMarkDel: null })
  })
}

/**
 * The blocks of a copy or an export, whose deleted content is gone: a paragraph whose mark is
 * deleted too goes on in the next one, whose properties stay (docs-word-fidelity.md, 10).
 */
export function joinDeletedMarks<
  T extends { attrs?: Record<string, unknown> | null; type?: unknown },
>(blocks: readonly T[], isEmpty: (block: T) => boolean, join: (first: T, next: T) => T): T[] {
  const nameOf = ({ type }: T) =>
    typeof type === 'string' ? type : (type as { name: string }).name
  const out: T[] = []
  let open: T | null = null
  for (const block of blocks) {
    const paragraph = block.type != null && PARAGRAPH_NODE_TYPES.has(nameOf(block))
    if (open && !paragraph && !isEmpty(open)) out.push(open)
    const whole: T = open && paragraph ? join(open, block) : block
    open = paragraph && block.attrs?.paraMarkDel ? whole : null
    if (!open) out.push(whole)
  }
  if (open && !isEmpty(open)) out.push(open)
  return out
}

/** the whole format of a text, with the run properties it was opened with */
export function formatSnapshot(node: PmNode): Record<string, unknown> {
  const has = (name: string) => node.marks.find((mark) => mark.type.name === name)
  const style = Object.entries(has('docTextStyle')?.attrs ?? {})
  return {
    ...Object.fromEntries(FLAG_MARKS.map((flag) => [flag, !!has(flag)])),
    ...Object.fromEntries(style.filter(([, value]) => value !== null)),
  }
}
