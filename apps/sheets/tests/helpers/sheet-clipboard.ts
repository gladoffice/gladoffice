// SPDX-License-Identifier: Apache-2.0
// Univer's own clipboard service with its paste hooks, for a grid without a canvas. Needs jsdom.
import {
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  LocaleService,
  type Injector,
  type Worksheet,
} from '@univerjs/core'
import { SheetsSelectionsService } from '@univerjs/sheets'
import {
  SheetClipboardController,
  SheetClipboardService,
  type ISheetClipboardHook,
} from '@univerjs/sheets-ui'

type AnyClass = new (...args: unknown[]) => Record<string, (...args: unknown[]) => unknown>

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
    _initPastingHook(): ISheetClipboardHook
    _initSpecialPasteHooks(): ISheetClipboardHook[]
  }
  for (const hook of [controller._initPastingHook(), ...controller._initSpecialPasteHooks()])
    clipboard.addClipboardHook!(hook)
  return clipboard
}
