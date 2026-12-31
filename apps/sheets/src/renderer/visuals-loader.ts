// SPDX-License-Identifier: Apache-2.0
// The workbook visuals load when a workbook has any (docs/spec/editors.md, Sheets chrome,
// First open): a plain workbook never downloads them.
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { LazyWorkbookState } from './univer-state'

// Each one by its name: the check for unused exports and the bundler see no other use.
async function load() {
  const {
    installWorkbookVisuals,
    installSparklines,
    installCellImages,
    keepSizes,
    cellImagesNow,
    keptAnchor,
  } = await import('./WorkbookVisuals')
  return {
    installWorkbookVisuals,
    installSparklines,
    installCellImages,
    keepSizes,
    cellImagesNow,
    keptAnchor,
  }
}
type WorkbookVisuals = Awaited<ReturnType<typeof load>>

let loaded: WorkbookVisuals | undefined
let loading: Promise<WorkbookVisuals> | undefined

/** The visuals' installers once their code has loaded, else undefined. */
export const loadedWorkbookVisuals = (): WorkbookVisuals | undefined => loaded

/** Loads the visuals' code once; a failed load can be retried. */
export function loadWorkbookVisuals(): Promise<WorkbookVisuals> {
  loading ??= load().then(
    (visuals) => (loaded = visuals),
    (error: unknown) => {
      loading = undefined
      throw error
    },
  )
  return loading
}

/** Whether cells may show pictures: the file's, or ones placed in this session. */
export const mayHaveCellPictures = ({ file, editJournal }: LazyWorkbookState): boolean =>
  !!editJournal.placedInCell || file.sheets.some(({ cellImages }) => cellImages.length > 0)

/** The picture a cell shows, once the visuals' code is in. */
export const cellPictureIn = (
  state: LazyWorkbookState,
  sheetId: string,
  row: number,
  column: number,
) =>
  mayHaveCellPictures(state)
    ? loaded?.cellImagesNow(state, sheetId).find((at) => at.row === row && at.column === column)
    : undefined

/** Whether cells of the area show pictures, which go along only when the cells themselves move. */
export const holdsCellPictures = (
  state: LazyWorkbookState,
  sheetId: string,
  { startRow, endRow, startColumn, endColumn }: RangeBounds,
): boolean =>
  mayHaveCellPictures(state) &&
  (!loaded ||
    loaded
      .cellImagesNow(state, sheetId)
      .some(
        ({ row, column }) =>
          row >= startRow && row <= endRow && column >= startColumn && column <= endColumn,
      ))
