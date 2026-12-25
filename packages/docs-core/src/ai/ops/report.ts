// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as PmDocNode } from '@tiptap/pm/model'
import { t } from '../../i18n/locale'
import { blockNumber } from '../block-numbers'
import { headingLevelOf, type HeadingStyles } from '../../editor/headings'
import { blockRangePositions } from '../doc-utils'
import type { OpContext, OpResult, ExecuteOutcome, SelRange } from '../ops'
import { blockText } from './targets'

// ---- entry point ----

/** frozen scope -> current PM positions: exact positions when captured, else the block range (indexes clamped: AI edits earlier in the run may have shrunk the doc) */
export function frozenSelectionRange(
  editor: Editor,
  frozen: OpContext['selection'],
): SelRange | null {
  if (!frozen) return null
  if (frozen.from !== undefined && frozen.to !== undefined) {
    const size = editor.state.doc.content.size
    const from = Math.min(Math.max(frozen.from, 0), size)
    return { from, to: Math.min(Math.max(frozen.to, from), size) }
  }
  const last = editor.state.doc.childCount - 1
  const start = Math.min(Math.max(frozen.startIndex, 0), last)
  const end = Math.min(Math.max(frozen.endIndex, start), last)
  return blockRangePositions(editor, start, end)
}

export function summarize(results: OpResult[]): string {
  const total = results.reduce((sum, r) => sum + r.changed, 0)
  if (total === 0) {
    const skipped = results.reduce((sum, r) => sum + r.skippedProtected, 0)
    if (skipped > 0) return t('aiCmdNoneSkipped', { count: skipped })
    // blocks were found but needed no edit: say so, or the model retries other selectors.
    // deleteBlocks is the only op whose `matched` includes its tracked-deleted targets;
    // elsewhere skippedDeleted counts hits already left out of `matched`, hence the clamp.
    const unchanged = results.reduce(
      (sum, r) => sum + Math.max(0, r.matched - (r.skippedDeleted ?? 0)),
      0,
    )
    return unchanged > 0 ? t('aiCmdNoneUnchanged', { count: unchanged }) : t('aiCmdNone')
  }
  const parts = results.map((r) => {
    let part: string
    switch (r.op) {
      case 'setFont':
        part = t('aiCmdTextStyle', { count: r.changed })
        break
      case 'setMatchedFont':
        part = t('aiCmdMatchedStyle', { count: r.detail ?? '0', blocks: r.changed })
        break
      case 'setParagraphFormat':
        part = t('aiCmdParaStyle', { count: r.changed })
        break
      case 'setHeadingLevel':
        part = t('aiCmdHeading', { count: r.changed })
        break
      case 'findReplace':
        part = t('aiCmdReplaceAll', {
          count: r.changed,
          detail: r.detail ?? t('aiCmdReplaceFallback'),
        })
        break
      case 'deleteBlocks':
        part = t('aiCmdDeleted', { count: r.changed })
        break
      case 'moveBlocks':
        part = t('aiCmdMoved', { count: r.changed })
        break
      case 'setList':
        part = t('aiCmdToList', { count: r.changed })
        break
      case 'clearList':
        part = t('aiCmdToBody', { count: r.changed })
        break
      case 'setImageProperties':
        part = t('aiCmdImages', { count: r.changed })
        break
      case 'insertToc':
        part = t('aiCmdToc', { count: r.matched })
        break
      case 'applyStyle':
        part = t('aiCmdStyleApplied', { count: r.changed })
        break
      default:
        part = `${r.op}: ${r.changed}`
    }
    if (r.skippedProtected > 0) part += t('aiCmdSkipped', { count: r.skippedProtected })
    return part
  })
  return parts.join(';')
}

/** Ops that change only how blocks look: a long batch of them reads "Formatted …". */
const FORMAT_OPS = new Set([
  'setFont',
  'setMatchedFont',
  'setParagraphFormat',
  'setHeadingLevel',
  'setList',
  'clearList',
  'applyStyle',
  'changeCase',
  'setImageProperties',
  'setTableCellFormat',
  'setTableStyle',
  'setTableLayout',
  'setTableRowHeight',
  'setListLevel',
  'defineList',
  'editListLevel',
  'setNumberingValue',
  'setTabStops',
])
/** More op results than this read as one line in the dock. */
const RECEIPT_PARTS = 3
/**
 * The step summary the dock shows (docs/spec/docs-shared-agent.md, Step summaries): a
 * long batch reads as the number of top-level blocks it changed or removed, not one
 * clause per op; the model still gets every op's result.
 */
export function receipt(
  results: OpResult[],
  summary: string,
  before: PmDocNode,
  after: PmDocNode,
): string {
  if (results.filter((r) => r.changed > 0).length <= RECEIPT_PARTS) return summary
  // unchanged blocks keep their node identity through a transaction
  const kept = new Set<PmDocNode>()
  after.forEach((node) => kept.add(node))
  let count = 0
  before.forEach((node) => {
    if (!kept.has(node)) count++
  })
  const formatting = results.every((r) => r.changed === 0 || FORMAT_OPS.has(r.op))
  return t(formatting ? 'aiCmdFormatted' : 'aiCmdEdited', { count })
}

/** Blocks one changed-block line names before "and N more". */
const REPORT_BLOCKS = 12
const REPORT_TEXT_CHARS = 30

/** a top-level block for the model: its kind and the start of its text */
function describeBlock(node: PmDocNode, styles?: HeadingStyles): string {
  const name = node.type.name
  const level = headingLevelOf(name, node.attrs, styles)
  let kind: string
  if (level) kind = `heading ${level}`
  else if (name === 'docListItem') kind = 'list item'
  else if (name === 'docTable') kind = 'table'
  else if (name === 'docProtected')
    kind = String(node.attrs.label || node.attrs.blockType || 'protected')
  else {
    const style = node.attrs.styleId as string | null
    kind = style && style !== 'Normal' ? `paragraph, style ${style}` : 'paragraph'
  }
  const text = blockText(node).replace(/\s+/g, ' ').trim()
  if (!text || name === 'docTable') return kind
  const clipped = text.length > REPORT_TEXT_CHARS ? `${text.slice(0, REPORT_TEXT_CHARS)}…` : text
  return `${kind} "${clipped}"`
}

/**
 * The top-level blocks an op changed, for the model (docs/spec/docs-shared-agent.md,
 * Block numbers): so a miscounted blockIndexes list shows. Empty when nothing
 * changed or the op added or removed blocks (indexes no longer line up).
 */
export function changedBlocksLine(
  before: PmDocNode,
  after: PmDocNode,
  styles?: HeadingStyles,
): string {
  if (before === after || before.childCount !== after.childCount) return ''
  const changed: string[] = []
  let more = 0
  after.forEach((node, _offset, index) => {
    if (node.eq(before.child(index))) return
    if (changed.length < REPORT_BLOCKS)
      changed.push(`${blockNumber(after, index)} (${describeBlock(node, styles)})`)
    else more++
  })
  return changed.join(', ') + (more > 0 ? ` and ${more} more` : '')
}

export const failure = (error: string): ExecuteOutcome => ({
  ok: false,
  results: [],
  summary: '',
  error,
})
