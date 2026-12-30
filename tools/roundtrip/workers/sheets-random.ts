// SPDX-License-Identifier: Apache-2.0
// Random ordinary edits of a workbook (tools/roundtrip/README.md, Random edits): an edit and
// what takes it back, each saved. No model of Excel's reference rules is needed: rows inserted
// and deleted again must leave every value, formula, merge, rule and name as it was.
import type { Random } from './random'

interface Sheet {
  id: string
  name: string
  rowCount: number
  columnCount: number
}
/** the parts of a Save request an edit fills (apps/sheets, save-schema.ts) */
export interface Ops {
  structuralOps?: object[]
  sheetOps?: object[]
}

type Pair = [there: Ops, back: Ops]
type Edit = (sheet: Sheet, r: Random, sheets: Sheet[]) => Pair | null

const lines =
  (axis: 'rows' | 'cols'): Edit =>
  (sheet, r) => {
    const size = axis === 'rows' ? sheet.rowCount : sheet.columnCount
    const at = { sheetId: sheet.id, index: r.int(Math.min(size, 200) + 1), count: 1 + r.int(3) }
    return [
      { structuralOps: [{ kind: `insert-${axis}`, ...at }] },
      { structuralOps: [{ kind: `remove-${axis}`, ...at }] },
    ]
  }

export const EDITS: Record<string, Edit> = {
  rows: lines('rows'),
  columns: lines('cols'),
  moveRows: ({ id: sheetId, rowCount }, r) => {
    if (rowCount < 4) return null
    const count = 1 + r.int(2)
    const index = r.int(Math.min(rowCount, 100) - count)
    const before = index + count + 1 + r.int(4)
    return [
      { structuralOps: [{ sheetId, kind: 'move-rows', index, count, before }] },
      {
        structuralOps: [
          { sheetId, kind: 'move-rows', index: before - count, count, before: index },
        ],
      },
    ]
  },
  cells: ({ id: sheetId, rowCount, columnCount }, r) => {
    const startRow = r.int(Math.min(rowCount, 100))
    const startColumn = r.int(Math.min(columnCount, 30))
    const area = {
      startRow,
      startColumn,
      endRow: startRow + r.int(2),
      endColumn: startColumn + r.int(2),
    }
    const axis = r.pick(['row', 'column'])
    return [
      { structuralOps: [{ sheetId, kind: 'insert-cells', axis, area }] },
      { structuralOps: [{ sheetId, kind: 'delete-cells', axis, area }] },
    ]
  },
  rename: ({ id: sheetId, name }, r) => [
    {
      sheetOps: [
        { kind: 'rename-sheet', sheetId, newName: r.pick(["It's 100%", 'Größe', 'A1', 'x']) },
      ],
    },
    { sheetOps: [{ kind: 'rename-sheet', sheetId, newName: name }] },
  ],
}

/** An edit and what takes it back, for the sheets that have cells. */
export function editAtRandom(sheets: Sheet[], r: Random): { did: string; pair: Pair } | null {
  for (let tries = 0; tries < 5; tries++) {
    const did = r.pick(Object.keys(EDITS))
    const pair = EDITS[did]!(r.pick(sheets), r, sheets)
    if (pair) return { did, pair }
  }
  return null
}

/** The open workbook's own numbers, which differ from one open to the next. */
const VOLATILE = new Set([
  'sessionId',
  'fileBytes',
  'sha256',
  'sourceXmlBytes',
  'name',
  // a saved preview picture and the calculation order go
  'entryCount',
])
/** What may differ: the size of a sheet's used range, a chart's saved values, which go when
 * its cells move, and a chart's range whose first row was moved out of it and back. */
const MAY_DIFFER =
  /^\/sheets\/(?:row|column)Count$|^\/visuals\/chart\/series\/(?:values|categories|numberFormat|categoryFormat)/

/** Where two workbooks as the reader gives them differ, by the names of the fields. */
export function metaDifferences(a: unknown, b: unknown, path = ''): string[] {
  if (MAY_DIFFER.test(path) || JSON.stringify(a) === JSON.stringify(b)) return []
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return [`workbook changed: ${path} count`]
    return [...new Set(a.flatMap((each, i) => metaDifferences(each, b[i], path)))]
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
    return [...new Set([...Object.keys(x), ...Object.keys(y)])]
      .filter((key) => path !== '' || !VOLATILE.has(key))
      .flatMap((key) =>
        key === 'sourceXmlBytes' ? [] : metaDifferences(x[key], y[key], `${path}/${key}`),
      )
  }
  return [`workbook changed: ${path}`]
}
