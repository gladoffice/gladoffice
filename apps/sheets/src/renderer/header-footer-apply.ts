// SPDX-License-Identifier: Apache-2.0
/**
 * The page-layout context and Insert › Header & Footer's OK, apart from the Page Layout
 * commands and PDF export (page-layout-actions.ts, which re-exports both): the dialog's
 * OK answers at once, while the commands load with their first use, out of Sheets' first
 * open (quality.md, Budgets).
 */
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { headerFooterFits } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { isSheetRemoved, journalSize, recordPageSetup } from './edit-journal'
import type { HeaderFooterResult } from './dialog-models'
import { sheetPageSetup, type HeaderFooterPair } from './print-settings'
import { t } from './i18n/locale'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { inOneStep } from './undo-batch'

/** The App refs/state the page-layout actions need; built fresh per call. */
export interface PageLayoutContext {
  univerRef: { readonly current: UniverRuntime | null }
  /// The App's live ref (not a snapshot): loadVisibleRange's staleness
  /// guards compare against `.current` after awaits.
  lazyWorkbookRef: { current: LazyWorkbookState | null }
  setMessage: (message: string) => void
  setPendingEdits: (count: number, place: string) => void
  /// Re-renders the Page Break Preview overlay when page geometry changed.
  refreshPageBreakPreview?: () => void
  /// Re-queues the floating visuals' install so a print right after load finds
  /// their frames; optional for callers without visuals.
  requestVisualInstall?: () => void
  /// Page-setup edits run as set_page_setup ops through the shared executor.
  runOps: (
    ops: readonly WorkbookOperation[],
    successMessage?: string | null,
  ) => Promise<ApplyOutcome>
}

/// What the active sheet prints with now: the file's own, with this session's edits.
export function headerFooterOfSheet(
  ctx: PageLayoutContext,
): HeaderFooterPair & { readonly error: string | null } {
  const state = ctx.lazyWorkbookRef.current
  const sheetId =
    ctx.univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId() ?? ''
  const { header, footer } = sheetPageSetup(state, sheetId)
  // the file's page setup comes with the end of the sheet's indexing, as its protection does
  const read =
    !state || state.sheetProtections.has(sheetId) || state.editJournal.sheets.added.has(sheetId)
  return { header, footer, error: read ? null : t('appSheetStillIndexing') }
}

/// Insert → Header & Footer OK: journals the printed header/footer of the
/// active sheet; the save writes the worksheet's <headerFooter> element.
export function handleApplyHeaderFooter(
  ctx: PageLayoutContext,
  result: HeaderFooterResult,
): string | null {
  const state = ctx.lazyWorkbookRef.current
  if (!state) return t('appHfNeedsFile')
  const runtime = ctx.univerRef.current
  const sheetId = runtime?.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
  if (!runtime || !sheetId || isSheetRemoved(state.editJournal, sheetId)) {
    return t('appActiveSheetUnavailable')
  }
  if (!headerFooterFits(result.header) || !headerFooterFits(result.footer)) return t('appHfTooLong')
  inOneStep(runtime, state, () => recordPageSetup(state.editJournal, sheetId, result))
  ctx.setPendingEdits(
    journalSize(state.editJournal),
    `${sheetId} header and footer: ${JSON.stringify(result)}`,
  )
  ctx.setMessage(t('appHfUpdated'))
  return null
}
