// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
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

/// The drawing and the print rules, out of Sheets' first open: loaded when the preview is first
/// switched on, and kept, so that a sheet that shows it is drawn again at once.
let preview:
  (typeof import('../page-break-preview') & typeof import('../print-settings')) | undefined
async function loadPreview() {
  preview ??= { ...(await import('../page-break-preview')), ...(await import('../print-settings')) }
  return preview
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
    if (!preview || !runtime || !state || !worksheet) return
    const breaks = preview.effectivePageBreaks(state, sheetId)
    if (breaks === null) return
    disposePageBreakLayers(sheetId)
    pageBreakIdRef.current += 1
    const fileSheet = state.file.sheets.find((sheet) => sheet.id === sheetId)
    const ops = state.editJournal.structuralOps.get(sheetId) ?? []
    pageBreakLayersRef.current.set(
      sheetId,
      preview.installPageBreakPreview(
        runtime,
        worksheet,
        preview.sheetPageSetup(state, sheetId),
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

  async function togglePageBreakPreview(): Promise<void> {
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
    try {
      await loadPreview()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
      return
    }
    // another workbook opened meanwhile
    if (lazyWorkbookRef.current !== state) return
    if (preview?.effectivePageBreaks(state, sheetId) === null) {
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
