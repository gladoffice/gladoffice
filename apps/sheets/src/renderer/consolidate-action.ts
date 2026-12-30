// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  buildLabelMatrix,
  type ConsolidateLabel,
  buildPositionMatrix,
  parseConsolidateReference,
  targetOverlapsSource,
  type ConsolidateArea,
  type ConsolidateConfig,
  type OutputCell,
} from './consolidate'
import type { DataToolsContext } from './data-tools-actions'
import { t } from './i18n/locale'
import { columnLetter } from './univer-sync'
import type { UniverWorksheet } from './univer-state'

export function handleCreateConsolidate(
  ctx: DataToolsContext,
  config: ConsolidateConfig,
): string | null {
  const runtime = ctx.univerRef.current
  if (!runtime) return t('appWorkbookNotReady')
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const active = workbook?.getActiveRange()
  if (!workbook || !worksheet || !active) return t('appSelectTargetCellFirst')
  const activeSheetName = worksheet.getSheetName()
  const sheets = workbook.getSheets()
  const areas: ConsolidateArea[] = []
  const sources: UniverWorksheet[] = []
  for (const reference of config.references) {
    const parsed = parseConsolidateReference(reference)
    if (!parsed) return t('appConsolidateBadRef', { ref: reference })
    const name = parsed.sheetName ?? activeSheetName
    const source = sheets.find((sheet) => sheet.getSheetName().toLowerCase() === name.toLowerCase())
    if (!source) return t('appNoSheetNamed', { name })
    sources.push(source)
    areas.push({
      sheetName: source.getSheetName(),
      startRow: parsed.range.startRow,
      startColumn: parsed.range.startColumn,
      rows: parsed.range.endRow - parsed.range.startRow + 1,
      columns: parsed.range.endColumn - parsed.range.startColumn + 1,
    })
  }
  const target = { row: active.getRow(), column: active.getColumn() }
  let matrix: OutputCell[][]
  if (config.leftLabels) {
    const areaLabels = areas.map((area, index) =>
      (
        sources[index]?.getRange(area.startRow, area.startColumn, area.rows, 1).getValues() ?? []
      ).map((row) => row?.[0] as ConsolidateLabel),
    )
    const built = buildLabelMatrix(config.fn, areas, areaLabels, target)
    if (typeof built === 'string') return built
    matrix = built
  } else {
    matrix = buildPositionMatrix(config.fn, areas)
  }
  const columns = matrix[0]?.length ?? 0
  if (matrix.length === 0 || columns === 0) return t('appConsolidateEmptySources')
  if (
    targetOverlapsSource(areas, activeSheetName, {
      ...target,
      rows: matrix.length,
      columns,
    })
  ) {
    return t('appConsolidateOverlap')
  }
  try {
    worksheet
      .getRange(target.row, target.column, matrix.length, columns)
      .setValues(
        matrix.map((line) =>
          line.map((cell) =>
            cell.f !== undefined
              ? { f: cell.f }
              : { v: cell.v ?? null, ...(cell.t !== undefined ? { t: cell.t } : {}) },
          ),
        ),
      )
  } catch (error: unknown) {
    return error instanceof Error ? error.message : t('appConsolidateWriteFailed')
  }
  ctx.setMessage(
    t('appConsolidateDone', {
      count: areas.length,
      cell: `${columnLetter(target.column)}${target.row + 1}`,
      rows: matrix.length,
      columns,
    }),
  )
  return null
}

export function consolidateDefaultReference(ctx: DataToolsContext): string {
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const range = workbook?.getActiveRange()
  if (!worksheet || !range || (range.getHeight() === 1 && range.getWidth() === 1)) return ''
  const name = worksheet.getSheetName()
  const prefix = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${name.replaceAll("'", "''")}'`
  return `${prefix}!${range.getA1Notation()}`
}
