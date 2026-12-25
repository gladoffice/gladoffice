// SPDX-License-Identifier: Apache-2.0
// The workbook visuals load when a workbook has any (docs/spec/editors.md, Sheets chrome,
// First open): a plain workbook never downloads them.
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { LazyWorkbookState } from './univer-state'

type WorkbookVisuals = Pick<
  typeof import('./WorkbookVisuals'),
  | 'installWorkbookVisuals'
  | 'installSparklines'
  | 'installCellImages'
  | 'cellImagesNow'
  | 'keptAnchor'
>

let loaded: WorkbookVisuals | undefined
let loading: Promise<WorkbookVisuals> | undefined

/** The visuals' installers once their code has loaded, else undefined. */
export const loadedWorkbookVisuals = (): WorkbookVisuals | undefined => loaded

/** Loads the visuals' code once; a failed load can be retried. */
export function loadWorkbookVisuals(): Promise<WorkbookVisuals> {
  loading ??= import('./WorkbookVisuals').then(
    ({ installWorkbookVisuals, installSparklines, installCellImages, cellImagesNow, keptAnchor }) =>
      (loaded = {
        installWorkbookVisuals,
        installSparklines,
        installCellImages,
        cellImagesNow,
        keptAnchor,
      }),
    (error: unknown) => {
      loading = undefined
      throw error
    },
  )
  return loading
}

/** Whether cells of the area show pictures, which go along only when the cells themselves move. */
export const holdsCellPictures = (
  state: LazyWorkbookState,
  sheetId: string,
  { startRow, endRow, startColumn, endColumn }: RangeBounds,
): boolean =>
  state.file.sheets.some(({ cellImages }) => cellImages.length > 0) &&
  (!loaded ||
    loaded
      .cellImagesNow(state, sheetId)
      .some(
        ({ row, column }) =>
          row >= startRow && row <= endRow && column >= startColumn && column <= endColumn,
      ))
