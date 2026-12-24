// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Accept and Reject (docs-word-fidelity.md, 10): first what stands in the paragraphs, then their
// marks, each of which is the end of its paragraph.
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { renumberAfterLoss } from '../ai/note-ops'
import {
  markRevision,
  PARAGRAPH_FORMAT_FIELDS,
  PARAGRAPH_NODE_TYPES,
  PARAGRAPH_STRUCTURE_FIELDS,
  type RevisionRange,
  stripTrackMarker,
  TEXT_STYLE_FIELDS,
  TRACK_IGNORE,
} from './revision-fields'

/** a paragraph mark that is settled; `end`: the end of its text in the document before */
interface SettledMark {
  end: number
  /** the mark goes: its paragraph joins the next */
  goes: boolean
  /** the change it no longer has when it stays */
  attr: 'paraMarkIns' | 'paraMarkDel'
}

/** what stands at a paragraph's ends: a join keeps those of both */
const ANCHORS = ['bookmarks', 'hiddenBookmarks', 'commentStarts', 'commentEnds'] as const

const isParagraph = (node: PmNode | null | undefined): node is PmNode =>
  !!node && PARAGRAPH_NODE_TYPES.has(node.type.name)

/** The attributes of `first` joined with `last`: Word keeps those of the last mark. */
function joinedAttrs(first: PmNode, last: PmNode) {
  const attrs: Record<string, unknown> = { ...last.attrs }
  for (const name of ANCHORS) {
    const both = new Set<string>([...(first.attrs[name] ?? []), ...(last.attrs[name] ?? [])])
    attrs[name] = both.size ? [...both] : null
  }
  // a section keeps its break: its page setup is the original paragraph's (save-plan.ts)
  if (first.attrs.sectionBreak && !last.attrs.sectionBreak) {
    attrs.sectionBreak = true
    attrs.docxIndex = first.attrs.docxIndex
  }
  return attrs
}

/** A paragraph tracked as a whole takes its change on its content and mark: it is joined to live text. */
function byParts(tr: Transaction, pos: number): void {
  const node = tr.doc.nodeAt(pos)
  if (!isParagraph(node) || !node.attrs.blockRevision) return
  const attrs: Record<string, unknown> = { ...node.attrs, blockRevision: null }
  for (let change = node.attrs.blockRevision; change; change = change.over) {
    const { kind, author, date = null, id = null } = change
    tr.addMark(
      pos + 1,
      pos + node.nodeSize - 1,
      tr.doc.type.schema.marks[kind]!.create({ author, date, id }),
    )
    attrs[kind === 'ins' ? 'paraMarkIns' : 'paraMarkDel'] = JSON.stringify({ author, date, id })
  }
  tr.setNodeMarkup(pos, undefined, attrs)
}

function settleMarks(tr: Transaction, marks: SettledMark[]): void {
  // last first: a paragraph joins one that has already taken what follows it
  for (const { end, goes, attr } of [...marks].sort((a, b) => b.end - a.end)) {
    const at = tr.mapping.mapResult(end, -1)
    if (at.deletedAcross) continue
    const $end = tr.doc.resolve(at.pos)
    const node = $end.parent
    const pos = $end.before()
    if (!goes) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, [attr]: null })
      continue
    }
    const $after = tr.doc.resolve($end.after())
    byParts(tr, $after.pos)
    const next = $after.nodeAfter && tr.doc.nodeAt($after.pos)
    if (isParagraph(next)) {
      tr.setNodeMarkup(pos, next.type, joinedAttrs(node, next))
      tr.join($after.pos)
      continue
    }
    // nothing to join, before a table or at the very end: an empty paragraph goes, unless its
    // container needs it (a cell ends with a paragraph)
    const before = tr.doc.resolve(pos).nodeBefore
    if (!node.content.size && (next || isParagraph(before))) tr.delete(pos, $after.pos)
    else tr.setNodeMarkup(pos, undefined, { ...node.attrs, paraMarkIns: null, paraMarkDel: null })
  }
}

export function applyRevisions(
  editor: Editor,
  ranges: RevisionRange[],
  mode: 'accept' | 'reject',
  /** Accept All or Reject All: an insertion under a deletion goes with it */
  all = false,
): void {
  if (ranges.length === 0) return
  const { state } = editor
  const tr = state.tr
  tr.setMeta(TRACK_IGNORE, true)
  const marks: SettledMark[] = []
  // reverse order keeps earlier positions valid while later ranges mutate
  for (const r of [...ranges].sort((a, b) => b.from - a.from)) {
    // changes inside it, settled above, may have made it shorter
    const to = tr.mapping.map(r.to, -1)
    if (r.kind === 'blockIns' || r.kind === 'blockDel') {
      const revisionKind = r.kind === 'blockIns' ? 'ins' : 'del'
      const nodePos = tr.mapping.map(r.from, -1)
      const node = tr.doc.nodeAt(nodePos)
      if (!node) continue
      const over = node.attrs.blockRevision?.over ?? null
      const removeNode =
        mode === 'accept' ? revisionKind === 'del' : revisionKind === 'ins' || (all && over)
      if (removeNode) {
        if (tr.doc.childCount > 1) tr.delete(nodePos, nodePos + node.nodeSize)
      } else {
        tr.setNodeMarkup(nodePos, undefined, { ...node.attrs, blockRevision: over })
        // text of the same kind inside is no change of its own (collectRevisions leaves it out)
        tr.removeMark(nodePos, nodePos + node.nodeSize, state.schema.marks[revisionKind])
      }
      continue
    }

    if (r.kind === 'pPrChange') {
      const inside = tr.mapping.mapResult(r.from + 1)
      const nodePos = inside.pos - 1
      const node = inside.deletedAcross ? null : tr.doc.nodeAt(nodePos) // null: gone above
      if (node?.attrs.pPrChange != null) {
        if (mode === 'reject') {
          const oldFormatStr = node.attrs.pPrChange as string
          let old: Record<string, unknown> = {}
          try {
            const info = JSON.parse(oldFormatStr)
            old = (info?.old ?? {}) as Record<string, unknown>
            if (info?.oldAlign !== undefined) old = { ...old, align: info.oldAlign }
          } catch {
            /* ignore */
          }
          const oldFormat = (
            old.format && typeof old.format === 'object' ? old.format : old
          ) as Record<string, unknown>
          const restore: Record<string, unknown> = {}
          for (const field of PARAGRAPH_FORMAT_FIELDS) restore[field] = oldFormat[field] ?? null
          const hasStructureSnapshot = typeof old.type === 'string'
          if (hasStructureSnapshot) {
            for (const field of PARAGRAPH_STRUCTURE_FIELDS) restore[field] = old[field] ?? null
          }
          const oldTypeName = typeof old.type === 'string' ? old.type : node.type.name
          const oldType = state.schema.nodes[oldTypeName] ?? node.type
          tr.setNodeMarkup(nodePos, oldType, { ...node.attrs, pPrChange: null, ...restore })
        } else {
          // accept: just clear the pPrChange attr (keep current format)
          tr.setNodeMarkup(nodePos, undefined, { ...node.attrs, pPrChange: null })
        }
      }
      continue
    }

    if (r.kind === 'rPrChange') {
      // accept = keep the current format; reject = restore the pre-revision modeled format subset.
      // Both clear the rprChange mark and strip the w:rPrChange record from rawRPr (takes effect on save)
      state.doc.nodesBetween(r.from, r.to, (node, pos) => {
        if (!node.isText) return
        const from = Math.max(pos, r.from)
        const to = Math.min(pos + node.nodeSize, r.to)
        const rpr = node.marks.find((m) => m.type.name === 'rprChange')
        const ts = node.marks.find((m) => m.type.name === 'docTextStyle')
        if (mode === 'reject' && rpr) {
          const old = (rpr.attrs.old ?? {}) as Record<string, unknown>
          for (const flag of ['bold', 'italic', 'underline', 'strike'] as const) {
            const markType = state.schema.marks[flag]
            if (!markType) continue
            if (old[flag]) tr.addMark(from, to, markType.create())
            else tr.removeMark(from, to, markType)
          }
          const tsType = state.schema.marks.docTextStyle
          if (tsType) {
            const baseAttrs = ts ? { ...ts.attrs } : {}
            const nextAttrs: Record<string, unknown> = { ...baseAttrs }
            for (const field of TEXT_STYLE_FIELDS) nextAttrs[field] = old[field] ?? null
            // Reject goes back to the modeled old format. rawRPr contains the new
            // format plus the revision record, so rebuild instead of preserving it.
            nextAttrs.rawRPr = null
            const hasAny = TEXT_STYLE_FIELDS.some(
              (field) => nextAttrs[field] !== null && nextAttrs[field] !== undefined,
            )
            if (ts || hasAny) tr.addMark(from, to, tsType.create(nextAttrs))
          }
        }
        if (ts?.attrs.rawRPr && /<w:rPrChange/.test(String(ts.attrs.rawRPr))) {
          const raw = String(ts.attrs.rawRPr).replace(
            /<w:rPrChange[\s\S]*?<\/w:rPrChange>|<w:rPrChange[^>]*\/>/,
            '',
          )
          // the reject branch already rebuilt docTextStyle above; strip the record here only on accept or when nothing was rebuilt
          const cur = mode === 'reject' ? null : ts
          if (cur) tr.addMark(from, to, cur.type.create({ ...cur.attrs, rawRPr: raw }))
        }
      })
      tr.removeMark(r.from, r.to, state.schema.marks.rprChange)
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
      const removeNode = mode === 'accept' ? revKind === 'del' : revKind === 'ins'
      const node = state.doc.nodeAt(r.from)
      if (!node) continue
      if (removeNode && isRow) {
        // accepting a deleted row / rejecting an inserted row = remove the whole row; if it is the only row, remove the whole table
        const $pos = state.doc.resolve(r.from)
        if ($pos.parent.childCount <= 1) tr.delete($pos.before(), tr.mapping.map($pos.after(), -1))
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
              rowRevision: null,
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
        const markType = state.schema.marks[revKind]
        if (markType) tr.removeMark(r.from + 1, to - 1, markType)
      }
      continue
    }

    // content, and the mark of its paragraph when the range goes past it
    const deletes = r.kind === 'del' || r.kind === 'moveFrom'
    const $from = state.doc.resolve(r.from)
    const insertion =
      state.doc.nodeAt(r.from)?.marks.find((m) => m.type.name === 'ins')?.attrs ??
      markRevision($from.parent, 'ins')
    // rejecting one author's deletion of what another inserted leaves that insertion pending
    const deletionOnly =
      deletes || (r.kind === 'both' && !all && (insertion?.author ?? '') !== r.author)
    const goes = mode === 'accept' ? deletes || r.kind === 'both' : !deletionOnly
    const end = Math.min(r.to, $from.end())
    if (goes) tr.delete(r.from, end)
    else tr.removeMark(r.from, end, state.schema.marks[mode === 'accept' ? 'ins' : 'del'])
    if (r.to > end)
      marks.push({ end, goes, attr: mode === 'accept' ? 'paraMarkIns' : 'paraMarkDel' })
  }
  settleMarks(tr, marks)
  renumberAfterLoss(tr)
  if (tr.docChanged) editor.view.dispatch(tr)
}
