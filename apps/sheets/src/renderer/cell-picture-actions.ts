// SPDX-License-Identifier: Apache-2.0
// A picture goes into a cell and out of it (docs/spec/editors/spreadsheet.md, Drawings in cells).
// One the session put there is the cell's own content (`custom.picture`, a data: URL), so it goes
// where the cell goes, an Undo included, and ends with another content.
import { ICommandService, type ICellData, type Nullable } from '@univerjs/core'
import { SetRangeValuesCommand } from '@univerjs/sheets'
import {
  ContextMenuGroup,
  ContextMenuPosition,
  IMenuManagerService,
  MenuItemType,
} from '@univerjs/ui'
import { Observable } from 'rxjs'
import { t } from './i18n/locale'
import { mediaDataUrl } from './media-data-url'
import { inOneStep } from './undo-batch'
import { activeSheetTarget, type LazyWorkbookState, type UniverRuntime } from './univer-state'
import { cellPictureIn } from './visuals-loader'

/** What a file can have in a cell. */
export const isCellPicture = (url: string) => /^data:image\/(?:png|jpeg|gif);base64,/.test(url)

function setContent(
  runtime: UniverRuntime,
  { sheetId, row, column }: { sheetId: string; row: number; column: number },
  custom: ICellData['custom'],
): boolean {
  const workbook = runtime.univerAPI.getActiveWorkbook()!
  // a merged cell has its content in its first
  const range = workbook.getSheetBySheetId(sheetId)!.getCellMergeData(row, column)?.getRange()
  const [r, c] = [range?.startRow ?? row, range?.startColumn ?? column]
  const value: Nullable<ICellData> = { v: null, p: null, f: null, si: null, custom }
  return runtime.univer
    .__getInjector()
    .get(ICommandService)
    .syncExecuteCommand(SetRangeValuesCommand.id, {
      unitId: workbook.getId(),
      subUnitId: sheetId,
      range: { startRow: r, endRow: r, startColumn: c, endColumn: c },
      value,
    })
}

/** Excel's Place in Cell; `remove` takes away the picture that floated, false when it cannot go. */
export function placeInCell(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  cell: { sheetId: string; row: number; column: number },
  url: string,
  remove: () => boolean = () => true,
): boolean {
  return inOneStep(runtime, state, () => remove() && setContent(runtime, cell, { picture: url }))
}

type FloatPicture = (
  cell: { state: LazyWorkbookState; sheetId: string; row: number; column: number },
  url: string,
) => Promise<() => void>

/** Excel's Place over Cells: the picture of a cell floats with its corner there. */
export async function placeOverCells(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  cell: { sheetId: string; row: number; column: number },
  float: FloatPicture,
): Promise<boolean> {
  const picture = cellPictureIn(state, cell.sheetId, cell.row, cell.column)
  if (!picture) return false
  const { sessionId } = state.file
  const url =
    picture.url ??
    (await mediaDataUrl(
      await window.desktopApi.readWorkbookMedia({ sessionId, visualId: picture.id }),
    ))
  if (!url) return false
  const insert = await float({ ...cell, state }, url)
  return inOneStep(runtime, state, () => {
    const cleared = setContent(runtime, cell, null)
    if (cleared) insert()
    return cleared
  })
}

const PLACE_OVER = 'gladoffice.command.place-over-cells'

/** The item of the cells' menu, there only on a cell with a picture. */
export function installPlaceOverCells(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
  float: FloatPicture,
): void {
  const injector = runtime.univer.__getInjector()
  const active = () => {
    const { sheet, range } = activeSheetTarget(runtime)
    const state = stateRef.current
    if (!state || !sheet || !range) return null
    const cell = { sheetId: sheet.getSheetId(), row: range.getRow(), column: range.getColumn() }
    return cellPictureIn(state, cell.sheetId, cell.row, cell.column) ? { state, cell } : null
  }
  injector.get(ICommandService).registerCommand({
    id: PLACE_OVER,
    type: 0,
    handler: async () => {
      const on = active()
      return !!on && placeOverCells(runtime, on.state, on.cell, float)
    },
  })
  injector.get(IMenuManagerService).mergeMenu({
    [ContextMenuPosition.MAIN_AREA]: {
      [ContextMenuGroup.OTHERS]: {
        [PLACE_OVER]: {
          order: 99,
          menuItemFactory: () => ({
            id: PLACE_OVER,
            type: MenuItemType.BUTTON,
            title: t('appPlaceOverCells'),
            // asked each time the menu opens
            hidden$: new Observable<boolean>((seen) => seen.next(!active())),
          }),
        },
      },
    },
  })
}
