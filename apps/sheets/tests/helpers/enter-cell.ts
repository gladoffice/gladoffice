// SPDX-License-Identifier: Apache-2.0
// Closing the cell editor through Univer's own commit, without a canvas. Whether the editor counts
// as edited is given here.
import {
  ICommandService,
  IUniverInstanceService,
  IUndoRedoService,
  LocaleService,
  UniverInstanceType,
  type IDocumentData,
  type IRange,
  type Workbook,
} from '@univerjs/core'
import { IFunctionService, LexerTreeBuilder } from '@univerjs/engine-formula'
import {
  BEFORE_CELL_EDIT,
  SheetsSelectionsService,
  SetRangeValuesMutation,
  SheetInterceptorService,
} from '@univerjs/sheets'
import type { FWorksheet } from '@univerjs/sheets/facade'
import { EditingRenderController, IEditorBridgeService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../src/renderer/univer-state'

/** A cell opened in the editor, changed by `type` and entered; `fill` as Ctrl+Enter does. */
export async function enterCell(
  { runtime, sheet }: { runtime: UniverRuntime; sheet: FWorksheet },
  {
    row = 0,
    column = 0,
    type,
    dirty = !!type,
    fill,
  }: {
    row?: number
    column?: number
    type?: (doc: IDocumentData) => void
    dirty?: boolean
    fill?: IRange | IRange[]
  } = {},
) {
  const injector = runtime.univer.__getInjector()
  const instances = injector.get(IUniverInstanceService)
  const interceptors = injector.get(SheetInterceptorService)
  const commands = injector.get(ICommandService)
  const workbook = instances.getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)!
  const at = { unitId: workbook.getUnitId(), subUnitId: sheet.getSheetId(), row, col: column }
  if (!injector.has(IEditorBridgeService))
    injector.add([IEditorBridgeService, { useValue: {} as IEditorBridgeService }])
  const bridge = Object.assign(injector.get(IEditorBridgeService), {
    getEditCellState: () => ({ unitId: at.unitId, sheetId: at.subUnitId, row, column }),
    getEditorDirty: () => dirty,
  })

  const worksheet = sheet.getSheet()
  const cell = interceptors.writeCellInterceptor.fetchThroughInterceptors(BEFORE_CELL_EDIT)(
    worksheet.getCell(row, column),
    { ...at, workbook, worksheet, origin: worksheet.getCellRaw(row, column) },
  )!
  const model = worksheet.getCellDocumentModelWithFormula(cell, row, column)!.documentModel!
  const doc = structuredClone(model.getSnapshot())
  const opened = doc.body!.dataStream
  type?.(doc)

  let writes = 0
  const listener = commands.onCommandExecuted(({ id }) => {
    if (id === SetRangeValuesMutation.id) writes += 1
  })
  const selections = injector.get(SheetsSelectionsService).getWorkbookSelections(at.unitId)
  if (fill)
    selections.setSelectionsOfWorksheet(
      at.subUnitId,
      [fill].flat().map((range) => ({ range, primary: null, style: null })),
    )
  const inherited = Object.create(EditingRenderController.prototype, {
    _workbookSelections: { value: selections },
  })
  const controller = Object.assign(inherited, {
    _editorBridgeService: bridge,
    _univerInstanceService: instances,
    _sheetInterceptorService: interceptors,
    _commandService: commands,
    _undoRedoService: injector.get(IUndoRedoService),
    _lexerTreeBuilder: injector.get(LexerTreeBuilder),
    _localService: injector.get(LocaleService),
    _functionService: injector.get(IFunctionService),
  }) as { _submitEdit(doc: IDocumentData, wholeSelection: boolean): Promise<boolean> }
  await controller._submitEdit(doc, !!fill)
  listener.dispose()
  return { opened, writes }
}

export const text = (value: string) => (doc: IDocumentData) => {
  doc.body = { dataStream: `${value.replace(/\n/g, '\r')}\r\n` }
  doc.body.paragraphs = [...doc.body.dataStream.matchAll(/\r/g)].map(({ index }) => ({
    startIndex: index,
  }))
}
