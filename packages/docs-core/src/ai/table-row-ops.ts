// SPDX-License-Identifier: Apache-2.0
import type { Op, OpResult, RunEnv } from './ops'
import type { MoreOpRun } from './more-op-catalog'
import { checkHex, normalizeHex, validateShape } from './ops/validate'
import { markChanged, matchTarget } from './ops/targets'
import { parseMargin, parseTableLength, resolveTable, type TableOpHelpers } from './table-ops'
import { runCellCommand } from './table-cells'
import { checkRange, rectOf, type CellRange } from '../editor/table-grid'
import { deleteCells, setRowProps } from '../editor/table-ops'

const helpers: TableOpHelpers = { validateShape, matchTarget, markChanged, normalizeHex, checkHex }

/**
 * Table Properties for apply_ops (docs/spec/docs-shared-agent.md, Editor commands as tools):
 * Row › Specify height, and the table's alignment, default cell margins and row breaking, the
 * same patches the dialog writes. Loaded on use, like the list ops.
 */

const RULES = ['atLeast', 'exact'] as const

function validate(op: Op, where: string): string | null {
  if (op.height === undefined)
    return `${where}: height is required (twips, a length, or null for automatic)`
  if (op.height !== null && parseTableLength(op.height) === undefined)
    return `${where}: height must be positive twips or a length like "1cm" (or null for automatic)`
  if (op.rule !== undefined && !RULES.includes(op.rule as never))
    return `${where}: rule must be "atLeast" or "exact"`
  if (op.rows !== undefined) {
    const r = op.rows as { from?: unknown; to?: unknown } | null
    const index = (v: unknown) => Number.isInteger(v) && Number(v) >= 0
    if (!r || !index(r.from) || !index(r.to) || Number(r.to) < Number(r.from))
      return `${where}: rows must be { from, to } with 0 <= from <= to (0-based)`
  }
  return null
}

function runSetTableRowHeight(op: Op, env: RunEnv): OpResult {
  const hit = resolveTable(op, env, helpers)
  if (!hit) return { op: op.op, matched: 0, changed: 0, skippedProtected: 0 }
  const { pos, map } = hit
  const rows = (op.rows as { from: number; to: number } | undefined) ?? {
    from: 0,
    to: map.height - 1,
  }
  if (rows.to >= map.height)
    throw new Error(`${op.op}: rows.to ${rows.to} out of range (0-${map.height - 1})`)
  const height = op.height === null ? null : Math.round(parseTableLength(op.height)!)
  const patch = {
    heightTwips: height,
    heightRule: height === null ? null : ((op.rule as string | undefined) ?? 'atLeast'),
  }
  const before = env.tr.doc.nodeAt(pos)
  const rect = { left: 0, right: map.width, top: rows.from, bottom: rows.to + 1 }
  runCellCommand(env, pos, rect, setRowProps(patch, rect))
  const changed = !env.tr.doc.nodeAt(pos)!.eq(before!)
  if (changed) markChanged(env.tr, pos, env.ctx)
  return { op: op.op, matched: 1, changed: changed ? 1 : 0, skippedProtected: 0 }
}

/** checks and changes of setTableRowHeight (its catalog entry: more-op-catalog.ts) */
const TABLE_ALIGNS = ['left', 'center', 'right']
const MARGIN_SIDES = ['top', 'right', 'bottom', 'left'] as const
/** Word's default cell margins (twips) when the table names none */
const DEFAULT_MARGINS = { top: 0, right: 108, bottom: 0, left: 108 }

function validateProperties(op: Op, where: string): string | null {
  if (op.align !== undefined && !TABLE_ALIGNS.includes(op.align as string))
    return `${where}: align must be left, center or right`
  if (op.cellMargins !== undefined) {
    const margins = op.cellMargins as Record<string, unknown> | null
    if (!margins || typeof margins !== 'object' || !Object.keys(margins).length)
      return `${where}: cellMargins must be { top?, right?, bottom?, left? }`
    for (const [side, value] of Object.entries(margins)) {
      if (!MARGIN_SIDES.includes(side as never))
        return `${where}: unknown cellMargins side "${side}"; allowed: ${MARGIN_SIDES.join(', ')}`
      if (Number.isNaN(parseMargin(value)))
        return `${where}: cellMargins.${side} must be 0 or more twips, or a length like "0.2cm"`
    }
  }
  for (const key of ['rightToLeft', 'allowRowBreak'])
    if (op[key] !== undefined && typeof op[key] !== 'boolean')
      return `${where}: ${key} must be a boolean`
  if (['align', 'rightToLeft', 'cellMargins', 'allowRowBreak'].every((k) => op[k] === undefined))
    return `${where}: give at least one of align, rightToLeft, cellMargins, allowRowBreak`
  return null
}

function runSetTableProperties(op: Op, env: RunEnv): OpResult {
  const hit = resolveTable(op, env, helpers)
  if (!hit) return { op: op.op, matched: 0, changed: 0, skippedProtected: 0 }
  const { pos, map } = hit
  const before = env.tr.doc.nodeAt(pos)!
  const patch: Record<string, unknown> = {}
  if (op.align !== undefined) patch.tblAlign = op.align
  if (op.rightToLeft !== undefined) patch.bidiVisual = op.rightToLeft
  if (op.cellMargins !== undefined) {
    const given = op.cellMargins as Record<string, unknown>
    const margins = { ...DEFAULT_MARGINS, ...(before.attrs.cellMar ?? {}) }
    for (const side of MARGIN_SIDES)
      if (given[side] !== undefined) margins[side] = Math.round(parseMargin(given[side]))
    Object.assign(patch, { cellMar: margins, cellMarEdited: true })
  }
  if (Object.keys(patch).length) env.tr.setNodeMarkup(pos, undefined, { ...before.attrs, ...patch })
  if (op.allowRowBreak !== undefined) {
    const rect = { left: 0, right: map.width, top: 0, bottom: map.height }
    runCellCommand(
      env,
      pos,
      rect,
      setRowProps({ cantSplit: op.allowRowBreak === false, cantSplitEdited: true }),
    )
  }
  const changed = !env.tr.doc.nodeAt(pos)!.eq(before)
  if (changed) markChanged(env.tr, pos, env.ctx)
  return { op: op.op, matched: 1, changed: changed ? 1 : 0, skippedProtected: 0 }
}

const SHIFTS = { left: 'shiftLeft', up: 'shiftUp' } as const

function runDeleteTableCells(op: Op, env: RunEnv): OpResult {
  const hit = resolveTable(op, env, helpers)
  if (!hit) return { op: op.op, matched: 0, changed: 0, skippedProtected: 0 }
  const rect = rectOf(op.range as CellRange, hit.map, op.op)
  const mode = SHIFTS[op.shift as keyof typeof SHIFTS]
  if (!runCellCommand(env, hit.pos, rect, deleteCells(mode)))
    throw new Error(
      `${op.op}: Delete Cells shifts cells only in a table without merged cells; delete whole rows or columns with deleteTableRow / deleteTableColumn`,
    )
  markChanged(env.tr, hit.pos, env.ctx)
  return { op: op.op, matched: 1, changed: 1, skippedProtected: 0 }
}

export const TABLE_ROW_OP_RUNS: Record<string, MoreOpRun> = {
  deleteTableCells: {
    validate(op, where) {
      const shape = validateShape(op, this, where) ?? checkRange(op.range, where, 'range')
      if (shape) return shape
      return Object.hasOwn(SHIFTS, op.shift as string)
        ? null
        : `${where}: shift must be "left" or "up"`
    },
    apply: runDeleteTableCells,
  },
  setTableRowHeight: {
    validate(op, where) {
      return validateShape(op, this, where) ?? validate(op, where)
    },
    apply: runSetTableRowHeight,
  },
  setTableProperties: {
    validate(op, where) {
      return validateShape(op, this, where) ?? validateProperties(op, where)
    },
    apply: runSetTableProperties,
  },
}
