// SPDX-License-Identifier: Apache-2.0
import type { Op, OpDef, OpResult, RunEnv } from './ops'
import { checkHex, normalizeHex, validateShape } from './ops/validate'
import { markChanged, matchTarget } from './ops/targets'
import { parseTableLength, resolveTable, type TableOpHelpers } from './table-ops'
import { runCellCommand } from './table-cells'
import { setRowProps } from '../editor/table-ops'

const helpers: TableOpHelpers = { validateShape, matchTarget, markChanged, normalizeHex, checkHex }

/**
 * Row height for apply_ops (docs/spec/docs-shared-agent.md, Editor commands as tools): Table
 * Properties › Row › Specify height, the same `setRowProps` patch the dialog writes.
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
  runCellCommand(env, pos, rect, setRowProps(patch))
  const changed = !env.tr.doc.nodeAt(pos)!.eq(before!)
  if (changed) markChanged(env.tr, pos, env.ctx)
  return { op: op.op, matched: 1, changed: changed ? 1 : 0, skippedProtected: 0 }
}

export const TABLE_ROW_OP_DEFS: OpDef[] = [
  {
    name: 'setTableRowHeight',
    signature:
      '{ op: "setTableRowHeight", target, height: twips|"1cm"|null, rule?: "atLeast"|"exact", rows?: { from, to: n(0-based) } }  // Table Properties › Row › Specify height on all rows or rows from-to; null = automatic height; rule atLeast (default) grows with the text, exact clips it',
    keys: ['height', 'rule', 'rows'],
    target: 'required',
    validate(op, where) {
      return validateShape(op, this, where) ?? validate(op, where)
    },
    apply: runSetTableRowHeight,
  },
]
