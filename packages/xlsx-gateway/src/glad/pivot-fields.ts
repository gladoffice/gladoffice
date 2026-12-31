// SPDX-License-Identifier: Apache-2.0
// Which column of its source each field of a PivotTable reads, after columns were put in or taken
// out (docs/spec/editors/spreadsheet-screen.md, A new PivotTable).
import { parseRange } from '../domain/cell-address'
import type { PivotDefinition } from '../gateway/xlsx-pivot'
import { MAX_GRID_ROWS } from '../shared/grid-bounds'
import type { Area } from './move-references'

/** The area a source names; `A:C` has every row. */
export function sourceArea(ref: string): Area {
  const [from, to = from] = ref.split(':')
  return parseRange(/\d/.test(ref) ? ref : `${from}1:${to}${MAX_GRID_ROWS}`)
}

/** What the reader says of a source that is a name: only the editor knows where a table is now. */
export const NAMED_SOURCE = 'the data source uses a defined name, recompute not supported yet'

/** A table as a source: its header row and its data. Excel takes none without a header. */
export const tableSource = (
  { startRow, startColumn, endRow, endColumn }: Area,
  headers: number,
  totals: number,
): Area | undefined =>
  headers === 1 ? { startRow, startColumn, endRow: endRow - totals, endColumn } : undefined

/** Whether deleting these lines takes a source's header row, all its rows of data or all its columns. */
export const takesSource = (
  { startRow, endRow, startColumn, endColumn }: Area,
  axis: string,
  at: number,
  count: number,
): boolean =>
  axis === 'row'
    ? at + count > startRow && (at <= startRow || (at === startRow + 1 && at + count > endRow))
    : at <= startColumn && at + count > endColumn

const nameKey = (text: unknown) =>
  String(text ?? '')
    .trim()
    .toLowerCase()

/** The column each field of a PivotTable has in its source, found by the header as Excel does; null
 *  for one that is gone. A header written anew keeps its field. */
export function sourceColumns(
  names: readonly string[],
  header: readonly unknown[],
): (number | null)[] {
  const labels = header.map(nameKey)
  const known = new Set(names.map(nameKey))
  return names.map((name, at) => {
    const found = labels[at] === nameKey(name) ? at : labels.indexOf(nameKey(name))
    if (found >= 0) return found
    return labels.length === names.length && labels[at] && !known.has(labels[at]!) ? at : null
  })
}

/** The fields of its source a PivotTable shows, sums or filters by. */
export function usedSourceFields(definition: PivotDefinition): Set<number> {
  const { fields, rowFields, colFields, pageFields, dataFields, filters } = definition
  const used = new Set([
    ...rowFields,
    ...colFields,
    ...[...pageFields, ...dataFields, ...filters].map(({ field }) => field),
  ])
  const formulas = fields.flatMap(({ formula }, at) => (used.has(at) && formula ? [formula] : []))
  return new Set(
    fields.flatMap(({ name, formula }, at) =>
      formula === undefined && (used.has(at) || formulas.some((text) => text.includes(name)))
        ? [at]
        : [],
    ),
  )
}

/** The rows of a source with a column for each field, wherever its columns stand now. */
export function sourceByField<T>(
  definition: PivotDefinition,
  rows: readonly (readonly T[])[],
): readonly (readonly (T | string | null)[])[] {
  const fields = definition.fields.filter(({ formula }) => formula === undefined)
  const columns = sourceColumns(
    fields.map(({ name }) => name),
    rows[0] ?? [],
  )
  if (columns.every((column, at) => column === at)) return rows
  const used = usedSourceFields(definition)
  const gone = fields.find((_, at) => columns[at] === null && used.has(at))
  if (gone)
    throw new Error(
      `The source has no column "${gone.name}" any more. Edit the PivotTable without this field.`,
    )
  return rows.map((row, r) =>
    columns.map((column, at) =>
      column === null ? (r === 0 ? fields[at]!.name : null) : row[column]!,
    ),
  )
}
