// SPDX-License-Identifier: Apache-2.0
import { applyRowAttributes } from './batched-ops'

const COLUMN = /<filterColumn\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filterColumn>)/g

export const columnsOf = (filter: string) =>
  Array.from(filter.matchAll(COLUMN), ([, attributes = '', criteria = '']) => ({
    id: Number(/\bcolId="(\d+)"/.exec(attributes)?.[1]),
    attributes: attributes.trimEnd(),
    criteria,
  }))
const refOf = (filter: string) => /\bref="([^"]*)"/.exec(filter)?.[1]

/** The filter `written` with the hidden buttons and the sort of the file's own one over the
 *  same cells: no grid or command here holds either, and neither hides a row. */
export function keepFilterParts(file: string, written: string): string {
  if (refOf(file) !== refOf(written)) return written
  const buttons = columnsOf(file).filter(({ attributes }) => attributes.includes('Button='))
  const rest = (/^<[^>]*[^/]>([\s\S]*)<\//.exec(file)?.[1] ?? '').replace(COLUMN, '')
  if (buttons.length === 0 && rest === '') return written
  const columns = new Map(buttons.map((column) => [column.id, { ...column, criteria: '' }]))
  for (const column of columnsOf(written))
    columns.set(column.id, {
      ...column,
      attributes: columns.get(column.id)?.attributes ?? column.attributes,
    })
  const inside = [...columns.values()]
    .sort((left, right) => left.id - right.id)
    .map(({ attributes, criteria }) => `<filterColumn${attributes}>${criteria}</filterColumn>`)
    .join('')
  return `<autoFilter ref="${refOf(written)}">${inside}${rest}</autoFilter>`
}

/// Declarative row visibility inside the filter's data rows: listed rows are
/// hidden, every other row in the span is unhidden (matching how Excel
/// re-evaluates a filter). The header row is never touched.
export function applyRowVisibility(
  worksheetXml: string,
  range: { readonly startRow: number; readonly endRow: number },
  hiddenRows: readonly number[],
): string {
  const kind = 'set-rows-hidden'
  const start = range.startRow + 1
  return applyRowAttributes(worksheetXml, [
    { kind, start, end: range.endRow, hidden: false },
    ...hiddenRows
      .filter((row) => row >= start && row <= range.endRow)
      .map((row) => ({ kind, start: row, end: row, hidden: true }) as const),
  ])
}
