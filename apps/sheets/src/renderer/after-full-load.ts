// SPDX-License-Identifier: Apache-2.0
import type { ChromeDialog } from '../chrome/types'
import { FULL_LOAD_MAX_CELLS } from './app-constants'
import { t } from './i18n/locale'
import type { LazyWorkbookState } from './univer-state'

/** Whether the workbook is loaded in full only when the person asks for just that. */
export const isTooLargeToLoad = ({ file }: Pick<LazyWorkbookState, 'file'>): boolean =>
  file.sheets.reduce((sum, { rowCount, columnCount }) => sum + rowCount * columnCount, 0) >
  FULL_LOAD_MAX_CELLS

/**
 * For a command that the loaded part of a workbook is not enough for: offers to load the rest.
 * `moves`: the command moves cells, which a large workbook allows only without formulas
 * (isWholeInGrid), so loading one that has some would not help.
 */
export function offerFullLoad(
  state: LazyWorkbookState,
  openDialog: (dialog: ChromeDialog) => void,
  setMessage: (message: string) => void,
  moves = true,
): void {
  const { preloadComplete, preloadRunning } = state.flags
  const hasFormulas = [...state.formulaText.values()].some(({ size }) => size > 0)
  if (!preloadComplete && (preloadRunning || state.formulaMode))
    return setMessage(t('appFullLoadRunning'))
  if (moves && (preloadComplete || hasFormulas)) return setMessage(t('appNeedFullLoadSort'))
  // some commands have said already that they are done
  setMessage('')
  openDialog({ kind: 'full-load', tooLarge: isTooLargeToLoad(state) })
}

/**
 * Runs an export once the workbook's full load ends (docs/spec/editors/spreadsheet.md,
 * Formats and output): while one runs, `waiting` shows and the export follows it. Without a
 * full load running it runs at once and refuses with its own message, which nothing
 * replaces. A workbook replaced meanwhile drops the export.
 */
export function afterFullLoad(
  ctx: {
    lazyWorkbookRef: { current: LazyWorkbookState | null }
    setMessage(message: string): void
  },
  waiting: string,
  run: () => Promise<unknown>,
): Promise<unknown> {
  const state = ctx.lazyWorkbookRef.current
  if (!state || state.flags.preloadComplete || !state.flags.preloadRunning) return run()
  ctx.setMessage(waiting)
  return (async () => {
    while (state.flags.preloadRunning && !state.flags.preloadComplete) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      if (ctx.lazyWorkbookRef.current !== state) return
    }
    await run()
  })()
}
