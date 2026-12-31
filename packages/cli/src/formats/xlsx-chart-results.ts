// SPDX-License-Identifier: Apache-2.0
// The numbers a chart keeps of its formula cells, after a batch (docs/spec/editors/spreadsheet.md,
// Charts over formulas). Only the engine knows them: the file writer sees cells, not results.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseRange, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { splitSheetRef } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { planCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { blanksOf } from '@gladoffice/xlsx-gateway/glad/chart-values'
import type { WorkbookChartEdit } from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import { withOpenWorkbook, type Scalar } from './xlsx'
import {
  arrayFormulaCells,
  cellAt,
  countedResults,
  recalcRange,
  sheetFormulaCells,
  workbookFormulas,
} from './xlsx-formulas'
import { withTempDir } from './gladsheet'
import { workbookPackage } from './xlsx-package'

type SeriesEdit = NonNullable<WorkbookChartEdit['series']>[number]
type Vector = Pick<SeriesEdit, 'values' | 'blanks' | 'categories'>
interface Line {
  part: string
  index: number
  field: 'values' | 'categories'
  sheet: string
  bounds: RangeBounds
  /** what the chart's own copy says */
  kept: Vector
  /** what the cells say; undefined: no formula among them, or one the engine cannot compute */
  results?: Vector
}

const keyOf = ({ part, index, field }: Line) => `${part} ${index} ${field}`
const same = (a: Vector | undefined, b: Vector | undefined) =>
  JSON.stringify([a?.values, a?.blanks, a?.categories]) ===
  JSON.stringify([b?.values, b?.blanks, b?.categories])

function asVector(field: Line['field'], cells: readonly Scalar[]): Vector {
  if (field === 'categories') return { categories: cells.map((cell) => String(cell ?? '')) }
  return {
    values: cells.map((cell) => (typeof cell === 'number' ? cell : 0)),
    ...blanksOf(cells),
  }
}

/** The lines of cells the charts of a workbook plot; those with a formula with their results. */
async function plottedLines(path: string): Promise<Map<string, Line>> {
  return withOpenWorkbook(path, async (client, wb) => {
    const lines: Line[] = []
    for (const { chart, chartPath } of wb.visuals ?? [])
      for (const [index, series] of (chartPath && chart?.series ? chart.series : []).entries())
        for (const field of ['values', 'categories'] as const) {
          const ref = splitSheetRef(series[`${field}Ref`] ?? '')
          const sheet = wb.sheets.find(({ name }) => name === ref?.sheetName)
          if (!ref || !sheet || !/^\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?$/.test(ref.range)) continue
          const bounds = parseRange(ref.range)
          // of several levels of categories Excel keeps each
          if (bounds.startRow !== bounds.endRow && bounds.startColumn !== bounds.endColumn) continue
          const kept =
            field === 'values'
              ? { values: series.values, blanks: series.blanks }
              : { categories: series.categories }
          lines.push({ part: chartPath!, index, field, sheet: sheet.name, bounds, kept })
        }
    const holding = new Set<Line>()
    for (const sheet of wb.sheets) {
      const own = lines.filter((line) => line.sheet === sheet.name)
      if (!own.length) continue
      for (const { row, column } of await sheetFormulaCells(client, wb.sessionId, sheet))
        for (const line of own) {
          const { startRow, endRow, startColumn, endColumn } = line.bounds
          if (row >= startRow && row <= endRow && column >= startColumn && column <= endColumn)
            holding.add(line)
        }
    }
    const found = new Map(lines.map((line) => [keyOf(line), line]))
    if (!holding.size || (await arrayFormulaCells(client, wb)).length) return found
    const counted = await countedResults(client, path, wb, await workbookFormulas(client, wb))
    for (const line of holding) {
      const { sheet, bounds, field } = line
      const cells = await recalcRange(client, path, sheet, bounds)
      if (cells.some((cell) => cell.isFormula && !counted.has(cellAt({ ...cell, sheet })))) continue
      line.results = asVector(
        field,
        cells.map(({ number, formatted }) => number ?? (formatted === '' ? null : formatted)),
      )
    }
    return found
  })
}

/** `output`, the workbook `source` after a batch, with its charts' numbers where a result is
 *  another one or the save took the numbers out. What cannot be computed stays as it is. */
export async function withChartResults(
  source: () => Promise<Uint8Array>,
  output: Buffer,
): Promise<Buffer> {
  return withTempDir(async (dir) => {
    const at = (name: string, bytes: Uint8Array) => {
      const path = join(dir, name)
      writeFileSync(path, bytes)
      return path
    }
    const now = await plottedLines(at('now.xlsx', output))
    const other = [...now.values()].filter(({ results, kept }) => results && !same(results, kept))
    if (!other.length) return output
    const was = await plottedLines(at('was.xlsx', await source()))
    const edits = new Map<string, WorkbookChartEdit>()
    for (const line of other) {
      const before = was.get(keyOf(line))
      const gone = !line.kept[line.field]?.length
      // a chart without numbers, and a result the file and the engine do not agree on, stay
      if (gone ? !before?.kept[line.field]?.length : same(before?.results, line.results)) continue
      const edit = edits.get(line.part) ?? { chartPath: line.part, series: [] }
      edit.series!.push({ index: line.index, ...line.results })
      edits.set(line.part, edit)
    }
    if (!edits.size) return output
    const pkg = workbookPackage(output)
    return Buffer.from(
      await pkg.plan(await planCellEditsToXlsx(pkg.source, [], [], [...edits.values()])).write(),
    )
  })
}
