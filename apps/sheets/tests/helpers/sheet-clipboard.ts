// SPDX-License-Identifier: Apache-2.0
// Univer's own clipboard service with its paste hooks, the one for formulas too where the grid has
// an engine, for a grid without a canvas. Needs jsdom.
import {
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  LocaleService,
  type Injector,
  type Worksheet,
} from '@univerjs/core'
import { FormulaDataModel, LexerTreeBuilder } from '@univerjs/engine-formula'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { UniverSheetsFormulaUIPlugin } from '@univerjs/sheets-formula-ui'
import {
  SheetClipboardController,
  SheetClipboardService,
  type ISheetClipboardHook,
} from '@univerjs/sheets-ui'

type AnyClass = new (...args: unknown[]) => Record<string, (...args: unknown[]) => unknown>

/** Univer exports only the plugin that brings the class. */
function formulaClipboard(): AnyClass {
  const brought: [AnyClass][] = []
  const plugin = { _injector: { add: (each: [AnyClass]) => brought.push(each) }, _initUIPart() {} }
  UniverSheetsFormulaUIPlugin.prototype.onStarting.call(plugin as never)
  return brought.find(([{ name }]) => name === 'FormulaClipboardController')![0]
}

export function sheetClipboard(
  injector: Injector,
  worksheet: () => Worksheet,
  write: (text: string, html: string) => Promise<void> = async () => {},
) {
  // jsdom gives a style in a shadow root no sheet, which Univer reads
  Object.defineProperty(HTMLStyleElement.prototype, 'sheet', {
    configurable: true,
    get: () => ({ cssRules: [] }),
  })
  const clipboard = new (SheetClipboardService as unknown as AnyClass)(
    { error() {}, log() {} },
    injector.get(IUniverInstanceService),
    injector.get(SheetsSelectionsService),
    { write },
    injector.get(IUndoRedoService),
    injector.get(ICommandService),
    { removeAllShapes() {}, removeShape() {}, addShape: () => 'mark' },
    { show() {} },
    {},
    { getRenderById: () => null, getRenderUnitById: () => null },
    { getColorFromTheme: () => '#000000' },
    injector.get(LocaleService),
    { emit() {} },
    injector,
  )
  const controller = Object.create(SheetClipboardController.prototype, {
    _injector: { value: injector },
    _instanceService: { value: injector.get(IUniverInstanceService) },
    _configService: { value: { getConfig: () => undefined } },
    _getWorksheet: { value: worksheet },
  }) as {
    _initCopyingHooks(): ISheetClipboardHook
    _initPastingRowsHook(): ISheetClipboardHook
    _initPastingColumnsHook(): ISheetClipboardHook
    _initPastingHook(): ISheetClipboardHook
    _initSpecialPasteHooks(): ISheetClipboardHook[]
  }
  for (const hook of [
    controller._initCopyingHooks(),
    controller._initPastingRowsHook(),
    controller._initPastingColumnsHook(),
    controller._initPastingHook(),
    ...controller._initSpecialPasteHooks(),
  ])
    clipboard.addClipboardHook!(hook)
  if (injector.has(FormulaDataModel))
    new (formulaClipboard())(
      injector.get(IUniverInstanceService),
      injector.get(LexerTreeBuilder),
      clipboard,
      injector,
      injector.get(FormulaDataModel),
    )
  return clipboard
}
