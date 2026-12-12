// SPDX-License-Identifier: Apache-2.0
/**
 * Ranges an op may qualify with a sheet name (docs/spec/sheets-agent.md, Pivot cells, sheet
 * references and op errors): `addPivot.sourceRange`, `addChart.dataRange` and a `listRef`
 * rule's `range`. The CLI
 * and the in-app agent both resolve them here, before the workbook DSL validates the op.
 */
import { didYouMean } from '@gladoffice/platform/op-catalog'
import {
  formatSheetQualifier,
  splitSheetLocation,
} from '@gladoffice/xlsx-gateway/gateway/sheet-references'
import { sheetOpName } from './op-catalog'

const PLAIN_RANGE = /^[A-Z]{1,3}[1-9][0-9]{0,6}(:[A-Z]{1,3}[1-9][0-9]{0,6})?$/

export interface SheetRef {
  id: string
  name: string
}

/** `sheet` is set when the named sheet does not exist, `guess` to the closest one. */
export class SheetRefError extends Error {
  constructor(
    message: string,
    readonly sheet?: string,
    readonly guess?: string,
  ) {
    super(message)
    this.name = 'SheetRefError'
  }
}

function qualified(
  ref: string,
  field: string,
  sheets: readonly SheetRef[],
): { sheet: SheetRef; range: string } | null {
  const split = splitSheetLocation(ref)
  const range = (split ? split.target : ref).replaceAll('$', '').toUpperCase()
  if (!PLAIN_RANGE.test(range) || split?.sheet === '')
    throw new SheetRefError(
      `${field}: expected a cell or range such as A1:E10 or Sheet!A1:E10, got "${ref}"`,
    )
  if (!split) return null
  const wanted = split.sheet
  const sheet =
    sheets.find((s) => s.name === wanted) ??
    sheets.find((s) => s.name.toLowerCase() === wanted.toLowerCase())
  if (!sheet) {
    const guess = didYouMean(
      wanted,
      sheets.map((s) => s.name),
    )
    throw new SheetRefError(
      `${field}: sheet not found: ${wanted}${guess ? ` (did you mean "${guess}"?)` : ''}`,
      wanted,
      guess,
    )
  }
  return { sheet, range }
}

/**
 * The op with its qualified range resolved: a pivot reads its source from the named sheet (its
 * `sheetId`, which must agree with one the caller gave), a list keeps the sheet quoted as a
 * formula needs it. Takes the canonical or the engine op name.
 */
export function resolveSheetRanges<T extends Record<string, unknown>>(
  op: T,
  sheets: readonly SheetRef[],
): T {
  const name = typeof op.op === 'string' ? sheetOpName(op.op) : ''
  const field = name === 'addPivot' ? 'sourceRange' : name === 'addChart' ? 'dataRange' : null
  const ref = field ? op[field] : undefined
  if (field && typeof ref === 'string') {
    if (field === 'dataRange' && ref.includes(','))
      throw new SheetRefError(
        `dataRange: a chart reads one block of cells, got "${ref}"; add it from one block (A1:B5), then point series at the other columns with editChart seriesData`,
      )
    const hit = qualified(ref, field, sheets)
    if (!hit) return op
    if (typeof op.sheetId === 'string' && op.sheetId !== hit.sheet.id) {
      const own = sheets.find((s) => s.id === op.sheetId)?.name ?? op.sheetId
      throw new SheetRefError(
        `${field} names sheet ${hit.sheet.name} but the op's sheet is ${own}; leave out one of them`,
      )
    }
    return { ...op, sheetId: hit.sheet.id, [field]: hit.range }
  }
  const rule = name === 'setDataValidation' ? (op.validation as Record<string, unknown>) : null
  if (rule?.kind === 'listRef' && typeof rule.range === 'string') {
    const hit = qualified(rule.range, 'validation.range', sheets)
    if (!hit) return op
    return {
      ...op,
      validation: { ...rule, range: `${formatSheetQualifier(hit.sheet.name)}!${hit.range}` },
    }
  }
  return op
}
