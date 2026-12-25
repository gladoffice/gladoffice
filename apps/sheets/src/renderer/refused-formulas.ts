// SPDX-License-Identifier: Apache-2.0
// Formulas that are not entered: Excel takes none that long, or the page would stand still over it
// (docs/spec/editors/spreadsheet.md, Limits).
import { IUndoRedoService, type ICellData, type Nullable } from '@univerjs/core'
import { FormulaDataModel } from '@univerjs/engine-formula'
import type { ISetRangeValuesMutationParams } from '@univerjs/sheets'
import { fitsFormula } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { lazyFormulaCostSheets, quadraticFormulaError } from './formula-cost'
import { t } from './i18n/locale'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from './univer-state'

/** Why a formula written on the sheet is not entered; undefined for one that is. */
export function formulaRefusal(
  state: LazyWorkbookState,
  sheetId: string | undefined,
  formula: string,
): string | undefined {
  if (!fitsFormula(formula)) return t('appFormulaTooLong')
  const host = state.file.sheets.find(({ id }) => id === sheetId)?.name ?? ''
  const error = quadraticFormulaError(formula, host, lazyFormulaCostSheets(state))
  return error === null ? undefined : t('appFormulaTooExpensive')
}

/** Takes the refused formulas out of what a paste or a fill writes; the rest is written.
 *  Univer writes formulas into the grid before any of our listeners is asked, and only this call
 *  of the model comes before; a cancelled write would also leave a fill's emptied cells no Undo. */
export function leaveOutRefusedFormulas(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): void {
  const injector = runtime.univer.__getInjector()
  if (!injector.has(FormulaDataModel)) return
  const model = injector.get(FormulaDataModel)
  const update = model.updateFormulaData.bind(model)
  /** the formulas a fill copies by their id; its copies may come in a later write */
  const refused = new Set<string>()
  model.updateFormulaData = (unitId, sheetId, cells) => {
    const state = stateRef.current
    if (state && !journalSuppression.active && !isUndo(cells))
      for (const row of Object.values(cells))
        for (const [column, cell] of Object.entries<Nullable<ICellData>>(row ?? {})) {
          const said = cell?.f?.startsWith('=') && formulaRefusal(state, sheetId, cell.f)
          if (said) {
            if (cell!.si) refused.add(cell!.si)
            setMessage(said)
          } else if (cell?.f || !cell?.si || !refused.has(cell.si)) continue
          delete row[+column]
        }
    return update(unitId, sheetId, cells)
  }
  const isUndo = (cells: unknown) =>
    injector
      .get(IUndoRedoService)
      .pitchTopUndoElement()
      ?.undoMutations.some(
        ({ params }) => (params as Partial<ISetRangeValuesMutationParams>)?.cellValue === cells,
      ) ?? false
}
