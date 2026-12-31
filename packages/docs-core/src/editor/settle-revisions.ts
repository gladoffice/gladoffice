// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Accept and Reject (docs-word-fidelity.md, 10): first what stands in the paragraphs, then their
// marks, each of which is the end of its paragraph.
import { anchorWholeParagraphs, bookmarkNames, markBookmarks } from './bookmarks'
import type { Editor } from '@tiptap/core'
import { Fragment, type Node as PmNode, type ResolvedPos } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { resolvePropChangeXml, type RevisionInfo } from '@gladoffice/docx-engine'
import { cellClipTwips } from './convert/to-pm'
import { nestedReview } from './nested-review'
import {
  FLAG_MARKS,
  type FormatChange,
  formatSnapshot,
  isFromFile,
  isGoing,
  isParagraph,
  joinedAnchors,
  markRevision,
  PARAGRAPH_FORMAT_FIELDS,
  PARAGRAPH_STRUCTURE_FIELDS,
  parsed,
  outlivesRow,
  paragraphSnapshot,
  rangeEndsAt,
  type RevisionRange,
  stripTrackMarker,
  takeRow,
  takesFormat,
  TRACK_IGNORE,
  underAccepted,
  waitingMark,
} from './revision-fields'

/** a paragraph mark that is settled; `end`: the end of its text in the document before */
interface SettledMark {
  end: number
  /** the mark goes: its paragraph joins the next */
  goes: boolean
  /** the change it no longer has when it stays */
  attr: 'paraMarkIns' | 'paraMarkDel'
}

/** The attributes of `first` joined with `last`: Word keeps those of the last mark. */
function joinedAttrs(first: PmNode, last: PmNode, deleted: boolean) {
  const attrs: Record<string, unknown> = { ...last.attrs }
  // the bookmarks and comments of a paragraph deleted as a whole go with it
  if (!deleted || first.content.size) Object.assign(attrs, joinedAnchors(first, last))
  // a section keeps its break: its page setup is the original paragraph's (save-plan.ts)
  if (first.attrs.sectionBreak && !last.attrs.sectionBreak) {
    attrs.sectionBreak = true
    attrs.docxIndex = first.attrs.docxIndex
  }
  return attrs
}

/** An author's insertions, or deletions, inside a table, row or cell of the same kind are no changes of
 *  their own (collectRevisions leaves them out): they go with it. */
function settleWithin(
  tr: Transaction,
  from: number,
  { nodeSize }: PmNode,
  kind: 'ins' | 'del',
  author: string,
): void {
  tr.doc.nodesBetween(from, from + nodeSize, (node, pos) => {
    const mark = node.marks.find(({ type }) => type.name === kind)
    if (mark && (mark.attrs.author ?? '') === author) tr.removeMark(pos, pos + node.nodeSize, mark)
    const end = isParagraph(node) && markRevision(node, kind)
    if (end && (end.author ?? '') === author)
      tr.setNodeAttribute(pos, kind === 'ins' ? 'paraMarkIns' : 'paraMarkDel', null)
  })
}

function settleMarks(tr: Transaction, marks: SettledMark[], start: number): void {
  // last first: a paragraph joins one that has already taken what follows it
  for (const { end, goes, attr } of [...marks].sort((a, b) => b.end - a.end)) {
    const at = tr.mapping.slice(start).mapResult(end, -1)
    if (at.deletedAcross) continue
    const $end = tr.doc.resolve(at.pos)
    const node = $end.parent
    const pos = $end.before()
    if (!goes) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, [attr]: null })
      continue
    }
    const $after = tr.doc.resolve($end.after())
    const between = rangeEndsAt($after.parent, $after.index())
    const next = $after.parent.maybeChild($after.index() + between.length)
    if (next && isParagraph(next) && (node.content.size || !between.length)) {
      if (between.length) tr.delete($after.pos, $after.pos + Fragment.from(between).size)
      // A file can already contain the tracked break when it opens.
      markBookmarks(tr, pos + 1, at.pos, bookmarkNames(node))
      markBookmarks(tr, $after.pos + 1, $after.pos + next.nodeSize - 1, bookmarkNames(next))
      tr.setNodeMarkup(pos, next.type, joinedAttrs(node, next, attr === 'paraMarkIns'))
      tr.join($after.pos)
      // round the joined paragraph, so that no range ends before it starts
      const starts = between.filter((mark) => mark.attrs.label.endsWith('Start'))
      const ends = between.filter((mark) => !starts.includes(mark))
      tr.insert(pos + tr.doc.nodeAt(pos)!.nodeSize, ends).insert(pos, starts)
      continue
    }
    // nothing to join, before a table or at the very end: an empty paragraph goes, unless it holds
    // a section break or its container needs it (a cell ends with a paragraph)
    const before = tr.doc.resolve(pos).nodeBefore
    const empty = !node.content.size && !node.attrs.sectionBreak
    const kind = attr === 'paraMarkIns' ? 'del' : 'ins'
    const goesOn = isGoing(next, kind)
    // an empty line that Enter made of a paragraph whose mark waits is the user's
    const isLine = waitingMark(node) && goesOn
    if (empty && !isLine && (next || (before && isParagraph(before)))) tr.delete(pos, $after.pos)
    else if (goesOn) {
      const waits = JSON.stringify({ ...markRevision(node, kind), waits: true })
      tr.setNodeAttribute(pos, kind === 'del' ? 'paraMarkDel' : 'paraMarkIns', waits)
    } else tr.setNodeMarkup(pos, undefined, { ...node.attrs, paraMarkIns: null, paraMarkDel: null })
  }
}

/** where a row and a cell keep their raw properties, and the change those hold */
const RAW_PROPS = {
  docTableRow: ['rawTrPr', 'w:trPrChange'],
  docTableCell: ['rawTcPr', 'w:tcPrChange'],
  docTableHeader: ['rawTcPr', 'w:tcPrChange'],
} as const

/** A table change needs its old properties and, for a split cell, the insertions beside it. */
export function hasWayBack(doc: PmNode, r: RevisionRange, ranges: RevisionRange[]): boolean {
  if (r.kind !== 'tablePrChange') return true
  const { prChange, colspan, rowspan } = doc.nodeAt(r.from)!.attrs
  const { old } = prChange
  if (!old?.colspan) return !!old
  if (colspan !== 1 || rowspan !== 1) return false
  let pos = r.to
  for (let i = 1; i < old.colspan; i++) {
    const added = ranges.find((change) => change.from === pos && change.kind === 'cellIns')
    if (!added) return false
    const next = doc.nodeAt(pos)!.attrs
    if (next.colspan !== 1 || next.rowspan !== 1) return false
    pos = added.to
  }
  return true
}

/** Whether an inserted cell holds nothing but what `author` put in. */
function holdsOnly(cell: PmNode, author: string): boolean {
  const isOther = (change: RevisionInfo | null | undefined) => change && change.author !== author
  let isOnly = true
  cell.descendants((node) => {
    const mark = (name: string) => node.marks.find(({ type }) => type.name === name)
    if (node.isInline || node.isLeaf) isOnly &&= mark('ins')?.attrs.author === author
    if (mark('del') || mark('rprChange') || node.attrs.pPrChange) isOnly = false
    if (isParagraph(node) && (isOther(markRevision(node, 'ins')) || markRevision(node, 'del')))
      isOnly = false
  })
  return isOnly
}

/** The changes of the tracked split that the cell at `at` is part of. Word gives all its marks one
 *  author and time; in doubt there is no split, as rejecting it takes the added cells away. */
function splitChanges(at: ResolvedPos): RevisionRange[] {
  const row = at.parent
  let first = at.index()
  while (first > 0 && row.child(first).attrs.cellRevision?.kind === 'ins') first--
  const { author, date, old } = (row.child(first).attrs.prChange ?? {}) as Partial<
    RevisionInfo & { old: Record<string, unknown> | null }
  >
  if (!old?.colspan || !author || !date) return []
  const isOf = (change: RevisionInfo) => change.author === author && change.date === date
  let end = first + 1
  for (; end < row.childCount; end++) {
    const { cellRevision } = row.child(end).attrs
    if (cellRevision?.kind !== 'ins' || !isOf(cellRevision)) break
  }
  const cells = row.children.slice(first, end)
  const map = TableMap.get(at.node(-1))
  const column = (i: number) => map.colCount(at.posAtIndex(i) - at.start(-1))
  const isWhole =
    at.index() < end &&
    cells.length === old.colspan &&
    column(end - 1) - column(first) === cells.length - 1 &&
    cells.every(({ attrs }) => attrs.colspan === 1 && attrs.rowspan === 1) &&
    cells.slice(1).every((cell) => {
      const { prChange } = cell.attrs
      const isSplits = !prChange || (isOf(prChange) && !Object.keys(prChange.old).length)
      return isSplits && holdsOnly(cell, author)
    })
  if (!isWhole) return []
  return cells.flatMap((cell, i) => {
    const from = at.posAtIndex(first + i)
    const range = { from, to: from + cell.nodeSize, author }
    return [
      ...(cell.attrs.prChange ? [{ ...range, kind: 'tablePrChange' as const }] : []),
      ...(i ? [{ ...range, kind: 'cellIns' as const }] : []),
    ]
  })
}

/** `ranges` with the rest of each split they touch: a file with part of its marks no longer tells it. */
export function withWholeSplits(doc: PmNode, ranges: RevisionRange[]): RevisionRange[] {
  const key = ({ kind, from, nested }: RevisionRange) => [kind, from, nested?.index].join(' ')
  const out = new Map(ranges.map((r) => [key(r), r]))
  for (const { kind, from, partner } of ranges) {
    if (partner) out.set(key(partner), partner)
    if (kind !== 'cellIns' && kind !== 'tablePrChange') continue
    const at = doc.resolve(from)
    if (at.parent.type.name !== 'docTableRow') continue
    for (const r of splitChanges(at)) out.set(key(r), r)
  }
  return [...out.values()]
}

function updateClips(tr: Transaction, at: ResolvedPos) {
  const { attrs, children: rows } = at.parent
  const model = {
    rows,
    rowHeightsTwips: rows.map((row) => row.attrs.heightTwips),
    rowHeightRules: rows.map((row) => row.attrs.heightRule),
    cellMarTwips: attrs.cellMar,
    borders: attrs.borders,
  }
  at.parent.forEach((row, offset, i) => {
    if (i > at.index()) return
    row.forEach(({ attrs }, pos) => {
      if (i + attrs.rowspan <= at.index()) return
      const cell = { ...attrs, cellMarTwips: attrs.cellMar }
      const clip = cellClipTwips(model, i, cell, attrs.rowspan)
      if (clip !== attrs.clipHeightTwips)
        tr.setNodeAttribute(at.start() + offset + 1 + pos, 'clipHeightTwips', clip)
    })
  })
}

export function applyRevisions(
  editor: Editor,
  picked: RevisionRange[],
  mode: 'accept' | 'reject',
  /** Accept All or Reject All: an insertion under a deletion goes with it */
  all = false,
  /** goes on from it: `picked` are of its document */
  tr = editor.state.tr,
): void {
  if (picked.length === 0 && !tr.steps.length) return
  const { doc } = tr
  const ranges = withWholeSplits(doc, picked)
  const { state } = editor
  const start = tr.steps.length
  const moved = () => tr.mapping.slice(start)
  tr.setMeta(TRACK_IGNORE, true)
  let marks: SettledMark[] = []
  // those that wait for a table join when this takes it away
  doc.forEach((node, pos) => {
    const kind = waitingMark(node)
    const attr = kind === 'del' ? 'paraMarkIns' : 'paraMarkDel'
    if (kind) marks.push({ end: pos + node.nodeSize - 1, goes: true, attr })
  })
  const isFormat = ({ kind, from }: RevisionRange) =>
    kind === 'rPrChange' ||
    (kind === 'tablePrChange' &&
      !(mode === 'reject' && doc.nodeAt(from)!.attrs.prChange.old?.colspan))
  const nested = ranges.filter((r) => r.nested)
  for (const at of new Set(nested.map(({ from }) => from))) {
    const picks = nested.filter(({ from }) => from === at)
    const { model } = doc.nodeAt(at)!.attrs
    tr.setNodeAttribute(at, 'model', nestedReview.changes!.settleNested(model, picks, mode, all))
  }
  const formats = ranges.filter(isFormat)
  const others = ranges.filter((r) => !isFormat(r) && !r.nested).sort((a, b) => b.from - a.from)
  // the format of a text or a table first, as its insertion or deletion may take it away; then in
  // reverse order, which keeps earlier positions valid while later ranges mutate
  for (const r of [...formats, ...others]) {
    // changes inside it, settled above, may have made it shorter
    const to = moved().map(r.to, -1)
    if (r.kind === 'blockIns' || r.kind === 'blockDel') {
      const revisionKind = r.kind === 'blockIns' ? 'ins' : 'del'
      const nodePos = moved().map(r.from, -1)
      const node = tr.doc.nodeAt(nodePos)
      if (!node) continue
      const over = node.attrs.blockRevision?.over ?? null
      const removeNode =
        mode === 'accept' ? revisionKind === 'del' : revisionKind === 'ins' || (all && over)
      if (removeNode) {
        if (tr.doc.childCount > 1) tr.delete(nodePos, nodePos + node.nodeSize)
      } else {
        tr.setNodeMarkup(nodePos, undefined, { ...node.attrs, blockRevision: over })
        settleWithin(tr, nodePos, node, revisionKind, r.author)
      }
      continue
    }

    if (r.kind === 'pPrChange') {
      const inside = moved().mapResult(r.from + 1)
      const nodePos = inside.pos - 1
      const node = inside.deletedAcross ? null : tr.doc.nodeAt(nodePos) // null: gone above
      if (node?.attrs.pPrChange != null) {
        const info = (parsed(node.attrs.pPrChange) ?? {}) as FormatChange
        const over = all ? null : info.over
        if (mode === 'reject') {
          let old = over?.now ?? info.old ?? {}
          if (info.oldAlign !== undefined) old = { ...old, align: info.oldAlign }
          const oldFormat = (
            old.format && typeof old.format === 'object' ? old.format : old
          ) as Record<string, unknown>
          // a file's record that names no style and no list is of a plain paragraph; a cell holds
          // no heading nodes
          const named = state.schema.nodes[String(old.type ?? 'docParagraph')] ?? node.type
          const $at = tr.doc.resolve(nodePos)
          const fits = $at.parent.canReplaceWith($at.index(), $at.index() + 1, named)
          const oldType = fits ? named : node.type
          const restore: Record<string, unknown> = {}
          const restoreFrom = (from: Record<string, unknown>, fields: readonly string[]) => {
            for (const field of fields) {
              const value = from[field] ?? oldType.spec.attrs?.[field]?.default ?? null
              // the file's own record holds a list or an object where the editor holds its JSON
              restore[field] = value && typeof value === 'object' ? JSON.stringify(value) : value
            }
          }
          restoreFrom(oldFormat, PARAGRAPH_FORMAT_FIELDS)
          restoreFrom(old, PARAGRAPH_STRUCTURE_FIELDS)
          tr.setNodeMarkup(nodePos, oldType, {
            ...node.attrs,
            pPrChange: over ? JSON.stringify(over.change) : null,
            ...(!over && isFromFile(info) && { pPrRejected: true }),
            ...restore,
          })
        } else {
          // accept: the current format stays, and another author's change under this one
          const under = over && underAccepted(over.change, over.now, { ...paragraphSnapshot(node) })
          const pPrChange = under ? JSON.stringify(under) : null
          tr.setNodeMarkup(nodePos, undefined, { ...node.attrs, pPrChange })
        }
      }
      continue
    }

    if (r.kind === 'rPrChange') {
      // accept: the current format stays, and another author's change under this one; reject: the
      // whole format before it is put back
      const { rprChange, docTextStyle } = state.schema.marks
      doc.nodesBetween(r.from, r.to, (node, pos) => {
        const change = node.marks.find(({ type }) => type === rprChange)?.attrs
        if (!change || !takesFormat(node)) return
        const range = [Math.max(pos, r.from), Math.min(pos + node.nodeSize, r.to)] as const
        tr.removeMark(...range, rprChange)
        const over = all ? null : change.over
        if (mode === 'accept') {
          if (!over) return
          const is = formatSnapshot(node)
          // a Latin font alone, which the writer would give to East Asian text too
          const isNew = is.font !== over.now.font
          if (isNew && !is.eastAsiaFont && is.font === is.fontAscii) delete is.font
          const under = underAccepted(over.change, over.now, is)
          tr.addMark(...range, rprChange!.create(under))
          return
        }
        if (over) tr.addMark(...range, rprChange!.create(over.change))
        const old = (over?.now ?? change.old ?? {}) as Record<string, unknown>
        for (const flag of FLAG_MARKS)
          if (old[flag]) tr.addMark(...range, state.schema.marks[flag]!.create())
          else tr.removeMark(...range, state.schema.marks[flag])
        const isStyled = Object.keys(docTextStyle!.create().attrs).some((name) => old[name] != null)
        if (isStyled) tr.addMark(...range, docTextStyle!.create(old))
        else tr.removeMark(...range, docTextStyle)
      })
      continue
    }

    if (r.kind === 'tablePrChange') {
      const node = tr.doc.nodeAt(r.from)!
      const { old, cells } = node.attrs.prChange
      if (mode === 'reject') {
        if (!hasWayBack(doc, r, ranges)) continue
        if (old.colspan) {
          const at = tr.doc.resolve(r.from)
          tr.delete(to, at.posAtIndex(at.index() + old.colspan))
        }
        if (cells)
          node.descendants(({ attrs }, pos) => {
            const look = cells[attrs.cellPlace]
            if (look) tr.setNodeMarkup(r.from + 1 + pos, undefined, { ...attrs, ...look })
            return attrs.cellPlace === undefined
          })
      }
      const part = RAW_PROPS[node.type.name as keyof typeof RAW_PROPS]
      const raw = part && resolvePropChangeXml(node.attrs[part[0]] ?? '', part[1], mode)
      tr.setNodeMarkup(r.from, undefined, {
        ...node.attrs,
        ...(mode === 'reject' && old),
        ...(part ? { [part[0]]: raw || null } : { tblPrSettled: mode }),
        prChange: null,
      })
      if (mode === 'reject' && ('heightTwips' in old || 'heightRule' in old))
        updateClips(tr, tr.doc.resolve(r.from))
      continue
    }

    if (
      r.kind === 'rowIns' ||
      r.kind === 'rowDel' ||
      r.kind === 'cellIns' ||
      r.kind === 'cellDel'
    ) {
      const isRow = r.kind === 'rowIns' || r.kind === 'rowDel'
      const revKind = r.kind === 'rowIns' || r.kind === 'cellIns' ? 'ins' : 'del'
      const node = tr.doc.nodeAt(r.from)
      if (!node) continue
      const over = node.attrs.rowRevision?.over ?? null
      const removeNode = mode === 'accept' ? revKind === 'del' : revKind === 'ins' || (all && over)
      if (removeNode && isRow) {
        // accepting a deleted row / rejecting an inserted row = remove the whole row; if it is the only row, remove the whole table
        // the rows after it that go have gone already
        const $pos = tr.doc.resolve(r.from)
        if ($pos.parent.childCount <= 1) tr.delete($pos.before(), $pos.after())
        else {
          // a merged cell may move down from here: its paragraph marks are settled at their old place
          const isInside = ({ end }: SettledMark) => end > r.from && end < r.to
          settleMarks(tr, marks.filter(isInside), start)
          marks = marks.filter((mark) => !isInside(mark))
          takeRow(tr, r.from)
        }
      } else if (removeNode) {
        // a cell cannot be removed outright (table grid self-repair would re-add an empty one): clear it in place and strip the marker
        tr.setNodeMarkup(r.from, undefined, {
          ...node.attrs,
          cellRevision: null,
          rawTcPr: stripTrackMarker(
            node.attrs.rawTcPr as string | null,
            revKind === 'ins' ? 'w:cellIns' : 'w:cellDel',
            'w:tcPr',
          ),
        })
        const empty = state.schema.nodes.docParagraph.createAndFill()
        if (empty) tr.replaceWith(r.from + 1, to - 1, empty)
      } else {
        // keep the content: clear the revision marker and strip the record from the raw trPr/tcPr bytes (takes effect on save)
        const attrs = isRow
          ? {
              ...node.attrs,
              rowRevision: over,
              rawTrPr: stripTrackMarker(
                node.attrs.rawTrPr as string | null,
                revKind === 'ins' ? 'w:ins' : 'w:del',
                'w:trPr',
              ),
            }
          : {
              ...node.attrs,
              cellRevision: null,
              rawTcPr: stripTrackMarker(
                node.attrs.rawTcPr as string | null,
                revKind === 'ins' ? 'w:cellIns' : 'w:cellDel',
                'w:tcPr',
              ),
            }
        tr.setNodeMarkup(r.from, undefined, attrs)
        const $row = doc.resolve(r.from)
        if (!isRow) settleWithin(tr, r.from, node, revKind, r.author)
        else
          node.forEach((cell, offset, i) => {
            if (!outlivesRow($row.parent, $row.index(), $row.nodeAfter!.child(i)))
              settleWithin(tr, r.from + 1 + offset, cell, revKind, r.author)
          })
      }
      continue
    }

    // content and paragraph marks
    const deletes = r.kind === 'del' || r.kind === 'moveFrom'
    const goesWith = (insertion: { author?: unknown } | null | undefined) =>
      mode === 'accept'
        ? deletes || r.kind === 'both'
        : // rejecting one author's deletion of what another inserted leaves that insertion pending
          !deletes && (r.kind !== 'both' || all || (insertion?.author ?? '') === r.author)
    const settled = mode === 'accept' ? 'ins' : 'del'
    const content: Array<{ from: number; to: number; goes: boolean }> = []
    doc.nodesBetween(r.from, r.to, (node, pos) => {
      if (node.isTextblock) {
        const end = pos + node.nodeSize - 1
        if (end >= r.from && end < r.to)
          marks.push({
            end,
            goes: goesWith(markRevision(node, 'ins')),
            attr: settled === 'ins' ? 'paraMarkIns' : 'paraMarkDel',
          })
      }
      if (!node.isInline) return true
      const from = Math.max(pos, r.from)
      const end = Math.min(pos + node.nodeSize, r.to)
      const goes = goesWith(node.marks.find((m) => m.type.name === 'ins')?.attrs)
      const last = content.at(-1)
      if (last && last.to === from && last.goes === goes) last.to = end
      else content.push({ from, to: end, goes })
      return false
    })
    for (const { from, to: end, goes } of content.reverse())
      if (goes) tr.delete(from, end)
      else tr.removeMark(from, end, state.schema.marks[settled])
  }
  settleMarks(tr, marks, start)
  anchorWholeParagraphs(tr)
  if (tr.docChanged) editor.view.dispatch(tr)
}
