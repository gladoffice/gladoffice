// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Target, Op, OpDef } from '../ops'
import { targetIdList } from '../block-ids'
import { checkRange } from '../../editor/table-grid'

// What every op is checked for, the ribbon's too, which Docs opens with; the checks of the
// model's fields are in validate.ts and load on use (docs/spec/quality.md, Budgets).

const NODE_TYPES = ['docHeading', 'docParagraph', 'docListItem', 'image', 'table'] as const
const TARGET_FIELDS = [
  'nodeType',
  'headingLevel',
  'containsText',
  'matchCase',
  'blockIndexes',
  'id',
  'cells',
  'scope',
  'range',
]
const CELL_TEXT_OPS = ['setFont', 'setParagraphFormat']

function validateTarget({ op: name, target }: Op, where: string): string | null {
  if (!target || typeof target !== 'object') return `${where}: missing target`
  const tg = target as Target
  const unknown = Object.keys(tg).filter((k) => !TARGET_FIELDS.includes(k))
  if (unknown.length)
    return `${where}: unknown target field(s) ${unknown.join(', ')}; allowed: ${TARGET_FIELDS.join(', ')}`
  if (tg.nodeType !== undefined && !NODE_TYPES.includes(tg.nodeType)) {
    return `${where}: unknown nodeType "${String(tg.nodeType)}"`
  }
  if (
    tg.headingLevel !== undefined &&
    (!Number.isInteger(tg.headingLevel) || tg.headingLevel < 1 || tg.headingLevel > 6)
  ) {
    return `${where}: headingLevel must be an integer between 1 and 6`
  }
  if (
    tg.blockIndexes !== undefined &&
    (!Array.isArray(tg.blockIndexes) || tg.blockIndexes.some((i) => !Number.isInteger(i) || i < 0))
  ) {
    return `${where}: blockIndexes must be an array of non-negative integers`
  }
  if (tg.id !== undefined) {
    const ids = targetIdList(tg.id)
    if ('error' in ids) return `${where}: ${ids.error}`
  }
  if (tg.range !== undefined) {
    const r = tg.range as { from?: unknown; to?: unknown } | null
    if (!r || typeof r.from !== 'number' || typeof r.to !== 'number' || r.from > r.to) {
      return `${where}: range must be { from, to } positions with from ≤ to`
    }
  }
  if (tg.cells !== undefined) {
    const cells = checkRange(tg.cells, where, 'target.cells')
    if (cells) return cells
    if (!CELL_TEXT_OPS.includes(name))
      return `${where}: target.cells is for ${CELL_TEXT_OPS.join(' and ')}; the table ops take "range"`
  }
  const hasCondition =
    tg.nodeType !== undefined ||
    tg.headingLevel !== undefined ||
    tg.id !== undefined ||
    typeof tg.containsText === 'string' ||
    (Array.isArray(tg.blockIndexes) && tg.blockIndexes.length > 0) ||
    tg.scope === 'selection' ||
    tg.range !== undefined
  if (!hasCondition) return `${where}: target requires at least one condition`
  return null
}

export function validateShape(
  op: Op,
  def: Pick<OpDef, 'target' | 'keys'>,
  where: string,
): string | null {
  if (def.target === 'none' && op.target !== undefined) {
    return `${where}: does not take a target`
  }
  if (def.target === 'required' || op.target !== undefined) {
    const error = validateTarget(op, where)
    if (error) return error
  }
  const unknown = Object.keys(op).filter(
    (k) => k !== 'op' && k !== 'target' && !def.keys.includes(k),
  )
  if (unknown.length > 0) {
    return `${where}: unknown field(s) ${unknown.join(', ')}; allowed: ${def.keys.join(', ')}`
  }
  return null
}
