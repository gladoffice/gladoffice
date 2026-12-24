// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { UniverRuntime } from '../univer-state'
import { ILayoutService } from '@univerjs/ui'
import type { WorkbookFile } from '../../shared/desktop-api'
import type { CsvChoice } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { t } from '../i18n/locale'

/** The review notice names at most this many cells, then how many more. */
const REVIEW_SHOWN = 8
/** It stays long enough to read the cells (an info toast's own time is 4 s). */
const REVIEW_NOTICE_MS = 20_000

/**
 * The notice a merged `.gladsheet` opens with (docs/spec/gladsheet.md, The check on open):
 * the cells and rows its check names, at most eight, then "and N more".
 */
export function gladsheetReviewNotice(cells: readonly string[], lasting = false): string {
  const shown = cells.slice(0, REVIEW_SHOWN).join(', ')
  const listed =
    cells.length > REVIEW_SHOWN
      ? t('appGladsheetReviewMore', { cells: shown, n: cells.length - REVIEW_SHOWN })
      : shown
  // references to a sheet or part the workbook lacks have no marks a save collapses
  return t(lasting ? 'appGladsheetLasting' : 'appGladsheetReview', { cells: listed })
}

export interface InspectWorkbookDeps {
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly workbookOpeningRef: RefObject<boolean>
  readonly setOpeningWorkbook: Dispatch<SetStateAction<boolean>>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly openLazyWorkbook: (
    opened: WorkbookFile,
    opts?: { onInitialRangeLoaded?: () => void },
  ) => Promise<boolean>
  readonly setNeedsSave: Dispatch<SetStateAction<boolean>>
}

/// File › Open through the shell picker, and the grid focus handed back after a load; the
/// App controller delegates here with the values it reads at call time.
export function inspectWorkbook(deps: InspectWorkbookDeps) {
  const {
    univerRef,
    workbookOpeningRef,
    setOpeningWorkbook,
    setMessage,
    openLazyWorkbook,
    setNeedsSave,
  } = deps
  // A workbook loaded into an already-mounted view (the prewarmed spare) can
  // leave document focus on a node Univer no longer reads keys from; hand it
  // back to the cell editor unless chrome (AI composer, dialogs) holds it.
  function focusSheetGrid(): void {
    const runtime = univerRef.current
    if (!runtime || !document.hasFocus()) return
    const active = document.activeElement
    const chromeHoldsFocus =
      active !== null &&
      active !== document.body &&
      active.isConnected &&
      !active.closest('#univer-container')
    if (chromeHoldsFocus) return
    runtime.univer.__getInjector().get(ILayoutService).focus()
  }

  /// File › Open's workbook, or the tab's CSV again at another delimiter or decimal (Reopen
  /// as…, the CSV notices; spreadsheet.md, CSV delimiter and CSV decimal separator)
  const handleInspectWorkbook = (): Promise<void> =>
    openFrom(() => window.desktopApi.selectWorkbook())
  const handleReopenText = (choice: CsvChoice): Promise<void> =>
    openFrom(async () => (await window.desktopApi.reopenText?.(choice)) ?? null)

  async function openFrom(select: () => Promise<WorkbookFile | null>): Promise<void> {
    if (workbookOpeningRef.current) return
    workbookOpeningRef.current = true
    setOpeningWorkbook(true)
    // the ambiguous CSV's notice waits for the first range: its button reopens, which an open
    // in progress would refuse
    let opened = false
    let whenOpened = (): void => {}
    const finishOpening = (): void => {
      workbookOpeningRef.current = false
      setOpeningWorkbook(false)
      focusSheetGrid()
      opened = true
      whenOpened()
      whenOpened = () => {}
    }
    try {
      if (!window.desktopApi) {
        throw new Error(t('appBridgeUnavailable'))
      }
      const selected = await select()
      if (!selected) {
        setMessage(t('appOpenCanceled'))
        finishOpening()
        return
      }
      if (!(await openLazyWorkbook(selected, { onInitialRangeLoaded: finishOpening }))) {
        finishOpening()
        setMessage(t('appOpenFailed'))
        return
      }
      // A new workbook is blank (unsavedNew): nothing to save until its first edit, so
      // Save stays disabled (docs/spec/shell.md, Quick access); an opened file is saved.
      setNeedsSave(false)
      setMessage(t('appOpened', { name: selected.name }))
      // a CSV larger than a sheet: say what was left out, as Excel does; bytes that are no text;
      // an ambiguous CSV or one with comma decimals: one button opens it the other way (one toast
      // shows at a time, so they share it)
      const encoding = selected.invalidBytes
      const cut = [
        ...(selected.truncatedRows || selected.truncatedColumns ? [t('appCsvCut')] : []),
        ...(encoding ? [t('appInvalidBytes', { encoding })] : []),
      ].join(' ')
      const alternative = selected.delimiterAlternative
      const offer =
        alternative !== undefined
          ? (['appCsvOpenedDecimal', 'appCsvOpenSeparators', { delimiter: alternative }] as const)
          : selected.commaDecimals
            ? ([
                'appCsvCommaDecimals',
                'appCsvOpenCommaDecimals',
                { delimiter: selected.textDelimiter, decimal: ',' },
              ] as const)
            : undefined
      if (offer) {
        const [text, label, choice] = offer
        const notice = () =>
          showToast(`${cut} ${t(text)}`.trim(), cut ? 'error' : 'info', null, {
            duration: REVIEW_NOTICE_MS,
            action: { label: t(label), onClick: () => void handleReopenText(choice) },
          })
        if (opened) notice()
        else whenOpened = notice
      } else if (cut) showToast(cut, 'error')
      // a newer GladOffice's .gladsheet opens read-only until Save As (shell.md); a merged
      // one names what a person should check before saving marks it reviewed
      const notices = [
        ...(selected.newerMinor ? [t('appGladsheetNewer')] : []),
        ...(selected.reviewCells?.length ? [gladsheetReviewNotice(selected.reviewCells)] : []),
        ...(selected.lastingCells?.length
          ? [gladsheetReviewNotice(selected.lastingCells, true)]
          : []),
      ]
      if (notices.length) setMessage(notices.join(' '))
      for (const notice of notices)
        showToast(notice, 'info', undefined, { duration: REVIEW_NOTICE_MS })
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : t('appOpenFailed'))
      finishOpening()
    }
  }
  return { focusSheetGrid, handleInspectWorkbook, handleReopenText }
}
