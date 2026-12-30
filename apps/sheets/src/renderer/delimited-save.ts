// SPDX-License-Identifier: Apache-2.0
import {
  WrapStrategy,
  type ICellData,
  type IStyleData,
  type IWorksheetData,
  type Nullable,
} from '@univerjs/core'
import type { FWorkbook } from '@univerjs/sheets/facade'
import type { LazyWorkbookState } from './univer-state'
import { toUniverStyle } from './univer-sync/style-map'

type DelimitedSheet = Omit<Partial<IWorksheetData>, 'cellData'> & {
  cellData?: Record<number, Record<number, Nullable<ICellData>>>
}

/** Only applied styles count; empty/reset styles on imported plain cells do not. */
function hasStyle(
  value: string | Nullable<IStyleData>,
  styles: Record<string, Nullable<IStyleData>>,
  baselines: readonly IStyleData[],
  numeric = false,
): boolean {
  const style = typeof value === 'string' ? styles[value] : value
  return (
    !!style &&
    Object.entries(style).some(([key, part]) => {
      if (part === null || part === undefined) return false
      // The importer clips unwrapped numbers to stop them overflowing into neighbours.
      if (numeric && key === 'tb' && part === WrapStrategy.CLIP) return false
      const own = JSON.stringify(part)
      return !baselines.some((style) => JSON.stringify(style[key as keyof IStyleData]) === own)
    })
  )
}

/** Read resident cell data and live feature counts without cloning the workbook. */
export function delimitedSaveWouldLose(
  sheets: readonly DelimitedSheet[],
  styles: Record<string, Nullable<IStyleData>> = {},
  hasOtherFeatures = false,
  baselines: readonly IStyleData[] = [],
): boolean {
  if (sheets.length > 1 || hasOtherFeatures) return true
  for (const sheet of sheets) {
    if (sheet.mergeData?.length || hasStyle(sheet.defaultStyle, styles, baselines)) return true
    for (const axis of [sheet.rowData, sheet.columnData]) {
      if (Object.values(axis ?? {}).some((item) => hasStyle(item?.s, styles, baselines)))
        return true
    }
    for (const row of Object.values(sheet.cellData ?? {})) {
      for (const cell of Object.values(row ?? {})) {
        if (!cell) continue
        if (cell.f || cell.si || hasStyle(cell.s, styles, baselines, typeof cell.v === 'number'))
          return true
        if (cell.p?.body?.textRuns?.some((run) => hasStyle(run.ts, styles, baselines))) return true
      }
    }
  }
  return false
}

/** The check on the live workbook and its current visuals, as the CSV or TSV Save runs it. */
export function liveDelimitedSaveWouldLose(
  workbook: FWorkbook,
  state: LazyWorkbookState | null | undefined,
): boolean {
  const worksheets = workbook.getSheets()
  const journal = state?.editJournal
  const visuals =
    state?.file.visuals.some((visual) => !journal?.visualEdits.get(visual.id)?.remove) ||
    journal?.visualAdds.length
  const features =
    !!visuals ||
    worksheets.some(
      (sheet) =>
        sheet.getNotes().length > 0 ||
        sheet.getDataValidations().length > 0 ||
        (
          sheet as unknown as { getConditionalFormattingRules(): unknown[] }
        ).getConditionalFormattingRules().length > 0 ||
        !!sheet.getFilter(),
    ) ||
    !!journal?.tableAdds.length ||
    !!journal?.pivotAdds.length ||
    !!journal?.sparklineAdds.length
  // the later styles of a CSV are the formats its fields opened with: a save writes them back
  const own = state?.file.styles.slice(0, state.file.textDelimiter ? undefined : 1)
  return delimitedSaveWouldLose(
    worksheets.map((sheet) => ({
      ...sheet.getSheet().getConfig(),
      cellData: sheet.getSheet().getCellMatrix().getMatrix(),
    })),
    workbook.getWorkbook().getStyles().toJSON(),
    features,
    own?.map(toUniverStyle),
  )
}
