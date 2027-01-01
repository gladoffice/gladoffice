// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmDocNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { findComposed } from '@gladoffice/platform/composed-text'
import { liveText } from '../doc-utils'
import { runPicturesIn } from '../../editor/run-picture'
import { cellsInRect, rectOf } from '../../editor/table-grid'
import type { Target, Op, OpContext, SelRange } from '../ops'

/** the changed-block highlight belongs to AI edits only */
export const wantsAiMark = (ctx: OpContext): boolean => ctx.markAi ?? ctx.source !== 'ui'

// ---- target matching ----

export interface TopBlock {
  index: number
  pos: number
  node: PmDocNode
  /** absolute range of the selected characters inside this block (partial selection); run-level ops stay inside it */
  clip?: SelRange
  /** the cells of a table that target.cells names, by their place in the table */
  cells?: Set<number>
}

export function topLevelBlocks(doc: PmDocNode): TopBlock[] {
  const out: TopBlock[] = []
  let index = 0
  doc.forEach((node, offset) => {
    out.push({ index, pos: offset, node })
    index++
  })
  return out
}

export function blockText(node: PmDocNode): string {
  if (node.type.name === 'docProtected') {
    return [node.attrs.label, node.attrs.previewText].filter(Boolean).join(' ')
  }
  // match against current content only, or targets would hit already-deleted revision text
  return liveText(node)
}

/** The blocks of a target whose ids, kinds of paragraph and heading levels withBlockIndexes resolved. */
export function matchTarget(doc: PmDocNode, target: Target, sel: SelRange): TopBlock[] {
  return topLevelBlocks(doc).filter((b) => {
    if (target.blockIndexes && !target.blockIndexes.includes(b.index)) return false
    if (target.nodeType === 'image') {
      if (b.node.type.name !== 'docProtected' || b.node.attrs.blockType !== 'image') return false
    } else if (target.nodeType === 'table') {
      if (b.node.type.name !== 'docTable') return false
    }
    if (target.cells && b.node.type.name !== 'docTable') return false
    if (target.containsText) {
      const matchCase = target.matchCase !== false
      if (!findComposed(blockText(b.node), target.containsText, matchCase).length) return false
    }
    const scoped = scopedRange(target, sel)
    if (scoped) {
      const from = b.pos
      const to = b.pos + b.node.nodeSize
      const overlaps = to > scoped.from && from < scoped.to
      const caretInside = scoped.from === scoped.to && scoped.from >= from && scoped.from <= to
      if (!overlaps && !caretInside) return false
      if (overlaps && scoped.from < scoped.to && b.node.isTextblock) {
        const contentFrom = from + 1
        const contentTo = contentFrom + b.node.content.size
        const clipFrom = Math.max(scoped.from, contentFrom)
        const clipTo = Math.min(scoped.to, contentTo)
        if (clipFrom > contentFrom || clipTo < contentTo) b.clip = { from: clipFrom, to: clipTo }
      }
    }
    // last: a table another condition leaves out may be too small for the range
    if (target.cells) {
      const map = TableMap.get(b.node)
      b.cells = new Set(cellsInRect(map, rectOf(target.cells, map, 'target.cells')))
    }
    return true
  })
}

/** the range a selection-style target resolves against: an explicit range, else the (frozen or live) selection */
export function scopedRange(target: Target, sel: SelRange): SelRange | null {
  if (target.range) return target.range
  return target.scope === 'selection' ? sel : null
}

/** a selection of several cells is known by its first one alone: an op on its text would stop there */
export function refuseCells(op: string, scoped: SelRange | null, sel: SelRange): void {
  if (scoped === sel && sel.cells)
    throw new Error(
      `${op}: several table cells are selected; select text in one cell, or target the table`,
    )
}

/** the editable run pictures (or the `wanted`) of a matched block an op reaches: with a selection
 *  scope or a range, only those inside it */
export function scopedRunPictures(
  block: TopBlock,
  target: Target,
  sel: SelRange,
  wanted?: (node: PmDocNode) => boolean,
): { pos: number; node: PmDocNode }[] {
  const scoped = scopedRange(target, sel)
  return runPicturesIn(block.node, block.pos, wanted).filter(
    ({ pos }) => !scoped || scoped.from === scoped.to || (pos >= scoped.from && pos < scoped.to),
  )
}

const PARAGRAPH_TYPES = new Set(['docParagraph', 'docHeading', 'docListItem'])

interface ParagraphHit {
  node: PmDocNode
  pos: number
}

/**
 * Paragraph-like nodes an op formats inside a matched block: the block itself
 * when it is a text block; for containers (tables) the nested paragraphs, kept
 * to the scoped range when the target is selection-based — the ribbon's
 * "align" inside a table cell must reach that cell's paragraph only.
 */
export function paragraphsIn(b: TopBlock, scoped: SelRange | null): ParagraphHit[] {
  if (b.node.type.name === 'docProtected') return []
  if (b.node.isTextblock) return [{ node: b.node, pos: b.pos }]
  const hits: ParagraphHit[] = []
  b.node.descendants((node, offset) => {
    if (b.cells && /^docTable(?:Cell|Header)$/.test(node.type.name) && !b.cells.has(offset))
      return false
    if (!PARAGRAPH_TYPES.has(node.type.name)) return true
    const pos = b.pos + 1 + offset
    const end = pos + node.nodeSize
    if (scoped) {
      const overlaps = end > scoped.from && pos < scoped.to
      const caretInside = scoped.from === scoped.to && scoped.from >= pos && scoped.from <= end
      if (!overlaps && !caretInside) return false
    }
    hits.push({ node, pos })
    return false
  })
  return hits
}

/** true when [from, to) lies inside the block's selected span (no clip = whole block is fair game) */
export function insideClip(b: TopBlock, from: number, to: number): boolean {
  return !b.clip || (from >= b.clip.from && to <= b.clip.to)
}

export const targetOf = (op: Op): Target => op.target as Target

// ---- executors (each reads tr.doc fresh, so sequential ops compose) ----

export const BOOL_MARK_TYPES: Record<string, string> = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strike: 'strike',
}

/** attrs for a block the op changed: the AI highlight rides along unless the caller opted out */
export function changedAttrs(
  ctx: OpContext,
  attrs: Record<string, unknown>,
): Record<string, unknown> {
  return wantsAiMark(ctx) ? { ...attrs, aiChanged: true } : attrs
}

export function markChanged(tr: Transaction, pos: number, ctx: OpContext): void {
  if (!wantsAiMark(ctx)) return
  const node = tr.doc.nodeAt(pos)
  if (node) tr.setNodeMarkup(pos, undefined, { ...node.attrs, aiChanged: true })
}
