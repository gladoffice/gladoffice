// SPDX-License-Identifier: Apache-2.0
// Excel's "Show a zero in cells that have zero value", switched off in a file's sheet
// (sheetView/@showZeros; docs/spec/editors/spreadsheet.md, Zeros a sheet hides).
import { CellValueType, InterceptorEffectEnum } from '@univerjs/core'
import { INTERCEPTOR_POINT, SheetInterceptorService } from '@univerjs/sheets'
import type { CellScalar } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { resolveDuplicateSource } from './edit-journal'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type HiddenZerosState = Pick<LazyWorkbookState, 'file' | 'editJournal'>

const zeroless = new WeakMap<object, ReadonlySet<string>>()

/// Whether the sheet, or the file's sheet it is a copy of, shows its zeros as blank cells.
export function hidesZeros(state: HiddenZerosState | null, sheetId: string): boolean {
  if (!state) return false
  const { sheets } = state.file
  let hiding = zeroless.get(sheets)
  if (!hiding) {
    hiding = new Set(sheets.filter((sheet) => sheet.showZeros === false).map(({ id }) => id))
    zeroless.set(sheets, hiding)
  }
  if (hiding.size === 0) return false
  return hiding.has(resolveDuplicateSource(state.editJournal, sheetId) ?? '')
}

/// A cell's computed value, also where the cell shows nothing for it: `getValue` reads what is shown.
export function computedValue(range: { getValue(): unknown; getRawValue(): unknown }): CellScalar {
  const shown = range.getValue()
  return ((shown === '' ? range.getRawValue() : shown) ?? null) as CellScalar
}

export function installHiddenZeros(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: HiddenZerosState | null },
): { dispose(): void } {
  const interceptors = runtime.univer.__getInjector().get(SheetInterceptorService)
  return interceptors.intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    // below the number formats (numfmt-fix.ts), which would write the zero again
    priority: 9.3,
    effect: InterceptorEffectEnum.Value,
    handler: (cell, location, next) => {
      const raw = location.rawData
      const isZero =
        raw?.v === 0 || (raw?.t === CellValueType.NUMBER && raw.v !== '' && Number(raw.v) === 0)
      if (!cell || !isZero || raw.t === CellValueType.BOOLEAN) return next(cell)
      if (!hidesZeros(lazyWorkbookRef.current, location.subUnitId)) return next(cell)
      return next({ ...cell, v: '', t: CellValueType.STRING })
    },
  })
}
