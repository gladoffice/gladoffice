// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Page Layout commands, header/footer, freeze journaling and PDF export.
 * Extracted from App.tsx; the App component passes a PageLayoutContext built
 * fresh per call so refs and state never go stale. Page-setup edits journal
 * per-sheet print settings; nothing renders in the grid (Univer has no
 * page-layout view), everything lands in the saved file.
 */
import { mediaDataUrl } from './media-data-url'
import type { DesktopApi, PdfExportRequest } from '../shared/desktop-api'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'

import { columnLabel, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  isSheetRemoved,
  journalSize,
  recordPageSetup,
  type PageSetupJournalState,
} from './edit-journal'
import { t } from './i18n/locale'
import { paperName } from './paper-sizes'
import { effectivePageBreaks } from './page-break-preview'
import { COLOR_SCHEMES, FONT_SCHEMES, THEME_PRESETS } from './themes'
// the print layout loads on the first print, PDF export or AI render (quality.md, Budgets)
import type { HeaderFooterPictureImage, PrintWorksheet } from './print-html'
import { clampTitleRows, sheetPageSetup, type HeaderFooterPictureSlot } from './print-settings'
import { installedVisualFrames, type InstalledVisualFrame } from './visual-state'
import {
  activeSheetTarget,
  type LazyWorkbookState,
  type SheetTarget,
  type UniverRuntime,
  type UniverWorksheet,
} from './univer-state'

import type { PageLayoutContext } from './header-footer-apply'
import { applyWorkbookTheme } from './workbook-theme'
import { hasFormulas, isManualCalculation } from './calc-options'
import { calculateNowApplied, inSettleTime, settleEdits } from './calc-settle'
import { settleConditionalFormats } from './cf-settle'
// the context and Header & Footer's OK, which the chrome calls at once (header-footer-apply.ts)
export type { PageLayoutContext } from './header-footer-apply'
export { handleApplyHeaderFooter } from './header-footer-apply'
// the theme pick, which the AI op runs at once (workbook-theme.ts)
export { applyWorkbookTheme, restyleForTheme } from './workbook-theme'

const PAGE_SETUP_OP_FIELDS = new Set([
  'orientation',
  'paperSize',
  'scale',
  'fitToWidth',
  'fitToHeight',
  'fitToPage',
  'margins',
  'printGridlines',
  'printHeadings',
  'printArea',
])

export function handlePageLayoutCommand(
  ctx: PageLayoutContext,
  rest: string,
  target: SheetTarget = activeSheetTarget(ctx.univerRef.current),
): void {
  const runtime = ctx.univerRef.current
  const state = ctx.lazyWorkbookRef.current
  if (!runtime) return
  if (!state) {
    ctx.setMessage(t('appPageSetupNeedsFile'))
    return
  }
  const worksheet = target.sheet
  const sheetId = worksheet?.getSheetId()
  if (!sheetId || isSheetRemoved(state.editJournal, sheetId)) return
  const recordDirect = (patch: PageSetupJournalState, note: string): void => {
    recordPageSetup(state.editJournal, sheetId, patch)
    ctx.setPendingEdits(
      journalSize(state.editJournal),
      `${sheetId} page setup: ${JSON.stringify(patch)}`,
    )
    ctx.setMessage(t('appPageSetupRecorded', { note }))
    ctx.refreshPageBreakPreview?.()
  }
  // Fields set_page_setup carries (fitToPage is derived by the executor);
  // breaks and print titles have no op yet and journal directly.
  const record = (patch: PageSetupJournalState, note: string): void => {
    if (!Object.keys(patch).every((key) => PAGE_SETUP_OP_FIELDS.has(key))) {
      recordDirect(patch, note)
      return
    }
    const op: WorkbookOperation = {
      op: 'set_page_setup',
      sheetId,
      ...(patch.orientation !== undefined ? { orientation: patch.orientation } : {}),
      ...(patch.paperSize !== undefined ? { paperSize: patch.paperSize } : {}),
      ...(patch.scale !== undefined ? { scale: patch.scale } : {}),
      ...(patch.fitToWidth !== undefined ? { fitToWidth: patch.fitToWidth } : {}),
      ...(patch.fitToHeight !== undefined ? { fitToHeight: patch.fitToHeight } : {}),
      ...(patch.margins !== undefined ? { margins: patch.margins } : {}),
      ...(patch.printGridlines !== undefined ? { printGridlines: patch.printGridlines } : {}),
      ...(patch.printHeadings !== undefined ? { printHeadings: patch.printHeadings } : {}),
      ...(patch.printArea !== undefined ? { printArea: patch.printArea } : {}),
    }
    void ctx
      .runOps([op], t('appPageSetupRecorded', { note }))
      .then((outcome) => outcome.ok && ctx.refreshPageBreakPreview?.())
  }
  const separator = rest.indexOf(':')
  const key = separator === -1 ? rest : rest.slice(0, separator)
  const value = separator === -1 ? '' : rest.slice(separator + 1)
  const prior = state.editJournal.pageSetup.get(sheetId) ?? {}
  switch (key) {
    case 'orientation':
      if (value !== 'portrait' && value !== 'landscape') return
      record(
        { orientation: value },
        value === 'portrait' ? t('appOrientationPortrait') : t('appOrientationLandscape'),
      )
      return
    case 'margins':
      if (value !== 'normal' && value !== 'wide' && value !== 'narrow') return
      record(
        { margins: value },
        t(
          value === 'normal'
            ? 'appMarginsNormal'
            : value === 'wide'
              ? 'appMarginsWide'
              : 'appMarginsNarrow',
        ),
      )
      return
    case 'paper': {
      const code = Number(value)
      if (!Number.isInteger(code) || code < 1 || code > 118) return
      record({ paperSize: code }, t('appPaperSizeNote', { name: paperName(code, t) }))
      return
    }
    case 'scale': {
      const scale = Number(value)
      if (!Number.isInteger(scale) || scale < 10 || scale > 400) return
      record({ scale, fitToPage: false }, t('appPrintScaleNote', { scale }))
      return
    }
    case 'fit-width':
    case 'fit-height': {
      const pages = Number(value)
      if (!Number.isInteger(pages) || pages < 0 || pages > 1_000) return
      // Excel treats the untouched other axis as Automatic (0) once
      // fit-to-page engages.
      const fitToWidth = key === 'fit-width' ? pages : (prior.fitToWidth ?? 0)
      const fitToHeight = key === 'fit-height' ? pages : (prior.fitToHeight ?? 0)
      const fitValue = pages === 0 ? t('appFitAutomatic') : t('appFitPages', { count: pages })
      record(
        { fitToWidth, fitToHeight, fitToPage: fitToWidth > 0 || fitToHeight > 0 },
        key === 'fit-width'
          ? t('appFitWidthNote', { value: fitValue })
          : t('appFitHeightNote', { value: fitValue }),
      )
      return
    }
    case 'print-gridlines':
      record(
        { printGridlines: value === '1' },
        value === '1' ? t('appGridlinesWillPrint') : t('appGridlinesWontPrint'),
      )
      return
    case 'print-headings':
      record(
        { printHeadings: value === '1' },
        value === '1' ? t('appHeadingsWillPrint') : t('appHeadingsWontPrint'),
      )
      return
    case 'print-area': {
      if (value === 'clear') {
        record({ printArea: null }, t('appPrintAreaCleared'))
        return
      }
      const range = target.range
      if (!range) {
        ctx.setMessage(t('appSelectPrintRange'))
        return
      }
      const startColumn = range.getColumn()
      const startRow = range.getRow()
      const area =
        `${columnLabel(startColumn)}${startRow + 1}` +
        `:${columnLabel(startColumn + range.getWidth() - 1)}${startRow + range.getHeight()}`
      record({ printArea: area }, t('appPrintAreaNote', { area }))
      return
    }
    case 'theme':
    case 'theme-colors':
    case 'theme-fonts': {
      const colors =
        key === 'theme-fonts' ? undefined : COLOR_SCHEMES.find((entry) => entry.id === value)
      const fonts =
        key === 'theme-colors'
          ? undefined
          : key === 'theme'
            ? THEME_PRESETS.find((entry) => entry.id === value)?.fonts
            : FONT_SCHEMES.find((entry) => entry.id === value)
      if (colors === undefined && fonts === undefined) return
      const applied = applyWorkbookTheme(runtime, ctx.lazyWorkbookRef, state, { colors, fonts })
      if (applied === 'no-theme') {
        ctx.setMessage(t('appThemeNeedsThemePart'))
        return
      }
      ctx.setPendingEdits(journalSize(state.editJournal), 'the theme')
      ctx.setMessage(t('appThemeApplied', { name: applied.name || value }))
      return
    }
    case 'breaks': {
      if (value !== 'insert' && value !== 'remove' && value !== 'reset') return
      const current = effectivePageBreaks(state, sheetId)
      if (current === null) {
        ctx.setMessage(t('appBreaksNeedIndexed'))
        return
      }
      if (value === 'reset') {
        record({ rowBreaks: [], colBreaks: [] }, t('appBreaksReset'))
        return
      }
      const range = target.range
      if (!range || !worksheet) {
        ctx.setMessage(t('appBreaksNeedCell'))
        return
      }
      const row = range.getRow()
      const column = range.getColumn()
      // Excel: a full-row selection places only the horizontal break, a
      // full-column selection only the vertical one; a cell places both.
      const fullRow = range.getWidth() >= worksheet.getMaxColumns()
      const fullColumn = range.getHeight() >= worksheet.getMaxRows()
      const wantRow = !fullColumn && row > 0
      const wantColumn = !fullRow && column > 0
      if (value === 'insert') {
        if (!wantRow && !wantColumn) {
          ctx.setMessage(t('appBreaksNeedCell'))
          return
        }
        const rowBreaks = wantRow
          ? [...new Set([...current.rowBreaks, row])].sort((a, b) => a - b)
          : current.rowBreaks
        const colBreaks = wantColumn
          ? [...new Set([...current.colBreaks, column])].sort((a, b) => a - b)
          : current.colBreaks
        record({ rowBreaks, colBreaks }, t('appBreakInserted'))
        return
      }
      const rowBreaks = current.rowBreaks.filter((id) => !(wantRow && id === row))
      const colBreaks = current.colBreaks.filter((id) => !(wantColumn && id === column))
      if (
        rowBreaks.length === current.rowBreaks.length &&
        colBreaks.length === current.colBreaks.length
      ) {
        ctx.setMessage(t('appBreakNoneHere'))
        return
      }
      record({ rowBreaks, colBreaks }, t('appBreakRemoved'))
      return
    }
    case 'print-titles': {
      if (value === 'clear') {
        record({ printTitles: null }, t('appPrintTitlesCleared'))
        return
      }
      if (value === 'first-row') {
        record({ printTitles: '1:1' }, t('appRow1Repeats'))
        return
      }
      const range = target.range
      if (!range) {
        ctx.setMessage(t('appSelectRepeatRows'))
        return
      }
      const start = range.getRow() + 1
      // Cap at the layout's 21 title rows so a tall selection still repeats
      // its top rows instead of being dropped downstream as an over-cap span.
      const rows = clampTitleRows(start, range.getRow() + range.getHeight())
      record({ printTitles: rows }, t('appRowsRepeat', { rows }))
      return
    }
    default:
      return
  }
}

/// The active sheet laid out as print HTML with its Page Layout settings, or
/// null (after a status message) when the workbook is not ready for it. Fails with `late` when
/// an edit's results do not come; without it the caller has waited.
async function activeSheetPrintPayload(
  ctx: PageLayoutContext,
  messages: { readonly notLoaded: string; readonly preparing: string; readonly late?: string },
  worksheet = activeSheetTarget(ctx.univerRef.current).sheet,
): Promise<PdfExportRequest | null> {
  const runtime = ctx.univerRef.current
  if (!runtime || !worksheet) {
    ctx.setMessage(t('appActiveSheetUnavailable'))
    return null
  }
  const state = ctx.lazyWorkbookRef.current
  if (state && !state.flags.preloadComplete) {
    ctx.setMessage(messages.notLoaded)
    return null
  }
  ctx.setMessage(messages.preparing)
  if (messages.late !== undefined && !(await settleEdits(runtime, state)))
    throw new Error(messages.late)
  return sheetPrintPayload(ctx, worksheet, state)
}

/// What laying a sheet out for print needs (the AI's render tool has no status line).
type PrintPayloadContext = Pick<PageLayoutContext, 'requestVisualInstall'>

/// `worksheet` (the active one) laid out as print HTML with its Page Layout
/// settings; `printAreas` replaces its print areas (A1 ranges).
export async function sheetPrintPayload(
  ctx: PrintPayloadContext,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState | null,
  printAreas?: readonly string[],
): Promise<PdfExportRequest> {
  const sheetId = worksheet.getSheetId()
  const journal = state?.editJournal.pageSetup.get(sheetId) ?? {}
  const fileSetup = state?.sheetFilePageSetups.get(sheetId) ?? null
  const fileSheet = state?.file.sheets.find((sheet) => sheet.id === sheetId)
  const setup = sheetPageSetup(state, sheetId)
  const baseName = (state?.file.name ?? 'Book1').replace(/\.[^.]+$/, '')
  const pictures = state
    ? await loadHeaderFooterPictures(state.file.sessionId, setup.headerFooterPictures)
    : new Map<string, HeaderFooterPictureImage>()
  const [frames, { buildSheetPrintPayload }, { snapshotPrintVisuals, visualReady }] =
    await Promise.all([
      settledVisualFrames(ctx, state, worksheet),
      import('./print-html'),
      import('./print-visuals'),
    ])
  const chartSheet = fileSheet?.chartSheet === true
  // Excel ignores manual page breaks while the sheet is fitted to pages
  const breaks = state && !setup.fitToPage ? effectivePageBreaks(state, sheetId) : null
  // Excel prints a chart sheet in landscape unless its page setup says otherwise.
  const orientation = chartSheet
    ? (journal.orientation ?? fileSetup?.orientation ?? 'landscape')
    : setup.orientation
  const snapshot = snapshotPrintVisuals(document, frames)
  const payload = buildSheetPrintPayload(
    worksheet as unknown as PrintWorksheet,
    { ...setup, ...breaks, orientation, ...(printAreas ? { printAreas } : {}) },
    `${baseName}.pdf`,
    worksheet.getSheetName(),
    pictures,
    snapshot,
    { chartSheet },
  )
  const ready = new Set(snapshot.visuals.filter(visualReady).map((visual) => visual.id))
  const areas = chartSheet ? [] : (printAreas ?? setup.printAreas).map(parseRange)
  const visualsMissing = sheetVisuals(state, sheetId).some(
    ({ id, anchor }) =>
      !ready.has(id) &&
      (areas.length === 0 ||
        areas.some(
          (area) =>
            anchor.fromRow <= area.endRow &&
            anchor.toRow >= area.startRow &&
            anchor.fromColumn <= area.endColumn &&
            anchor.toColumn >= area.startColumn,
        )),
  )
  return visualsMissing ? { ...payload, visualsMissing } : payload
}

/// A result's status, which says when a chart or picture was left out.
const withMissing = (message: string, payload: PdfExportRequest): string =>
  payload.visualsMissing ? `${message} ${t('appVisualsNotReady')}` : message

/// The status after Export PDF; it names the fonts drawn in a substitute (fonts.md).
function pdfExportMessage(
  result: Awaited<ReturnType<DesktopApi['exportPdf']>>,
  payload: PdfExportRequest,
): string {
  if (result.canceled) return t('appPdfCanceled')
  const fonts = result.substitutedFonts ?? []
  const exported = fonts.length
    ? t('appPdfExportedSubstituted', { path: result.path, fonts: fonts.join(', ') })
    : t('appPdfExported', { path: result.path })
  return withMissing(exported, payload)
}

/// Lays the active sheet out as HTML with its Page Layout settings and asks
/// the main process to render the PDF (hidden window + save dialog).
/// Resolves true when a PDF was written.
export async function handleExportPdf(
  ctx: PageLayoutContext,
  sheet?: UniverWorksheet,
): Promise<boolean> {
  try {
    const payload = await activeSheetPrintPayload(
      ctx,
      {
        notLoaded: t('appPdfNeedsFullLoad'),
        preparing: t('appPdfRendering'),
        late: t('appPdfExportFailed'),
      },
      sheet,
    )
    if (!payload) return false
    const result = await window.desktopApi.exportPdf(payload)
    ctx.setMessage(pdfExportMessage(result, payload))
    return !result.canceled
  } catch (error: unknown) {
    ctx.setMessage(error instanceof Error ? error.message : t('appPdfExportFailed'))
    return false
  }
}

/// The sheets Excel's Entire workbook prints, and the hidden ones; null while opening.
export function workbookSheets(ctx: PageLayoutContext) {
  const state = ctx.lazyWorkbookRef.current
  // an empty sheet prints no page; a chart sheet has a visual and no cells
  const filled = (s: UniverWorksheet) =>
    Object.keys(s.getSheet().getCellMatrix().getMatrix()).length > 0 ||
    sheetVisuals(state, s.getSheetId()).length > 0
  const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
  const sheets = workbook?.getSheets().filter(filled)
  const names = (hidden: boolean) =>
    sheets!.filter((s) => s.isSheetHidden() === hidden).map((s) => s.getSheetName())
  return sheets ? { shown: names(false), hidden: names(true) } : null
}

/// Export PDF's request for the active sheet, for the workspace control's export
/// (docs/spec/agent-rpc.md): the bridge renders it and the shell decides where it goes.
/// The status line is left alone; a workbook that is not ready gives the reason instead,
/// as `{ loading }` while it is still loading (a caller may ask again).
export async function activeSheetPdfRequest(
  ctx: PageLayoutContext,
  sheet?: string,
): Promise<PdfExportRequest | string | { loading: string }> {
  let reason = t('appPdfExportFailed')
  const notLoaded = t('appPdfNeedsFullLoad')
  const runtime = ctx.univerRef.current
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const before = workbook?.getActiveSheet()
  const target = sheet === undefined ? undefined : workbook?.getSheetByName(sheet)
  // the sheet's charts lay out only while it is the active one (settledVisualFrames); a
  // workbook still finishing its open can make the file's active sheet active again during the
  // waits below (an early ask printed that sheet instead of the asked one), so after each
  const activate = () => {
    if (target && workbook && workbook.getActiveSheet().getSheetId() !== target.getSheetId())
      workbook.setActiveSheet(target)
  }
  try {
    if (sheet !== undefined && workbook && !target) return t('appNoSheetNamed', { name: sheet })
    activate()
    const settled =
      runtime && workbook && ctx.lazyWorkbookRef.current?.flags.preloadComplete !== false
        ? (await settleFormulas(runtime)) &&
          (await settleEdits(runtime, ctx.lazyWorkbookRef.current))
        : true
    activate()
    if (runtime && workbook)
      await settleConditionalFormats(
        runtime,
        workbook.getId(),
        workbook.getActiveSheet().getSheetId(),
      )
    activate()
    const payload = await activeSheetPrintPayload(
      {
        ...ctx,
        setMessage: (message) => {
          reason = message
        },
      },
      { notLoaded, preparing: t('appPdfRendering') },
    )
    // no runtime or sheet yet: Univer is still making the workbook
    const opening = reason === notLoaded || reason === t('appActiveSheetUnavailable')
    if (!payload) return opening ? { loading: reason } : reason
    return settled ? payload : { ...payload, formulasPending: true }
  } catch (error: unknown) {
    // layout errors (empty print area, oversized sheet, bad titles) name the cause
    return error instanceof Error ? error.message : reason
  } finally {
    // an agent's export leaves the user on their own sheet
    if (before && workbook && workbook.getActiveSheet().getSheetId() !== before.getSheetId())
      workbook.setActiveSheet(before)
  }
}

/// The runtimes whose export recalculation has applied its results: recalculated once each,
/// so a PDF of several sheets recalculates once and RAND or NOW in the open app change once
/// at most.
const settledRuntimes = new WeakSet<UniverRuntime>()
/// The recalculation still running for a runtime: the next sheet or export waits for the
/// same one (again at most `inSettleTime`, again with the notice) instead of starting another.
const pendingRuntimes = new WeakMap<UniverRuntime, Promise<boolean>>()

/// Formulas are computed in the background as the workbook loads: an agent's PDF prints
/// their results, never the grid half-way (conversions.md, Formula results are settled).
/// False when the results were not applied in time.
async function settleFormulas(runtime: UniverRuntime): Promise<boolean> {
  if (settledRuntimes.has(runtime) || isManualCalculation(runtime)) return true
  if (!hasFormulas(runtime)) return true
  let pending = pendingRuntimes.get(runtime)
  if (!pending) {
    // a failed wait prints with the notice, and the entry goes so the next export
    // recalculates again instead of failing on the cached rejection
    pending = calculateNowApplied(runtime)
      .then(
        () => {
          settledRuntimes.add(runtime)
          return true
        },
        () => false,
      )
      .finally(() => pendingRuntimes.delete(runtime))
    pendingRuntimes.set(runtime, pending)
  }
  return inSettleTime(pending)
}

/// Ctrl+P again while the pages are prepared opens no second dialog.
let preparingPrint = false

/// File → Print: the same layout, handed to the system print dialog.
export async function handlePrint(
  ctx: PageLayoutContext,
  sheet?: UniverWorksheet,
): Promise<boolean> {
  if (preparingPrint) return false
  preparingPrint = true
  try {
    const payload = await activeSheetPrintPayload(
      ctx,
      {
        notLoaded: t('appPrintNeedsFullLoad'),
        preparing: t('appPrintPreparing'),
        late: t('appPrintFailed'),
      },
      sheet,
    ).finally(() => (preparingPrint = false))
    if (!payload) return false
    const result = await window.desktopApi.printWorkbook(payload)
    if (result.ok) ctx.setMessage(withMissing(t('appPrintSent'), payload))
    else ctx.setMessage(result.error === undefined ? t('appPrintCanceled') : t('appPrintFailed'))
    return result.ok
  } catch (error: unknown) {
    // layout errors (empty print area, oversized sheet, bad titles) name the cause
    ctx.setMessage(error instanceof Error ? error.message : t('appPrintFailed'))
    return false
  }
}

/// The sheet's charts, pictures and shapes that are not deleted.
const sheetVisuals = (state: LazyWorkbookState | null, sheetId: string) =>
  state
    ? [...state.file.visuals, ...state.editJournal.visualAdds].filter(
        (visual) =>
          visual.sheetId === sheetId && !state.editJournal.visualEdits.get(visual.id)?.remove,
      )
    : []

/// The floating visuals of the sheet with their float DOM laid out. Install
/// runs on a timer after load and after viewport changes, so an export that
/// follows the load closely asks for it and waits for the frames
/// of every visual that is not deleted; visuals without a frame never
/// install, hence the timeout.
async function settledVisualFrames(
  ctx: PrintPayloadContext,
  state: LazyWorkbookState | null,
  worksheet: UniverWorksheet,
): Promise<readonly InstalledVisualFrame[]> {
  const sheetId = worksheet.getSheetId()
  const expected = sheetVisuals(state, sheetId).length
  if (expected === 0) return []
  const before = installedVisualFrames(sheetId)
  // a filter resizes no frame until the next scroll, so they are always measured again: a
  // chart over the rows it hides, or shows again, would keep its old height
  const remeasured = ctx.requestVisualInstall !== undefined
  if (before.length < expected || remeasured) {
    ctx.requestVisualInstall?.()
    const deadline = Date.now() + 3000
    const waiting = () => {
      const now = installedVisualFrames(sheetId)
      return now.length < expected || (remeasured && now === before)
    }
    while (Date.now() < deadline && waiting()) {
      await new Promise((resolve) => setTimeout(resolve, 60))
    }
  }
  const frames = installedVisualFrames(sheetId)
  const { settleVisualNodes } = await import('./print-visuals')
  await settleVisualNodes(document, frames)
  return frames
}

/// Fetches the file's `&G` header/footer pictures as data URLs, keyed by
/// VML slot. Metafiles rasterize to PNG (Chromium cannot paint EMF/WMF); a
/// picture that fails to load is left out — its `&G` then prints nothing,
/// which is also what Excel shows for a slot without a picture.
async function loadHeaderFooterPictures(
  sessionId: string,
  slots: readonly HeaderFooterPictureSlot[],
): Promise<Map<string, HeaderFooterPictureImage>> {
  const pictures = new Map<string, HeaderFooterPictureImage>()
  await Promise.all(
    slots.map(async (slot) => {
      try {
        const media = await window.desktopApi.readWorkbookMedia({ sessionId, visualId: slot.id })
        const dataUrl = await mediaDataUrl(media)
        if (dataUrl) {
          pictures.set(slot.position, { dataUrl, widthPt: slot.widthPt, heightPt: slot.heightPt })
        }
      } catch (reason: unknown) {
        console.warn(`header/footer picture unavailable (${slot.position})`, reason)
      }
    }),
  )
  return pictures
}
