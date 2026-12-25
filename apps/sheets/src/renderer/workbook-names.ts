// SPDX-License-Identifier: Apache-2.0
// Which names a workbook has (docs/spec/sheets-agent.md, Names of new tables and PivotTables):
// the file's and the session's, as they are now, so an Undo frees a name by itself.
import { t } from './i18n/locale'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { univerDefinedNames } from './univer-sync/names-notes'

const has = (names: readonly string[], name: string) =>
  names.some((one) => one.toLowerCase() === name.toLowerCase())

const tableNames = ({ file, editJournal }: LazyWorkbookState): string[] => [
  ...file.sheets.flatMap(({ tables }) => tables.flatMap(({ name }) => name ?? [])),
  ...editJournal.tableAdds.map(({ name }) => name),
]

/** The names no new table can have: Excel keeps tables and defined names in one list. */
export const tableAndDefinedNames = (
  runtime: UniverRuntime,
  state: LazyWorkbookState,
): string[] => [
  ...tableNames(state),
  ...univerDefinedNames(runtime).map((defined) => defined.getName()),
  ...[...state.uninstalledDefinedNames].map(({ name }) => name),
]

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
  scope = 'AllDefaultWorkbook',
): void {
  const sameScope = univerDefinedNames(runtime).filter(
    (defined) => (defined.getLocalSheetId() ?? 'AllDefaultWorkbook') === scope,
  )
  const names = [...tableNames(state), ...sameScope.map((defined) => defined.getName())]
  refuseTakenName(names, name, 'appTableNameUsed')
}
