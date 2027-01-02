// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  buildLabelMatrix,
  type ConsolidateLabel,
  buildPositionMatrix,
  parseConsolidateReference,
  sheetPrefix,
  targetOverlapsSource,
  type ConsolidateArea,
  type ConsolidateConfig,
  type OutputCell,
} from './consolidate'
import { isTooLargeToLoad } from './after-full-load'
import type { DataToolsContext } from './data-tools-actions'
import { formulaCheck } from './formula-cost'
import { t } from './i18n/locale'
import { columnLetter, lazyRangeEditable } from './univer-sync'
import type { UniverWorksheet } from './univer-state'

/** `wait`: loads the rest of the workbook, for labels not loaded yet; a dialog closed meanwhile
 *  drops the consolidation. */
export async function handleCreateConsolidate(
  ctx: DataToolsContext,
  config: ConsolidateConfig,
  wait?: { fullLoad: () => Promise<void>; isOpen: () => boolean },
): Promise<string | null> {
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
    const state = ctx.lazyWorkbookRef.current
    const isLoaded = ({ startRow, startColumn, rows }: ConsolidateArea, index: number) =>
      lazyRangeEditable(state!, sources[index]!.getSheetId(), {
        startRow,
        endRow: startRow + rows - 1,
        startColumn,
        endColumn: startColumn,
      })
    if (state && !areas.every(isLoaded)) {
      if (!state.flags.preloadRunning && isTooLargeToLoad(state)) return t('appFullLoadTooLarge')
      await wait?.fullLoad()
      if (wait && !wait.isOpen()) return null
      if (!state.flags.preloadComplete) return t('appFullLoadFilterTitle')
    }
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
  const formulas = matrix.flatMap((line) => line.flatMap(({ f }) => f ?? []))
  const refusal = formulaCheck(runtime)(worksheet.getSheetId(), formulas)
  if (refusal) return refusal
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
    // a command gate cancels without a throw; the first cell, or the one after its label, is a formula
    const first = worksheet.getRange(target.row, target.column + (config.leftLabels ? 1 : 0))
    if (first.getFormula() !== formulas[0]) return t('appConsolidateWriteFailed')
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
  return `${sheetPrefix(worksheet.getSheetName())}${range.getA1Notation()}`
}
