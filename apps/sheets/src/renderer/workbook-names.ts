// SPDX-License-Identifier: Apache-2.0
// Which names a workbook has (docs/spec/sheets-agent.md, Names of new tables and PivotTables):
// the file's and the session's, as they are now, so an Undo frees a name by itself.
import { offsetInRule } from '@gladoffice/xlsx-gateway/glad/move-references'
import { toSaveTableAdds } from './edit-journal'
import { t } from './i18n/locale'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { univerDefinedNames } from './univer-sync/names-notes'

const has = (names: readonly string[], name: string) =>
  names.some((one) => one.toLowerCase() === name.toLowerCase())

const tableNames = ({ file, editJournal }: LazyWorkbookState): string[] => [
  ...file.sheets.flatMap(({ tables }) => tables.flatMap(({ name }) => name ?? [])),
  ...toSaveTableAdds(editJournal).map(({ name }) => name),
]

const WORKBOOK = 'AllDefaultWorkbook'

/** The grid's defined names and those of the file it could not take, which the save keeps. */
export const definedNames = (
  runtime: UniverRuntime,
  { file, uninstalledDefinedNames }: LazyWorkbookState,
) => [
  ...univerDefinedNames(runtime).map((defined) => ({
    name: defined.getName(),
    scope: defined.getLocalSheetId() ?? WORKBOOK,
  })),
  ...[...uninstalledDefinedNames].map(({ name, sheetIndex }) => ({
    name,
    scope: sheetIndex === undefined ? WORKBOOK : file.sheets[sheetIndex]?.id,
  })),
]

/** A name holds a relative reference as A1 reads it. Excel shows it as the active cell does,
 *  and takes it that way too (`by` -1). */
export function nameAtActiveCell(runtime: UniverRuntime | null, ref: string, by: 1 | -1 = 1) {
  const active = runtime?.univerAPI.getActiveWorkbook()?.getActiveRange()
  return active ? offsetInRule(ref, by * active.getRow(), by * active.getColumn()) : ref
}

/** The names no new table can have: Excel keeps tables and defined names in one list. */
export const tableAndDefinedNames = (
  runtime: UniverRuntime,
  state: LazyWorkbookState,
): string[] => [...tableNames(state), ...definedNames(runtime, state).map(({ name }) => name)]

export const pivotNames = ({ file, editJournal }: LazyWorkbookState): string[] => [
  ...file.sheets.flatMap(({ pivotTables }) => pivotTables.flatMap(({ name }) => name ?? [])),
  ...editJournal.pivotAdds.map(({ name }) => name),
]

export function refuseTakenName(
  names: readonly string[],
  name: string,
  message: 'appTableNameUsed' | 'appPivotNameUsed',
): void {
  if (has(names, name)) throw new Error(t(message, { name }))
}

/** A defined name can be there once in the workbook and once in each sheet (`scope`, its id). */
export function refuseTakenDefinedName(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  name: string,
  scope = WORKBOOK,
): void {
  const sameScope = definedNames(runtime, state).filter((defined) => defined.scope === scope)
  const names = [...tableNames(state), ...sameScope.map((defined) => defined.name)]
  refuseTakenName(names, name, 'appTableNameUsed')
}
