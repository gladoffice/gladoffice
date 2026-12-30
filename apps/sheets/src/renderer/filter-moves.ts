// SPDX-License-Identifier: Apache-2.0
// Univer takes a filter's criteria to their new columns one by one and filters the rows anew at
// each. Criteria that only moved hide the rows they hid: those of a sheet that is still loading are
// not all empty, and the file's stay as Excel left them.
import { CommandType, type IMutation, type IMutationInfo, type Injector } from '@univerjs/core'
import { SheetsFilterService } from '@univerjs/sheets-filter'

interface Place {
  readonly unitId: string
  readonly subUnitId: string
}
const CRITERIA = 'sheet.mutation.set-filter-criteria'
let held: ReadonlySet<number> | undefined

/** The first of a pair notes the rows a filter hides, the second hides them again. */
export const KeepFilteredRows: IMutation<Place & { readonly back: boolean }> = {
  id: 'sheet.mutation.keep-filtered-rows',
  type: CommandType.MUTATION,
  handler: (accessor, { unitId, subUnitId, back }) => {
    const model = accessor.get(SheetsFilterService).getFilterModel(unitId, subUnitId)
    if (!back) held = model?.filteredOutRows
    else if (model && held) model.filteredOutRows = new Set(held)
    return true
  },
}

/** Whether `mutations` leave the filter all its criteria, in other columns. */
function onlyMoves(injector: Injector, mutations: readonly IMutationInfo[], at: Place): boolean {
  const moved = mutations.filter(({ id }) => id === CRITERIA)
  if (moved.length === 0) return false
  const model = injector.get(SheetsFilterService).getFilterModel(at.unitId, at.subUnitId)
  const before = model?.getAllFilterColumns().map(([column]) => column) ?? []
  const after = new Set(before)
  for (const { params } of moved) {
    const { col, criteria } = params as { col: number; criteria: unknown }
    if (criteria) after.add(col)
    else after.delete(col)
  }
  return after.size === before.length
}

/** What a command does and undoes, the filter's rows kept where its criteria only move. */
export function keepFilteredRows<T extends { redos: IMutationInfo[]; undos: IMutationInfo[] }>(
  injector: Injector,
  all: T,
  at: Place,
): T {
  if (!onlyMoves(injector, all.redos, at)) return all
  const keep = (back: boolean) => ({ id: KeepFilteredRows.id, params: { ...at, back } })
  const kept = (mutations: IMutationInfo[]) => [
    keep(false),
    ...mutations.map((one) =>
      one.id === CRITERIA ? { ...one, params: { ...one.params, reCalc: false } } : one,
    ),
    keep(true),
  ]
  return { ...all, redos: kept(all.redos), undos: kept(all.undos) }
}
