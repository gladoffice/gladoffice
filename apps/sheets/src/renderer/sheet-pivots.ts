// SPDX-License-Identifier: Apache-2.0
// The PivotTables of a sheet, the file's and those made since, as one list
// (docs/spec/editors/spreadsheet-screen.md, A new PivotTable). A new one lives in the journal
// alone, which the save writes and Undo keeps: its definition is read from there each time.
import { type IRange, Rectangle } from '@univerjs/core'
import { newPivotDefinition } from '@gladoffice/xlsx-gateway/glad/pivot-definition'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { WorkbookFile, WorkbookPivotDefinition } from '../shared/desktop-api'
import {
  CLEAR_COMMAND_PATTERN,
  MOVE_RANGE_COMMAND,
  MOVE_ROWS_COMMAND,
  RANGE_SHIFT_COMMAND_PATTERN,
  SORT_COMMAND_PATTERN,
} from './app-constants'
import { type LazyWorkbookState, pivotSourceSheetName, type UniverRuntime } from './univer-state'

type FileSheet = WorkbookFile['sheets'][number]
export type SheetPivot = FileSheet['pivotTables'][number]

const sheetOf = ({ file }: LazyWorkbookState, sheetId: string) =>
  file.sheets.find((sheet) => sheet.id === sheetId)
/** Stands for the part paths a new PivotTable does not have yet; no part's path has a colon. */
const newPath = (name: string) => `new:${name}`

/** Where a new PivotTable is in the journal; -1: it is one of the file. */
export const newPivotIndex = ({ editJournal }: LazyWorkbookState, path: string): number =>
  editJournal.pivotAdds.findIndex(({ name }) => newPath(name) === path)

const newPivots = ({ editJournal }: LazyWorkbookState, sheetId: string) =>
  editJournal.pivotAdds.filter((pivot) => pivot.sheetId === sheetId)

export const sheetPivots = (state: LazyWorkbookState, sheetId: string): SheetPivot[] => [
  ...(sheetOf(state, sheetId)?.pivotTables ?? []),
  ...newPivots(state, sheetId).map(({ name, location }) => ({
    path: newPath(name),
    cachePath: newPath(name),
    outputRef: areaText(location),
    name,
  })),
]

/** The cells of the sheet that are a PivotTable's, which only the PivotTable changes. */
export const pivotAreas = (state: LazyWorkbookState, sheetId: string): FileSheet['pivotRanges'] => [
  ...(sheetOf(state, sheetId)?.pivotRanges ?? []),
  ...newPivots(state, sheetId).map(({ location }) => location),
]

/** Whether a command clears or sorts cells of a PivotTable. As in Excel, a whole one can be cleared. */
export function changesPivotCells(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  { id, params }: { id: string; params?: unknown },
): boolean {
  const clears = CLEAR_COMMAND_PATTERN.test(id)
  if (!clears && !SORT_COMMAND_PATTERN.test(id)) return false
  const at = params as { subUnitId?: string; range?: IRange; ranges?: IRange[] } | undefined
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
  const selected = () => sheet?.getSelection()?.getActiveRangeList() ?? []
  const ranges = at?.ranges ?? (at?.range ? [at.range] : selected().map((one) => one.getRange()))
  return pivotAreas(state, at?.subUnitId ?? sheet?.getSheetId() ?? '').some((area) =>
    ranges.some(
      (range) => Rectangle.intersects(range, area) && !(clears && Rectangle.contains(range, area)),
    ),
  )
}

/** Why a command may not move cells of a sheet that shows a PivotTable or that one reads. */
export function pivotMoveRefusal(state: LazyWorkbookState, sheetId: string, command: string) {
  const shifts = command === MOVE_ROWS_COMMAND || RANGE_SHIFT_COMMAND_PATTERN.test(command)
  if (!shifts && command !== MOVE_RANGE_COMMAND) return null
  if (pivotAreas(state, sheetId).length > 0) return 'appPivotSheetNoMove'
  return shifts && pivotSourceSheetName(state, sheetId) !== null
    ? 'appPivotSourceNoStructural'
    : null
}

export function pivotDefinition(
  state: LazyWorkbookState,
  path: string,
): WorkbookPivotDefinition | undefined {
  const add = state.editJournal.pivotAdds[newPivotIndex(state, path)]
  if (!add) return state.pivotDefinitions.get(path)
  return newPivotDefinition(add, sheetOf(state, add.sourceSheetId)?.name ?? '')
}

/** The sheet a PivotTable reads. A definition names it as the file does, which a rename does not
 *  change, and another sheet may have that name since. */
export function pivotSourceSheetId(state: LazyWorkbookState, path: string): string | undefined {
  const add = state.editJournal.pivotAdds[newPivotIndex(state, path)]
  const name = state.pivotDefinitions.get(path)?.sourceSheet.toLowerCase()
  return (
    add?.sourceSheetId ?? state.file.sheets.find((sheet) => sheet.name.toLowerCase() === name)?.id
  )
}

/** The definitions of a sheet's PivotTables that are loaded, for GETPIVOTDATA. */
export const pivotDefinitionsOf = (state: LazyWorkbookState | null, sheetId: string) =>
  state ? sheetPivots(state, sheetId).flatMap(({ path }) => pivotDefinition(state, path) ?? []) : []
