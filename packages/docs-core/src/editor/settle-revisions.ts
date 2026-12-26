// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Accept and Reject (docs-word-fidelity.md, 10): first what stands in the paragraphs, then their
// marks, each of which is the end of its paragraph.
import type { Editor } from '@tiptap/core'
import { Fragment, type Node as PmNode, type ResolvedPos } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { resolvePropChangeXml } from '@gladoffice/docx-engine'
import { cellClipTwips } from './convert/to-pm'
import {
  FLAG_MARKS,
  type FormatChange,
  formatSnapshot,
  isFromFile,
  isParagraph,
  joinedAnchors,
  markRevision,
  PARAGRAPH_FORMAT_FIELDS,
  PARAGRAPH_STRUCTURE_FIELDS,
  parsed,
  paragraphSnapshot,
  type RevisionRange,
  stripTrackMarker,
  takesFormat,
  TRACK_IGNORE,
  underAccepted,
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

/** the marks of ranges (a bookmark, a move) that a file has between two paragraphs; not those of
 * deleted custom XML, which would come to stand round live text */
function rangeEndsAt($pos: ResolvedPos): PmNode[] {
  const { parent } = $pos
  const marks: PmNode[] = []
  for (let at = $pos.index(); at < parent.childCount; at++) {
    const { invisibleMarker, label } = parent.child(at).attrs
    if (!invisibleMarker || !/^w:(?!customXml).*(?:Start|End|Err)$/.test(label)) break
    marks.push(parent.child(at))
  }
  return marks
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
    const between = rangeEndsAt($after)
    const next = $after.parent.maybeChild($after.index() + between.length)
    if (next && isParagraph(next) && (node.content.size || !between.length)) {
      if (between.length) tr.delete($after.pos, $after.pos + Fragment.from(between).size)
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
    if (empty && (next || (before && isParagraph(before)))) tr.delete(pos, $after.pos)
    else tr.setNodeMarkup(pos, undefined, { ...node.attrs, paraMarkIns: null, paraMarkDel: null })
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
  const { prChange, colspan } = doc.nodeAt(r.from)!.attrs
  if (!prChange.old?.colspan) return !!prChange.old
  let pos = r.to
  for (let i = colspan; i < prChange.old.colspan; i++) {
    const added = ranges.find((change) => change.from === pos && change.kind === 'cellIns')
    if (!added || splitStart(doc.resolve(pos)) !== r.from) return false
    pos = added.to
  }
  return true
}

function splitStart(at: ResolvedPos): number | null {
  for (let i = at.index(); i > 0;) {
    const { colspan, rowspan, cellRevision } = at.parent.child(i).attrs
    if (colspan !== 1 || rowspan !== 1 || cellRevision?.kind !== 'ins') break
    const head = at.parent.child(--i).attrs
    if (head.rowspan === 1 && head.prChange?.old?.colspan >= head.colspan + at.index() - i)
      return at.posAtIndex(i)
  }
  return null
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
  ranges: RevisionRange[],
  mode: 'accept' | 'reject',
  /** Accept All or Reject All: an insertion under a deletion goes with it */
  all = false,
  /** goes on from it: `ranges` are of its document */
  tr = editor.state.tr,
): void {
  if (ranges.length === 0 && !tr.steps.length) return
  const { doc } = tr
  const { state } = editor
  const start = tr.steps.length
  const moved = () => tr.mapping.slice(start)
  tr.setMeta(TRACK_IGNORE, true)
  const marks: SettledMark[] = []
  const isFormat = ({ kind }: RevisionRange) => kind === 'rPrChange' || kind === 'tablePrChange'
  const formats = ranges.filter(isFormat)
  const others = ranges.filter((r) => !isFormat(r)).sort((a, b) => b.from - a.from)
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

    const split =
      r.kind === 'cellIns' && mode === 'reject' ? splitStart(tr.doc.resolve(r.from)) : null
    if (r.kind === 'tablePrChange' || split !== null) {
      const from = split ?? r.from
      const node = tr.doc.nodeAt(from)!
      const { old, cells } = node.attrs.prChange
      if (mode === 'reject') {
        if (!old || (old.colspan && split === null)) continue
        if (split !== null) {
          tr.delete(r.from, to)
          const colspan = node.attrs.colspan + 1
          if (colspan < old.colspan) {
            const colwidth = old.colwidth && old.colwidth.slice(0, colspan)
            tr.setNodeMarkup(from, undefined, { ...node.attrs, colspan, colwidth })
            continue
          }
        }
        if (cells)
          node.descendants(({ attrs }, pos) => {
            const look = cells[attrs.cellPlace]
            if (look) tr.setNodeMarkup(from + 1 + pos, undefined, { ...attrs, ...look })
            return attrs.cellPlace === undefined
          })
      }
      const part = RAW_PROPS[node.type.name as keyof typeof RAW_PROPS]
      const raw = part && resolvePropChangeXml(node.attrs[part[0]] ?? '', part[1], mode)
      tr.setNodeMarkup(from, undefined, {
        ...node.attrs,
        ...(mode === 'reject' && old),
        ...(part ? { [part[0]]: raw || null } : { tblPrSettled: mode }),
        prChange: null,
      })
      if (mode === 'reject' && ('heightTwips' in old || 'heightRule' in old))
        updateClips(tr, tr.doc.resolve(from))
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
        else tr.delete(r.from, to)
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
        settleWithin(tr, r.from, node, revKind, r.author)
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
  if (tr.docChanged) editor.view.dispatch(tr)
}
