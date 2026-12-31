// SPDX-License-Identifier: Apache-2.0
// The PivotTables of a sheet, the file's and those made since, as one list
// (docs/spec/editors/spreadsheet-screen.md, A new PivotTable). A new one lives in the journal
// alone, which the save writes and Undo keeps: its definition is read from there each time.
import { type IRange, isDefaultFormat, Rectangle } from '@univerjs/core'
import { newPivotDefinition } from '@gladoffice/xlsx-gateway/glad/pivot-definition'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { shiftCellArea } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { areaText, type Area } from '@gladoffice/xlsx-gateway/glad/move-references'
import {
  sourceArea,
  sourceColumns,
  usedSourceFields,
} from '@gladoffice/xlsx-gateway/glad/pivot-fields'
import { plainCaption, type PivotCaption } from '@gladoffice/xlsx-gateway/glad/pivot-members'
import { pivotSourceAfter } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import type { WorkbookFile, WorkbookPivotAdd, WorkbookPivotDefinition } from '../shared/desktop-api'
import type { StructuralJournalOp } from './edit-journal'
import { movedWith } from './edit-journal-structure'
import {
  CLEAR_COMMAND_PATTERN,
  MOVE_RANGE_COMMAND,
  MOVE_ROWS_COMMAND,
  RANGE_SHIFT_COMMAND_PATTERN,
  SORT_COMMAND_PATTERN,
} from './app-constants'
import { formatForMeasure } from './numfmt-fix'
import { tablesOn } from './table-references'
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
  return shifts && pivotSourceSheetName(state, sheetId) !== null ? 'appPivotSourceStays' : null
}

/// Workbooks whose PivotTable definitions are being read, until all are there.
const beingRead = new WeakMap<LazyWorkbookState, Promise<unknown>>()

/** Reads the definitions at the opening, so that a refresh, which cannot wait, finds them. One that
 *  cannot be read leaves its PivotTable without its commands. */
export function readPivotDefinitions(state: LazyWorkbookState): void {
  const { sessionId, sheets } = state.file
  const reads = sheets.flatMap(({ pivotTables }) =>
    pivotTables.map(async (pivot) => {
      const { path, cachePath } = pivot
      if (cachePath === null) return
      const definition = await window.desktopApi.readPivotDefinition({ sessionId, path, cachePath })
      state.pivotDefinitions.set(path, definition)
      pivot.name = definition.name
    }),
  )
  if (reads.length === 0) return
  const all = Promise.allSettled(reads).then(() => beingRead.delete(state))
  beingRead.set(state, all)
}

/** The definition of the PivotTable a command was pressed on, once it is read; undefined when it
 *  cannot be. Right after an opening the command only said to try again, in a message the next one
 *  replaced. */
export async function readPivotDefinition(
  state: LazyWorkbookState,
  path: string,
): Promise<WorkbookPivotDefinition | undefined> {
  await beingRead.get(state)
  return pivotDefinition(state, path)
}

export function pivotDefinition(
  state: LazyWorkbookState,
  path: string,
): WorkbookPivotDefinition | undefined {
  const add = state.editJournal.pivotAdds[newPivotIndex(state, path)]
  if (add) return newPivotDefinition(add, sheetOf(state, add.sourceSheetId)?.name ?? '')
  // state.pivotDefinitions names the source where the file has it
  const definition = state.pivotDefinitions.get(path)
  const ops = state.editJournal.structuralOps.get(pivotSourceSheetId(state, path) ?? '')
  return ops && definition
    ? { ...definition, sourceRef: pivotSourceAfter(definition.sourceRef, ops) }
    : definition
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

export function movePivotSources(
  state: LazyWorkbookState,
  sheetId: string,
  op: StructuralJournalOp,
): void {
  const { pivotAdds, pivotRefreshUpdates } = state.editJournal
  const shift = (area: WorkbookPivotAdd['location']) => shiftCellArea(area, [op])!
  const moved = (add: WorkbookPivotAdd): WorkbookPivotAdd => {
    // an Undo gives back an edge column that was deleted
    if (add.sourceSheetId === sheetId)
      add = {
        ...add,
        sourceArea:
          movedWith(op, `pivot source ${add.name}`, add.sourceArea, shift) ?? add.sourceArea,
      }
    return add.sheetId === sheetId ? { ...add, location: shift(add.location) } : add
  }
  for (const [at, add] of pivotAdds.entries()) pivotAdds[at] = moved(add)
  for (const [path, update] of pivotRefreshUpdates) {
    if (update.relayout)
      pivotRefreshUpdates.set(path, { ...update, relayout: moved(update.relayout) })
  }
  const sheet = sheetOf(state, sheetId)
  if (!sheet) return
  for (const range of sheet.pivotRanges) Object.assign(range, shift(range))
  for (const pivot of sheet.pivotTables) {
    const outputRef = areaText(shift(parseRange(pivot.outputRef)))
    pivot.outputRef = outputRef
    const definition = state.pivotDefinitions.get(pivot.path)
    if (definition) state.pivotDefinitions.set(pivot.path, { ...definition, outputRef })
    const update = pivotRefreshUpdates.get(pivot.path)
    if (update) pivotRefreshUpdates.set(pivot.path, { ...update, newOutputRef: outputRef })
  }
}

/** The PivotTables that read a sheet and the areas they read, once their definitions are there. */
export function pivotsReading(
  state: LazyWorkbookState,
  sheetId: string,
): { definition: WorkbookPivotDefinition; area: Area }[] {
  const { pivotAdds, pivotRefreshUpdates, sheets } = state.editJournal
  // one of the file that was edited has its definition in the journal until the save
  const made = [...pivotRefreshUpdates.values()].flatMap(({ relayout }) => relayout ?? [])
  const ofFile = state.file.sheets.flatMap(({ pivotTables = [] }) =>
    pivotTables.flatMap(({ path }) => {
      if (pivotRefreshUpdates.get(path)?.relayout) return []
      const definition = pivotDefinition(state, path)
      const table = tablesOn(state, sheetId).find(
        ({ name }) => name.toLowerCase() === definition?.sourceName?.toLowerCase(),
      )
      if (!definition || (!table && pivotSourceSheetId(state, path) !== sheetId)) return []
      const area = table ? table.area : sourceArea(definition.sourceRef)
      return area ? [{ definition, area }] : []
    }),
  )
  return [
    ...[...pivotAdds, ...made]
      .filter((add) => add.sourceSheetId === sheetId && !sheets.removed.has(add.sheetId))
      .map((add) => ({ definition: newPivotDefinition(add, ''), area: add.sourceArea })),
    ...ofFile,
  ]
}

/** What deleting these columns would take from the PivotTables that read them. */
export function lostPivotFields(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  lines: readonly { readonly axis: string; readonly at: number; readonly count: number }[],
): { pivot: string; fields: string[] }[] {
  const columns = lines.filter(({ axis }) => axis === 'column')
  const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
  if (!sheet || columns.length === 0) return []
  return pivotsReading(state, sheetId).flatMap(({ definition, area }) => {
    const names = definition.fields.flatMap(({ name, formula }) =>
      formula === undefined ? [name] : [],
    )
    const width = area.endColumn - area.startColumn + 1
    const header = sheet.getRange(area.startRow, area.startColumn, 1, width).getValues()[0]!
    const used = usedSourceFields(definition)
    const fields = sourceColumns(names, header).flatMap((offset, field) => {
      const column = area.startColumn + (offset ?? NaN)
      return used.has(field) && columns.some(({ at, count }) => column >= at && column < at + count)
        ? [names[field]!]
        : []
    })
    return fields.length > 0 ? [{ pivot: definition.name ?? '', fields }] : []
  })
}

/** A PivotTable member as a cell with its field's number format shows it. */
export const pivotCaption =
  (state: LazyWorkbookState | null): PivotCaption =>
  (value, format) =>
    typeof value === 'number' && format && !isDefaultFormat(format)
      ? formatForMeasure(format, value, state?.file.date1904 === true)
      : plainCaption(value)

/** The definitions of a sheet's PivotTables that are loaded, for GETPIVOTDATA. */
export const pivotDefinitionsOf = (state: LazyWorkbookState | null, sheetId: string) =>
  state ? sheetPivots(state, sheetId).flatMap(({ path }) => pivotDefinition(state, path) ?? []) : []
