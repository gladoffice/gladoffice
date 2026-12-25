// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Block, Run, TableModel } from '@gladoffice/docx-engine'
import type { RevisionRange } from './revisions'

/**
 * Word's Markup views: Simple Markup (final text + changed-line bars), All
 * Markup (inline revisions), No Markup (as accepted), Original (as rejected).
 */
export type RevisionDisplayMode = 'simple' | 'all' | 'none' | 'original'

/** the view every editor and static renderer draws (setRevisionDisplay in marks.ts switches it) */
export const revisionDisplayState = { mode: 'all' as RevisionDisplayMode, balloons: false }

const HIDDEN_AS_ACCEPTED = new Set<RevisionRange['kind']>([
  'del',
  'both',
  'moveFrom',
  'rowDel',
  'cellDel',
  'blockDel',
])
const HIDDEN_AS_REJECTED = new Set<RevisionRange['kind']>([
  'ins',
  'both',
  'moveTo',
  'rowIns',
  'cellIns',
  'blockIns',
])

/** the revision's text leaves the flow in this view (navigation must fall back to All Markup) */
export function revisionHiddenIn(mode: RevisionDisplayMode, kind: RevisionRange['kind']): boolean {
  if (mode === 'all') return false
  if (mode === 'original') return HIDDEN_AS_REJECTED.has(kind)
  return HIDDEN_AS_ACCEPTED.has(kind)
}

/**
 * Word opens a document that carries tracked changes in Simple Markup; a view
 * the user picked explicitly this session wins over that default.
 */
export function initialMarkupMode(
  current: RevisionDisplayMode,
  userPicked: boolean,
  hasRevisions: boolean,
): RevisionDisplayMode {
  if (userPicked || !hasRevisions) return current
  return current === 'all' ? 'simple' : current
}

const OLD_RUN_FIELDS = [
  'bold',
  'italic',
  'underline',
  'strike',
  'color',
  'sizeHalfPoints',
  'font',
  'fontAscii',
  'charSpacingTwips',
  'charScalePct',
  'highlight',
  'vertAlign',
  'styleId',
] as const

/**
 * A run as Original shows it: a tracked format change rejected. A modeled property the old
 * run properties do not name goes back to the inherited value, like Reject.
 */
export function runAsOriginal(run: Run): Run {
  if (!run.rPrChange) return run
  const old = run.rPrChange.old ?? {}
  const shown: Record<string, unknown> = { ...run }
  delete shown.rPrChange
  for (const field of OLD_RUN_FIELDS) {
    if (old[field] === undefined) delete shown[field]
    else shown[field] = old[field]
  }
  return shown as unknown as Run
}

/** the spec key of the Original view's node decoration on a statically drawn protected block */
export const REVISION_ORIGINAL_SPEC = 'revisionOriginal'

const formatRevisionSeen = new WeakMap<object, boolean>()

function holdsFormatRevision(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(holdsFormatRevision)
  if ('rPrChange' in value && value.rPrChange) return true
  return Object.values(value).some(holdsFormatRevision)
}

/**
 * A protected block's or nested table's statically drawn parts (a table, a text box no
 * editor is mounted in) carry a tracked format change. Attrs never change in place.
 */
export function protectedHasFormatRevision(attrs: Record<string, unknown>): boolean {
  let seen = formatRevisionSeen.get(attrs)
  if (seen === undefined) {
    const boxes = Array.isArray(attrs.textboxes) ? attrs.textboxes : []
    const staticBoxes = boxes.filter((box: { readOnly?: boolean } | null) => box?.readOnly)
    seen = holdsFormatRevision([staticBoxes, attrs.table, attrs.model])
    formatRevisionSeen.set(attrs, seen)
  }
  return seen
}

export function tableHasRevisions(table: TableModel): boolean {
  if (table.rowRevisions?.some((r) => r)) return true
  for (const row of table.rows) {
    for (const cell of row) {
      if (cell.cellRevision) return true
      for (const p of cell.richParas ?? []) {
        if (p.runs.some((r) => r.ins || r.del || r.rPrChange)) return true
      }
      if (cell.nestedTables?.some(tableHasRevisions)) return true
    }
  }
  return false
}

/** any w:ins / w:del / w:rPrChange / w:pPrChange (incl. moves, row/cell/block revisions) in the parsed body */
export function blocksHaveRevisions(blocks: Block[]): boolean {
  for (const b of blocks) {
    if (b.pPrChangeInfo || b.paraMarkIns || b.paraMarkDel || b.moveRevision || b.blockRevision)
      return true
    if (b.runs?.some((r) => r.ins || r.del || r.rPrChange)) return true
    if (b.table && tableHasRevisions(b.table)) return true
  }
  return false
}
