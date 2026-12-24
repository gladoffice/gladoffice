// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import { effectivePageBreaks, installPageBreakPreview } from '../page-break-preview'
import { t } from '../i18n/locale'
import { netAxisDelta } from '../view-transform'

export interface PageBreakPreviewDeps {
  readonly pageBreakLayersRef: RefObject<Map<string, { dispose(): void }[]>>
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly pageBreakIdRef: RefObject<number>
  readonly pageBreakPreviewSheets: ReadonlySet<string>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly setPageBreakPreviewSheets: Dispatch<SetStateAction<ReadonlySet<string>>>
}

/// Page Break Preview overlay layers per sheet; the App controller delegates here with
/// the values it reads at call time.
export function pageBreakPreview(deps: PageBreakPreviewDeps) {
  const {
    pageBreakLayersRef,
    univerRef,
    lazyWorkbookRef,
    pageBreakIdRef,
    pageBreakPreviewSheets,
    setMessage,
    setPageBreakPreviewSheets,
  } = deps
  function disposePageBreakLayers(sheetId: string): void {
    const layers = pageBreakLayersRef.current.get(sheetId) ?? []
    pageBreakLayersRef.current.delete(sheetId)
    for (const layer of layers) {
      try {
        layer.dispose()
      } catch {
        // The float layer already died with a closed workbook.
      }
    }
  }

  /// (Re)installs the overlay for one sheet that has the preview enabled.
  function installPageBreakLayers(sheetId: string): void {
    const runtime = univerRef.current
    const state = lazyWorkbookRef.current
    const worksheet = runtime?.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
    if (!runtime || !state || !worksheet) return
    const breaks = effectivePageBreaks(state, sheetId)
    if (breaks === null) return
    disposePageBreakLayers(sheetId)
    pageBreakIdRef.current += 1
    const fileSheet = state.file.sheets.find((sheet) => sheet.id === sheetId)
    const ops = state.editJournal.structuralOps.get(sheetId) ?? []
    const pageSetup = state.editJournal.pageSetup.get(sheetId) ?? {}
    const filePaper = state.sheetFilePageSetups.get(sheetId)?.paperSize
    pageBreakLayersRef.current.set(
      sheetId,
      installPageBreakPreview(
        runtime,
        worksheet,
        filePaper === undefined ? pageSetup : { paperSize: filePaper, ...pageSetup },
        breaks,
        {
          rows: (fileSheet?.rowCount ?? 0) + netAxisDelta(ops, 'row'),
          columns: (fileSheet?.columnCount ?? 0) + netAxisDelta(ops, 'column'),
        },
        `page-break-${pageBreakIdRef.current}`,
      ),
    )
  }

  function refreshPageBreakPreview(): void {
    for (const sheetId of pageBreakPreviewSheets) installPageBreakLayers(sheetId)
  }

  function togglePageBreakPreview(): void {
    const state = lazyWorkbookRef.current
    const worksheet = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
    const sheetId = worksheet?.getSheetId()
    if (!state || !sheetId) {
      setMessage(t('appPageSetupNeedsFile'))
      return
    }
    if (pageBreakPreviewSheets.has(sheetId)) {
      disposePageBreakLayers(sheetId)
      setPageBreakPreviewSheets((sheets) => {
        const next = new Set(sheets)
        next.delete(sheetId)
        return next
      })
      setMessage(t('appPageBreakPreviewOff'))
      return
    }
    if (effectivePageBreaks(state, sheetId) === null) {
      setMessage(t('appBreaksNeedIndexed'))
      return
    }
    installPageBreakLayers(sheetId)
    setPageBreakPreviewSheets((sheets) => new Set(sheets).add(sheetId))
    setMessage(t('appPageBreakPreviewOn'))
  }
  return {
    disposePageBreakLayers,
    installPageBreakLayers,
    refreshPageBreakPreview,
    togglePageBreakPreview,
  }
}
