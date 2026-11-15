// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { BooleanNumber, type IRange } from '@univerjs/core'
import { IFindReplaceService } from '@univerjs/preset-sheets-find-replace'
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { t } from '../i18n/locale'
import type { UniverRuntime } from '../univer-state'

/// Jumps to an internal link target like `Sheet1!A1` or `'My Sheet'!B2`.
/**
 * scrollToCell computes its frozen-pane offset from DEFAULT row sizes, so
 * custom-height frozen rows hide the revealed cell underneath the pane
 * (search/Go To landed the match behind the frozen header). Iteratively
 * correct: if the viewport starts past the target after
 * the scroll, re-scroll by the measured overshoot — converges immediately
 * for uniform-height regions and stops as soon as the target is visible.
 */
/** newest reveal wins: rapid Find Next/Previous must not let an older
 *  correction loop keep scrolling after a newer one started */
let revealGeneration = 0

function isRtlFacadeSheet(sheet: {
  getSheet?(): { getConfig(): { rightToLeft?: BooleanNumber } }
}): boolean {
  try {
    return sheet.getSheet?.().getConfig().rightToLeft === BooleanNumber.TRUE
  } catch {
    return false
  }
}

export async function revealCellBelowFreeze(
  sheet: {
    scrollToCell(row: number, column: number): unknown
    getVisibleRange(): IRange | null
    getSheet?(): { getConfig(): { rightToLeft?: BooleanNumber } }
  },
  row: number,
  column: number,
): Promise<void> {
  // aim one row above the target: the offset error is fractional rows, so a
  // position converged exactly on the target can still leave it half-sliced
  // under the pane — with the predecessor as the boundary row the target is
  // whole. Every scrollToCell call re-applies the same broken offset, so the
  // compensation folds into one running aim; the scroll and its viewport
  // update settle asynchronously, hence the waits between measurements.
  const generation = ++revealGeneration
  if (isRtlFacadeSheet(sheet)) {
    // On an RTL sheet scrollToCell parks the target at the viewport's
    // visually-left (max-column) edge — a full jump, not a reveal. Univer's
    // own minimal reveal (rtl-grid-mirror) has usually just made the target
    // visible; once that scroll has rendered, keep its position.
    await new Promise((resolve) => setTimeout(resolve, 60))
    if (generation !== revealGeneration) return
    let visible: IRange | null
    try {
      visible = sheet.getVisibleRange()
    } catch {
      return
    }
    if (
      visible &&
      row >= visible.startRow &&
      row <= visible.endRow &&
      column >= visible.startColumn &&
      column <= visible.endColumn
    )
      return
  }
  // Already fully visible → nothing to reveal. getVisibleRange starts below
  // the frozen pane, so a target hidden under it reads as out of range and
  // still gets the corrective scroll. Without this short-circuit every
  // re-emission of an unchanged match (find research after streamed patches)
  // re-scrolls the viewport.
  try {
    const visible = sheet.getVisibleRange()
    if (
      visible &&
      row >= visible.startRow &&
      row <= visible.endRow &&
      column >= visible.startColumn &&
      column <= visible.endColumn
    ) {
      return
    }
  } catch {
    // no scroll render controller yet — proceed with the reveal
  }
  const aimRow = Math.max(0, row - 1)
  let scrollRow = aimRow
  let scrollColumn = column
  let lastStartRow = -1
  let lastStartColumn = -1
  sheet.scrollToCell(scrollRow, scrollColumn)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 60))
    if (generation !== revealGeneration) return // superseded by a newer reveal
    let visible: IRange | null
    try {
      visible = sheet.getVisibleRange()
    } catch {
      return
    }
    if (!visible) return
    // over*: the viewport starts past the aim (target hidden under the pane).
    // under*: a correction clamped at 0 left the target below/right of the
    // viewport — the aim being visible is not enough, the target must be too.
    // The two cannot both be positive: overRows > 0 puts the whole viewport
    // at or past the target row.
    const overRows = Math.max(0, visible.startRow - aimRow)
    const underRows = Math.max(0, row - visible.endRow)
    const overColumns = Math.max(0, visible.startColumn - column)
    const underColumns = Math.max(0, column - visible.endColumn)
    if (overRows === 0 && overColumns === 0 && underRows === 0 && underColumns === 0) return
    // an aim inside the frozen pane (target on the first scrollable row) can
    // never be reached — the viewport clamps at the pane edge with the target
    // visible right below it, so a correction that moved nothing is done
    if (visible.startRow === lastStartRow && visible.startColumn === lastStartColumn) return
    lastStartRow = visible.startRow
    lastStartColumn = visible.startColumn
    scrollRow = Math.max(0, scrollRow - overRows + underRows)
    scrollColumn = Math.max(0, scrollColumn - overColumns + underColumns)
    sheet.scrollToCell(scrollRow, scrollColumn)
  }
}

/** The find bar's own reveal shares the broken freeze offset: re-reveal each
 *  navigated-to match (r135). The match position comes from the find service —
 *  the find bar highlights matches WITHOUT moving the active range. */
/**
 * redi's injector tracks resolution depth in a bare counter with no
 * try/finally: a construction that throws leaks one increment, and a retry
 * loop whose construction keeps throwing (each swallowed by a caller's
 * catch) walks the counter to MAX_RESOLUTIONS_QUEUED (300) — after which
 * EVERY facade call throws CircularDependencyError and the app is bricked
 * until reload (seen after add_table_column followed by a row delete).
 * Wrap the public entry points so an unwound exception restores the depth.
 */
export function installInjectorResolutionGuard(runtime: UniverRuntime): void {
  const injector = runtime.univer.__getInjector() as unknown as Record<string, unknown> & {
    resolutionOngoing?: number
  }
  for (const method of ['createInstance', 'get', 'invoke']) {
    const original = injector[method] as (...args: unknown[]) => unknown
    if (typeof original !== 'function') continue
    injector[method] = function guarded(this: unknown, ...args: unknown[]) {
      const depth = injector.resolutionOngoing ?? 0
      try {
        return original.apply(this, args)
      } catch (error) {
        if (typeof injector.resolutionOngoing === 'number') {
          injector.resolutionOngoing = depth
        }
        throw error
      }
    }
  }
}

export function installFindRevealFix(runtime: UniverRuntime): () => void {
  const injector = (
    runtime.univer as unknown as { __getInjector(): { get<T>(token: unknown): T } }
  ).__getInjector()
  let service: {
    currentMatch$: { subscribe(next: (match: unknown) => void): { unsubscribe(): void } }
  } | null
  try {
    service = injector.get(IFindReplaceService)
  } catch {
    return () => {} // find-replace not installed in this runtime
  }
  // currentMatch$ re-emits on every research pass — streamed grid patches
  // re-run the search every throttle window, so an unchanged match would be
  // re-revealed forever and the viewport could never leave it.
  // Reveal only when the match moves; explicit find navigation clears the
  // memo so Enter on a wrapped-around single match still jumps back.
  let lastRevealed: string | null = null
  const NAV_OPERATIONS = new Set([
    'ui.operation.go-to-next-match',
    'ui.operation.go-to-previous-match',
    'ui.operation.open-find-dialog',
    'ui.operation.open-replace-dialog',
    'ui.operation.focus-selection',
  ])
  // Clear BEFORE the operation runs: the next/previous handler emits
  // currentMatch$ synchronously, so an after-execution listener would clear
  // the memo too late and a wrap-around Enter onto the same match would be
  // skipped.
  const navListener = runtime.univerAPI.onBeforeCommandExecute((command: { id: string }) => {
    if (NAV_OPERATIONS.has(command.id)) lastRevealed = null
  })
  const subscription = service?.currentMatch$?.subscribe((match) => {
    const typed = match as {
      unitId?: string
      range?: { subUnitId?: string; range?: IRange }
    } | null
    const range = typed?.range?.range
    if (!range) return
    const key = `${typed?.unitId}:${typed?.range?.subUnitId}:${range.startRow}:${range.startColumn}`
    if (key === lastRevealed) return
    lastRevealed = key
    // after the plugin's own (mis-offset) scroll settles
    window.setTimeout(() => {
      const sheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
      if (!sheet) return
      void revealCellBelowFreeze(sheet, range.startRow, range.startColumn)
    }, 0)
  })
  return () => {
    navListener.dispose()
    subscription?.unsubscribe()
  }
}

export function navigateToAnchor(
  runtime: UniverRuntime,
  location: string,
  setMessage: (message: string) => void,
): void {
  const match = /^'?([^'!]+)'?!(\$?[A-Z]+\$?[0-9]+)/.exec(location)
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!match?.[1] || !match[2] || !workbook) {
    setMessage(t('appLinkInternal', { location }))
    return
  }
  const sheet = workbook.getSheets().find((candidate) => candidate.getSheetName() === match[1])
  if (!sheet) {
    setMessage(t('appLinkSheetNotFound', { name: match[1] }))
    return
  }
  try {
    workbook.setActiveSheet(sheet)
    const coordinates = parseAddress(match[2].replace(/\$/g, ''))
    void revealCellBelowFreeze(sheet, coordinates.row, coordinates.column)
  } catch {
    setMessage(t('appLinkJumpFailed', { location }))
  }
}
