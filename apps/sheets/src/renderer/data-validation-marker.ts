// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Excel never flags a cell that fails its data-validation rule on screen; the
 * red "invalid data" mark only appears when the user runs Circle Invalid
 * Data. Univer's render controller paints a red corner triangle on every
 * INVALID cell, so a workbook whose list source we cannot evaluate (defined
 * name, structured reference, #REF!, a range outside the streamed window)
 * shows a false marker on the whole validated column. Strip that marker
 * after Univer adds it; dropdowns, input messages and edit-time rejection
 * are untouched.
 */
import { DataValidationRenderMode, InterceptorEffectEnum, isEmptyCell } from '@univerjs/core'
import { SheetDataValidationModel } from '@univerjs/sheets-data-validation'
import type { ICellDataForSheetInterceptor, Nullable } from '@univerjs/core'
import {
  INTERCEPTOR_POINT,
  InterceptCellContentPriority,
  SheetInterceptorService,
} from '@univerjs/sheets'
import { IEditorBridgeService } from '@univerjs/sheets-ui'
import { IDialogService } from '@univerjs/ui'

import type { UniverRuntime } from './univer-state'

/// Univer's INVALID_MARK (dv-render.controller.ts) — the only red `tr` marker
/// the sheet paints.
const INVALID_MARK_COLOR = '#fe4b4b'

export function stripInvalidDataMarker(
  cell: Nullable<ICellDataForSheetInterceptor>,
): Nullable<ICellDataForSheetInterceptor> {
  const marker = cell?.markers?.tr
  if (!marker || marker.color.toLowerCase() !== INVALID_MARK_COLOR) return cell
  const { tr: _dropped, ...rest } = cell.markers ?? {}
  return { ...cell, markers: rest }
}

export function installInvalidDataMarkerSuppression(runtime: UniverRuntime): {
  dispose(): void
} {
  const injector = runtime.univer.__getInjector()
  return injector.get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
    // Just below the data-validation interceptor so this sees its marker.
    priority: InterceptCellContentPriority.DATA_VALIDATION - 1,
    effect: InterceptorEffectEnum.Style,
    handler: (cell, position, next) => {
      // Univer blocks overflow at every list cell, even an empty text-mode
      // cell. Excel lets text spill through these (fixture 16, A6 into B6).
      if (cell?.coverable === false && isEmptyCell(cell)) {
        const rule = injector
          .get(SheetDataValidationModel)
          .getRuleByLocation(position.unitId, position.subUnitId, position.row, position.col)
        if (rule?.type === 'list' && rule.renderMode === DataValidationRenderMode.TEXT) {
          cell = { ...cell, coverable: true }
        }
      }
      return next(stripInvalidDataMarker(cell))
    },
  })
}

// Univer titles its Stop dialog with its own locale string and drops the rule's errorTitle,
// which Excel shows (sheets-agent.md, Data validation). Both of Univer's callers, the cell
// editor and the date picker, reject while the cell is in edit, so its location names the
// rule.
const REJECT_DIALOG_ID = 'reject-input-dialog'

export function installStopAlertTitle(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const dialog = injector.get(IDialogService)
  const open = dialog.open
  const titled: typeof open = (options) => {
    if (options.id === REJECT_DIALOG_ID) {
      const at = injector.get(IEditorBridgeService).getEditLocation()
      const rule = at
        ? injector
            .get(SheetDataValidationModel)
            .getRuleByLocation(at.unitId, at.sheetId, at.row, at.column)
        : undefined
      if (rule?.showErrorMessage && rule.errorTitle)
        options = { ...options, title: { title: rule.errorTitle } }
    }
    return open(options)
  }
  // IDialogService is lazy: the injector hands out redi's proxy, whose get returns the bound
  // method it cached on its own target and whose set writes past that cache to the service,
  // so an assignment never reaches Univer's callers; the patch is defined on the proxy itself
  const define = (value: typeof open) =>
    Object.defineProperty(dialog, 'open', { value, configurable: true, writable: true })
  define(titled)
  return {
    dispose() {
      define(open)
    },
  }
}
