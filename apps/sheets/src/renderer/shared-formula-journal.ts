// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Shared-formula (si) materialization for the edit journal.
 *
 * A tiled clipboard paste (and fill) writes follower cells as `{si, v, s}` —
 * a shared-formula id with NO formula text; only the group's master carries
 * `f`. The journal recorded such cells as plain values at best, and the
 * follow-up `{v: null}` recalc mutation then wiped even that, so saving
 * dropped the whole pasted block (user report: copy C2:E2 → tile-paste
 * C3:E21 → save lost every cell). OOXML shared formulas cannot round-trip
 * Univer's string ids, so materialize the follower's real formula at journal
 * time instead: find the group's master cell, shift its formula by the
 * follower's offset — the same rule Univer applies when evaluating.
 */
import { LexerTreeBuilder } from '@univerjs/engine-formula'
import { COPY_TYPE, type ISheetClipboardHook } from '@univerjs/sheets-ui'

import type { UniverRuntime } from './univer-state'

export type SharedFormulaResolver = (row: number, column: number, si: string) => string | null

interface MatrixLike {
  forValue(cb: (row: number, column: number, cell: unknown) => boolean | void): unknown
}

interface MasterCell {
  row: number
  column: number
  f: string
}

export function makeSharedFormulaResolver(
  getMatrix: () => MatrixLike | null | undefined,
  moveRefOffset: (formula: string, dx: number, dy: number) => string,
): SharedFormulaResolver {
  // one full-matrix scan per distinct si, cached for the whole batch
  const masters = new Map<string, MasterCell | null>()
  return (row, column, si) => {
    let master: MasterCell | null | undefined = masters.get(si)
    if (master === undefined) {
      let found: MasterCell | null = null
      getMatrix()?.forValue((cellRow, cellColumn, cell) => {
        const data = cell as { f?: unknown; si?: unknown } | null
        if (data && typeof data.f === 'string' && data.f.length > 0 && data.si === si) {
          found = { row: cellRow, column: cellColumn, f: data.f }
          return false
        }
      })
      master = found
      masters.set(si, master)
    }
    if (!master) return null
    if (master.row === row && master.column === column) return master.f
    return moveRefOffset(master.f, column - master.column, row - master.row)
  }
}

/**
 * A pasted cell takes its formula along, not the id of the group it was copied from: pasted over
 * the one cell that holds the group's text, it had no formula left, in the grid and in the file.
 */
export const formulaPaste = (runtime: UniverRuntime): ISheetClipboardHook => ({
  id: 'gladoffice-formula-paste',
  priority: -1, // before Univer's own hooks read the cells
  onPasteCells(from, _to, data, { copyType }) {
    if (from && copyType === COPY_TYPE.COPY) {
      const { rows, cols } = from.range
      const formulaOf = sharedFormulaResolverFor(runtime, from.subUnitId)
      data.forValue((r, c, cell) => {
        if (!cell.si) return
        const { si, ...own } = cell
        const f = cell.f || formulaOf(rows[r % rows.length]!, cols[c % cols.length]!, si)
        if (f) data.setValue(r, c, { ...own, f })
      })
    }
    return { redos: [], undos: [] }
  },
})

export function sharedFormulaResolverFor(
  runtime: UniverRuntime,
  sheetId: string,
): SharedFormulaResolver {
  const injector = runtime.univer.__getInjector()
  return makeSharedFormulaResolver(
    () =>
      runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)?.getSheet().getCellMatrix(),
    (formula, dx, dy) => injector.get(LexerTreeBuilder).moveFormulaRefOffset(formula, dx, dy),
  )
}
