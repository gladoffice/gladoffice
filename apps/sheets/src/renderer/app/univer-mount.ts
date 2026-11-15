// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import {
  loadSnapshotIntoUniver,
  installInjectorResolutionGuard,
  installFindRevealFix,
  installWrapMeasureLifecycle,
  loadVisibleRange,
  queueVisualInstall,
  queueSparklineInstall,
  navigateToAnchor,
  disposeVisuals,
  clearLazyState,
} from '../univer-sync'
import { installGridGrowth } from '../grid-growth'
import { installFontLoadRedraw, redrawGrid } from '../font-load-redraw'
import { installMutationFontLoads } from '../mutation-fonts'
import {
  installJournalSuppressionUndoFilter,
  installLoadAutoHeightGate,
  type UniverRuntime,
  type LazyWorkbookState,
} from '../univer-state'
import { isNumericIdentifierText } from '../cell-warning'
import type { SheetsChrome } from '../../chrome/store.svelte'
import {
  LocaleType,
  mergeLocales,
  ThemeService,
  IUndoRedoService,
  InterceptorEffectEnum,
  CellValueType,
  isRealNum,
  getNumfmtParseValueFilter,
} from '@univerjs/core'
import { FormulaExecutedStateType } from '@univerjs/engine-formula'
import { IFindReplaceService } from '@univerjs/find-replace'
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting'
import UniverPresetSheetsConditionalFormattingEnUS from '@univerjs/preset-sheets-conditional-formatting/locales/en-US'
import {
  UniverSheetsCorePreset,
  SheetInterceptorService,
  INTERCEPTOR_POINT,
} from '@univerjs/preset-sheets-core'
import UniverPresetSheetsCoreEnUS from '../univer-core-en'
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation'
import UniverPresetSheetsDataValidationEnUS from '@univerjs/preset-sheets-data-validation/locales/en-US'
import { UniverSheetsDrawingPreset } from '@univerjs/preset-sheets-drawing'
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace'
import UniverPresetSheetsFindReplaceEnUS from '@univerjs/preset-sheets-find-replace/locales/en-US'
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter'
import UniverPresetSheetsFilterEnUS from '@univerjs/preset-sheets-filter/locales/en-US'
import { UniverSheetsNotePreset } from '@univerjs/preset-sheets-note'
import UniverPresetSheetsNoteEnUS from '@univerjs/preset-sheets-note/locales/en-US'
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort'
import UniverPresetSheetsSortEnUS from '@univerjs/preset-sheets-sort/locales/en-US'
import { UniverSheetsTablePreset, UniverSheetsTableUIPlugin } from '@univerjs/preset-sheets-table'
import UniverPresetSheetsTableEnUS from '@univerjs/preset-sheets-table/locales/en-US'
import { greenTheme } from '@univerjs/themes'
import { createUniver } from '../create-univer'
import type { CellBounds } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { installLazyFindBridge } from '../lazy-find'
import { installReplaceAutoSearch } from '../replace-autosearch'
import { installCrossHighlight, type CrossHighlightHandle } from '../cross-highlight'
import { isSelectionDrag, type SelectionAskAnchor, type Point } from '../ai/selection-ask'
import {
  SET_RANGE_VALUES_MUTATION,
  SET_NUMFMT_MUTATION,
  REMOVE_NUMFMT_MUTATION,
} from '../app-constants'
import type { WorkbookReadContext } from '../ai/workbook-readers'
import {
  cellAtClientPoint,
  handleInsertPictureFile,
  type VisualActionContext,
} from '../visual-actions'
import { installTsvClipboardFix } from '../clipboard-tsv'
import { installPastePrivacy } from '../paste-privacy'
import { installRemoteImageGuard } from '../remote-image'
import { installFilteredCopyHook } from '../filtered-copy'
import { installFilterRangeOutlineSuppression } from '../filter-range-outline'
import { installFormulaBarAutosize } from '../formula-bar-autosize'
import { installFormulaDescriptions } from '../formula-descriptions'
import {
  installFormulaViewInterceptor,
  installFormulaTextInterceptor,
  applyShowFormulasView,
} from '../formula-view'
import { installCachedValueFallbackInterceptor } from '../formula-cached-fallback'
import { installSupportedFunctionProbe } from '../function-registry-probe'
import { installCellFilenameFunction } from '../cell-function'
import { installFormulaLexerFix } from '../formula-lexer-fix'
import { installErrorValueAlignment } from '../error-value-align'
import { installFormulaNewlineDisplay } from '../formula-newline-display'
import { installCfDisplayKeyCompare } from '../cf-duplicate-key'
import { installCfFormulaFold } from '../cf-formula-fold'
import { installSheetRenameFix } from '../sheet-rename-fix'
import { installArrowCollapse } from '../arrow-collapse-fix'
import { installCtrlDragFill } from '../ctrl-drag-fill'
import { installContextSubmenuReopenFix } from '../context-submenu-reopen-fix'
import { installUniverMenuFit } from '../univer-menu-fit'
import { installMenuInputEnter } from '../menu-input-enter'
import { installClipboardAnchorTile } from '../clipboard-anchor-tile'
import { installSelectionWrapGuard } from '../selection-wrap-fix'
import { installCellClipAnchorFix } from '../cell-clip-anchor-fix'
import { installBorderOverflowExclusionFix } from '../border-overflow-exclusion'
import { installCfEmptySheetFastPath } from '../cf-empty-fast-path'
import { installMergeBorderFix } from '../merge-border-fix'
import { installThickBorderFix } from '../thick-border-fix'
import { installCenterContinuousRender } from '../center-continuous'
import { installLongTextRender, installForceStringMarkGate } from '../long-text-render'
import { installDistributedRender } from '../distributed-align'
import { installAutofitWrapBudget } from '../autofit-wrap-budget'
import { installAutofitLinePitch } from '../autofit-line-pitch'
import { installHeaderUnhideDebounce } from '../load-perf-patches'
import { installNumberAsTextAlertSeverity } from '../number-as-text-alert'
import { installFormulaStreamHold } from '../formula-stream-hold'
import { installRichTextBidiFix } from '../rich-text-bidi-fix'
import { installRtlTextDirectionFix } from '../rtl-text-fix'
import { installRtlGridMirror } from '../rtl-grid-mirror'
import { installMultiRowAutofit } from '../autofit-multi-row'
import { registerExcelJumpNav } from '../excel-jump-nav'
import { registerExcelShortcuts } from '../excel-shortcuts'
import { installFormatPainter } from '../format-painter'
import { installCopyMaterialize } from '../copy-materialize'
import { installStatusBarFileStats } from '../statusbar-file-stats'
import {
  installStatusBarStatsFilter,
  type StatusBarStatsFilter,
  type StatusBarFunc,
} from '../status-bar-stats'
import {
  numberAsTextAlertLocale,
  insertRowsBelowLocale,
  applyUniverLocale,
} from '../univer-locales'
import { installRuleDetail } from '../univer-rule-detail'
import { installActiveCellDataValidationChrome } from '../data-validation-dropdown'
import { installInvalidDataMarkerSuppression } from '../data-validation-marker'
import { installFormulaNullResultFix } from '../formula-null-result'
import { installNumberFormatFix } from '../numfmt-fix'
import { installIfsEmptySetFix } from '../ifs-empty-set'
import { installCriteriaCompareCacheFix } from '../criteria-compare-cache'
import { installRateFallback } from '../rate-function'
import { installDateFunctions } from '../formula-functions'
import { cellEditRefusal } from '../sheet-edit-guard'
import { flushPendingChartDataSync, type VisualSyncContext } from '../visual-edit-sync'
import { hyperlinkEditAt } from '../edit-journal'
import { getLang, t } from '../i18n/locale'
import { lastSurvivingScreenLine, netAxisDelta, screenToFile } from '../view-transform'
import { installPictureTransfer } from '../picture-paste'
import { installWheelZoomSteps } from '../wheel-zoom'
import { onCalculationModeChange } from '../calc-options'
import type { ChartEditData, ChartVectorRead, ShapeEditChanges } from '../WorkbookVisuals'
import { clearVisualSelection } from '../visual-state'
import { installJournalListener, installStructuralListener } from './sheet-listeners'

/// Plain text of a rich-text cell: neither the raw model nor the view model
/// materializes a v for those — the text lives in the p document. The
/// document-terminating \r\n is stripped (it would break wholeCell matches)
/// and in-document paragraph breaks (\r) become \n, matching extractRichText
/// and the text users actually type.
/// Interceptors run on every cell read (each frame per visible cell, plus
/// every streamed chunk), and numfmt's date/time parser is slow on long
/// strings, so classify each distinct string once. No date, time or number
/// literal is longer than 64 characters.
const dateTextKinds = new Map<string, 'date-like' | 'text'>()
function dateTextKind(value: string): 'date-like' | 'text' {
  if (value.length > 64) return 'text'
  const cached = dateTextKinds.get(value)
  if (cached) return cached
  let kind: 'date-like' | 'text' = 'text'
  if (isNumericIdentifierText(value)) kind = 'date-like'
  else if (!isRealNum(value)) {
    const parsed = getNumfmtParseValueFilter(value)
    if (parsed?.z && /[ymdhs]/i.test(parsed.z)) kind = 'date-like'
  }
  if (dateTextKinds.size >= 50_000) dateTextKinds.clear()
  dateTextKinds.set(value, kind)
  return kind
}

interface UniverMountDeps {
  readonly initialWorkbook: WorkbookSnapshot
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly setCalcManual: Dispatch<SetStateAction<boolean>>
  readonly crossHighlightRef: RefObject<CrossHighlightHandle | null>
  readonly setUniverHist: Dispatch<SetStateAction<{ canUndo: boolean; canRedo: boolean }>>
  readonly handleInspectWorkbook: () => Promise<void>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly setFormatPainterActive: Dispatch<SetStateAction<boolean>>
  readonly chrome: SheetsChrome
  readonly statusBarStatsFilterRef: RefObject<StatusBarStatsFilter | null>
  readonly statusBarFuncsRef: RefObject<readonly StatusBarFunc[]>
  readonly readContext: () => WorkbookReadContext
  readonly setFindReplaceService: Dispatch<SetStateAction<IFindReplaceService | null>>
  readonly setAiSelectionAskAnchor: Dispatch<SetStateAction<SelectionAskAnchor | null>>
  readonly visualViewportKeyRef: RefObject<string>
  readonly visualDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly visualInstallTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly chartEditRef: RefObject<(chartPath: string, edit: ChartEditData) => void>
  readonly chartVectorRef: RefObject<(chartPath: string, range: string) => Promise<ChartVectorRead>>
  readonly shapeEditRef: RefObject<(visualId: string, changes: ShapeEditChanges) => void>
  readonly sparklineDisposablesRef: RefObject<{ dispose(): void }[]>
  readonly sparklineTimerRef: RefObject<ReturnType<typeof setTimeout> | null>
  readonly setZoomPercent: Dispatch<SetStateAction<number>>
  readonly editingCellRef: RefObject<boolean>
  readonly refreshSelectionFormatRef: RefObject<() => void>
  readonly queueDemoVisualInstall: (runtime: UniverRuntime) => void
  readonly visualSyncContext: () => VisualSyncContext
  readonly setNeedsSave: Dispatch<SetStateAction<boolean>>
  readonly queueChartDataSync: (sheetId: string, bounds: CellBounds) => void
  readonly setPendingEdits: (count: number) => void
  readonly pageBreakLayersRef: RefObject<Map<string, { dispose(): void }[]>>
  readonly installPageBreakLayers: (sheetId: string) => void
  readonly refreshLazyVisuals: (state: LazyWorkbookState) => void
  readonly fullLoadRunning: RefObject<boolean>
  readonly closeSaveRef: RefObject<(background: boolean) => Promise<void>>
  readonly visualContext: () => VisualActionContext
  readonly selectionDragRef: RefObject<{
    start: Point
    initialRangeKey: string | null
    dragged: boolean
    selectionChanged: boolean
  } | null>
  readonly recomputeSheetContent: () => void
}

/// Boots Univer into the grid host and installs every runtime fix, listener and
/// interceptor the Sheets controller needs; the returned cleanup undoes all of it.
/// Body of the App mount effect, which passes the values it reads.
export function mountUniverRuntime(deps: UniverMountDeps): () => void {
  const {
    initialWorkbook,
    univerRef,
    setCalcManual,
    crossHighlightRef,
    setUniverHist,
    handleInspectWorkbook,
    lazyWorkbookRef,
    setMessage,
    setFormatPainterActive,
    chrome,
    statusBarStatsFilterRef,
    statusBarFuncsRef,
    readContext,
    setFindReplaceService,
    setAiSelectionAskAnchor,
    visualViewportKeyRef,
    visualDisposablesRef,
    visualInstallTimerRef,
    chartEditRef,
    chartVectorRef,
    shapeEditRef,
    sparklineDisposablesRef,
    sparklineTimerRef,
    setZoomPercent,
    editingCellRef,
    refreshSelectionFormatRef,
    queueDemoVisualInstall,
    visualSyncContext,
    setNeedsSave,
    queueChartDataSync,
    setPendingEdits,
    pageBreakLayersRef,
    installPageBreakLayers,
    refreshLazyVisuals,
    fullLoadRunning,
    closeSaveRef,
    visualContext,
    selectionDragRef,
    recomputeSheetContent,
  } = deps
  // Univer paints the grid on canvas, so it can't follow the CSS tokens —
  // mirror the canvas state into its official darkMode flag: an explicit
  // <html data-doc-theme> pin (#1811) wins, otherwise the <html data-theme>
  // state as before
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)')
  const isDarkTheme = () => {
    const docAttr = document.documentElement.getAttribute('data-doc-theme')
    if (docAttr === 'dark') return true
    if (docAttr === 'light') return false
    return (
      document.documentElement.getAttribute('data-theme') === 'dark' ||
      (!document.documentElement.hasAttribute('data-theme') && prefersDark.matches)
    )
  }
  const runtime = createUniver({
    // green selection/highlight instead of Univer's default blue
    theme: greenTheme,
    darkMode: isDarkTheme(),
    locale: LocaleType.EN_US,
    locales: {
      [LocaleType.EN_US]: mergeLocales(
        UniverPresetSheetsCoreEnUS,
        UniverPresetSheetsConditionalFormattingEnUS,
        UniverPresetSheetsFilterEnUS,
        UniverPresetSheetsDataValidationEnUS,
        UniverPresetSheetsNoteEnUS,
        UniverPresetSheetsFindReplaceEnUS,
        UniverPresetSheetsSortEnUS,
        UniverPresetSheetsTableEnUS,
        numberAsTextAlertLocale(UniverPresetSheetsCoreEnUS),
        // last wins per namespace: feed the alert-patched pack through so
        // both sheets-ui patches survive the shallow merge
        insertRowsBelowLocale(numberAsTextAlertLocale(UniverPresetSheetsCoreEnUS)),
      ),
    },
    presets: [
      UniverSheetsCorePreset({
        container: 'univer-container',
        // header: true + toolbar: false renders only the name box + formula
        // bar (the Univer ribbon needs both flags).
        header: true,
        toolbar: false,
        contextMenu: true,
        formulaBar: true,
        footer: {
          sheetBar: true,
          statisticBar: true,
          menus: true,
          // zoom lives in the custom full-width status bar (unified with docs/slides)
          zoomSlider: false,
        },
        statusBarStatistic: true,
        // OOXML resolves style defaults as cell over row over column; the
        // render skeleton defaults to column-wins unless this flag is set.
        sheets: { isRowStylePrecedeColumnStyle: true },
      }),
      UniverSheetsDrawingPreset(),
      UniverSheetsConditionalFormattingPreset(),
      UniverSheetsFilterPreset(),
      UniverSheetsDataValidationPreset(),
      UniverSheetsNotePreset(),
      UniverSheetsFindReplacePreset(),
      UniverSheetsSortPreset(),
      UniverSheetsTablePreset(),
      // No floating table-name chip: its 32px gap above row-0 tables shifts
      // the grid vs Excel and strands the filter overlay at pre-gap coords.
      { plugins: [[UniverSheetsTableUIPlugin, { hideAnchor: true }]] },
    ],
  })
  // must precede the first render: the filter render module registers at
  // lifecycle Rendered, and Excel draws no outline around a filtered range
  installFilterRangeOutlineSuppression(runtime)
  loadSnapshotIntoUniver(runtime, initialWorkbook, 'new-workbook', 'Untitled')
  univerRef.current = runtime
  // The hidden spare can have a canvas/editor before Univer finishes booting.
  // Expose its lifecycle readiness only to explicitly enabled e2e drivers.
  if ((window as unknown as Record<string, unknown>).__gladofficeDebugHooks === true) {
    ;(window as unknown as Record<string, unknown>).__gladofficeSpareViewReady = () =>
      runtime.univerAPI.getCurrentLifecycleStage() === runtime.univerAPI.Enum.LifecycleStages.Steady
  }
  // a throwing construction must not poison the injector's depth counter
  installInjectorResolutionGuard(runtime)
  // find-bar reveals share scrollToCell's broken freeze offset (r135)
  const findRevealDispose = installFindRevealFix(runtime)
  // the grid is sized to the data, so a blank sheet stops scrolling a few
  // columns past its last cell; this extends it ahead of the viewport
  const gridGrowthDispose = installGridGrowth(runtime)
  // the ribbon's Calculation Options echo follows the AI's mode changes too
  const calcModeDispose = onCalculationModeChange(runtime, setCalcManual)
  // a font the grid measured before it loaded: measure and draw again (fonts.md, Sheets)
  const fontRedrawDispose = installFontLoadRedraw(() => redrawGrid(runtime))
  // a GladOffice font a paste, AI edit or format painter brings in loads too
  const mutationFontsDispose = installMutationFontLoads(runtime)
  // Load-time wrap-row measures queue until Univer's auto-height
  // interceptor exists (lifecycle Rendered).
  const wrapMeasureDisposable = installWrapMeasureLifecycle(runtime)
  // live theme switching: main.tsx updates data-theme first (its listener
  // registered at bootstrap), so reading the attribute here is safe; the
  // matchMedia listener covers OS appearance flips while in system mode
  const themeService = runtime.univer.__getInjector().get(ThemeService)
  const applyUniverDark = () => {
    themeService.setDarkMode(isDarkTheme())
    crossHighlightRef.current?.refresh()
  }
  const offThemeChanged = window.desktopApi?.onThemeChanged?.(applyUniverDark)
  prefersDark.addEventListener('change', applyUniverDark)
  // Undo/redo stack occupancy: the QAT buttons grey out when there is nothing to apply
  const undoRedoService = runtime.univer.__getInjector().get(IUndoRedoService)
  const undoRedoSub = undoRedoService.undoRedoStatus$.subscribe(
    ({ undos, redos }: { undos: number; redos: number }) =>
      setUniverHist({ canUndo: undos > 0, canRedo: redos > 0 }),
  )
  // Programmatic installs (viewport streaming, file loads, merges, row
  // heights, notes, CF/filter rules) run through the same undoable commands
  // as user edits; they all raise journalSuppression, so drop their undo
  // entries there too — a freshly opened workbook starts with an empty
  // stack and undo can never strip loaded file content or layout.
  // The patch must live on the class prototype: the injector hands out a
  // lazy redi proxy, so assigning onto the resolved instance only shadows
  // the proxy — Univer-internal callers keep hitting the real method.
  installJournalSuppressionUndoFilter()
  // Opening a file must not re-measure row heights (Excel renders stored
  // heights verbatim), and clipped multi-line cells must show their FIRST
  // line like Excel does.
  installLoadAutoHeightGate()
  installBorderOverflowExclusionFix()
  installCfEmptySheetFastPath()
  installCellClipAnchorFix()
  // Borders stored on a merged range's main cell must render their edge
  // segments like Excel; stock Univer drops them entirely.
  installMergeBorderFix()
  // Thick borders must read visibly heavier than medium ones like Excel;
  // stock Univer's 3px thick shares the footprint of its smeared 2px medium.
  installThickBorderFix()
  // Mixed-direction cell text (e.g. Arabic year suffixes) must follow
  // Excel's context reading order instead of always rendering ltr.
  installRtlTextDirectionFix()
  // sheetView rightToLeft="1": mirror the grid geometry (column A on the
  // right, headers on the right) while keeping logical indices.
  installRtlGridMirror()
  installRichTextBidiFix()
  // Excel's "Center Across Selection": center anchor text over its run of
  // blank same-format neighbors instead of folding it inside one cell.
  installCenterContinuousRender()
  // Paragraph-sized plain text cells: draw only the slice that can reach the
  // clip box instead of shaping the whole string every frame.
  installLongTextRender()
  // Excel's distributed alignment: spread units over the width, lines over the height.
  installDistributedRender()
  installAutofitWrapBudget()
  // Wrapped auto rows must stack Excel's per-font row height, not the
  // canvas line box (Calibri 10: 12.75 pt per line, not ~10 pt).
  installAutofitLinePitch()
  installHeaderUnhideDebounce()
  installNumberAsTextAlertSeverity()
  installForceStringMarkGate(runtime.univer.__getInjector().get(SheetInterceptorService))
  // Hold the formula engine's per-chunk recalculation while file data streams
  // in; one merged cycle follows once the chunks stop.
  installFormulaStreamHold(runtime)
  // Pull any shell-queued workbook ourselves: the shell's 'open' nudge loop
  // gives up after 30s, and on slow dev cold starts Univer mounts later than
  // that — the tab would strand as a blank in-memory workbook (no save, no
  // shapes) with the queued file silently never opened.
  void window.desktopApi?.hasQueuedWorkbook?.().then((queued) => {
    if (queued) void handleInspectWorkbook()
  })
  // Univer 0.25.1 also badges text parseable as date/time, phone numbers, and
  // other long numeric identifiers with "Number stored as text". Those values
  // should remain text, so clear the view type before the built-in marker
  // interceptor (priority 10). Short numeric text ("007", "20%") keeps its
  // warning.
  const dateTextDisposable = runtime.univer
    .__getInjector()
    .get(SheetInterceptorService)
    .intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
      priority: 11,
      effect: InterceptorEffectEnum.Style,
      handler: (cell, _position, next) => {
        if (cell?.t === CellValueType.STRING && typeof cell.v === 'string') {
          if (dateTextKind(cell.v) === 'date-like') return next({ ...cell, t: undefined })
        }
        return next(cell)
      },
    })
  // Copying in a filtered sheet must skip hidden rows;
  // see filtered-copy.ts for why the built-in hook is not enough.
  const filteredCopyDisposable = installFilteredCopyHook(runtime)
  // Excel-compatible TSV plain text (TRUE/FALSE, quoted newlines).
  const tsvClipboardDisposable = installTsvClipboardFix(runtime)
  // Pasted HTML: remote pictures become links, style imports go (paste-privacy.ts).
  const pastePrivacyDisposable = installPastePrivacy(runtime)
  // IMAGE() with a picture from another site shows a placeholder (remote-image.ts).
  const remoteImageDisposable = installRemoteImageGuard(runtime)
  // Formula view: swap formula cells to their formula text per sheet.
  const formulaViewDisposable = installFormulaViewInterceptor(runtime, lazyWorkbookRef)
  // Formula bar shows harvested formula text on streamed workbooks whose
  // closure gave up; display-only, the engine never sees it.
  const formulaTextDisposable = installFormulaTextInterceptor(runtime, lazyWorkbookRef)
  // The fx bar grows to fit a wrapped formula instead of clipping it.
  const formulaBarAutosizeDisposable = installFormulaBarAutosize(runtime)
  const formulaDescriptionsDisposable = installFormulaDescriptions(runtime, setMessage)
  // A file formula the engine re-computes into an error shows the file's
  // cached result instead; display-only.
  const cachedValueDisposable = installCachedValueFallbackInterceptor(runtime, lazyWorkbookRef)
  // A wrapped formula result with CR/LF renders its line breaks.
  const formulaNewlineDisposable = installFormulaNewlineDisplay(runtime)
  // A file formula calling a function the engine lacks keeps its cached
  // value at install time — even when IFERROR/ISERROR would otherwise
  // swallow the #NAME? into the fallback literal.
  const functionProbeDisposable = installSupportedFunctionProbe(runtime)
  // Excel-parity number-format display: empty sections, text section,
  // _/* padding, General digit fitting, 1904 date-system serial shift.
  const numberFormatFixDisposable = installNumberFormatFix(
    runtime,
    () => lazyWorkbookRef.current?.file.date1904 === true,
  )
  const errorAlignDisposable = installErrorValueAlignment(runtime)
  // CELL("filename") resolves the session's file.
  const cellFilenameDisposable = installCellFilenameFunction(
    runtime,
    () => lazyWorkbookRef.current?.file.path ?? null,
  )
  // RATE converges near -100% via bisection instead of erroring.
  const rateFallbackDisposable = installRateFallback(runtime)
  const dateFunctionsDisposable = installDateFunctions(
    runtime,
    () => lazyWorkbookRef.current?.file.date1904 === true,
  )
  // MINIFS/MAXIFS over zero matching cells return 0, not blank.
  const ifsEmptySetDisposable = installIfsEmptySetFix(runtime)
  // Repeated *IF(S) '=' compares on text columns survive the inverted-
  // index cache when the criteria was number-coerced ("2026-06").
  const criteriaCompareCacheDisposable = installCriteriaCompareCacheFix()
  // Escaped quotes ("") no longer shift lexer indices and silently
  // rewrite committed formulas.
  const formulaLexerFixDisposable = installFormulaLexerFix(runtime)
  // Renaming a sheet to a case variant of itself is not a duplicate.
  const sheetRenameFixDisposable = installSheetRenameFix()
  // Arrow keys stop at the sheet edge instead of wrapping to the far side.
  const selectionWrapGuardDisposable = installSelectionWrapGuard(runtime)
  // Arrows on a multi-cell selection collapse to the active cell first,
  // then move one step (Excel), instead of stepping past the range edge.
  const arrowCollapseDisposable = installArrowCollapse(runtime)
  const ctrlDragFillDisposable = installCtrlDragFill(runtime)
  // A context-menu submenu re-hovered within Univer's close delay stays
  // invisible; re-trigger its positioning (gladoffice#337).
  const contextSubmenuReopenDisposable = installContextSubmenuReopenFix()
  // Univer's menus stay in the window once their items arrive (docs/spec/shell.md)
  const univerMenuFitDisposable = installUniverMenuFit()
  // Enter in a context-menu count box (insert N rows/columns, column
  // width) runs the row's action instead of only committing the number.
  installMenuInputEnter(runtime)
  // Pasting into an anchor-shaped target (rows a multiple, columns
  // narrower than the copy — or vice versa) repeats like Excel.
  installClipboardAnchorTile(runtime)
  // Row-header double-click autofits every selected row, like Excel.
  const multiRowAutofitDisposable = installMultiRowAutofit(runtime)
  const formatPainterDisposable = installFormatPainter(runtime, (active, turnedOff) => {
    setFormatPainterActive(active)
    if (turnedOff) setMessage('')
  })
  // Ctrl/Cmd+Arrow data-edge jumps must stop at formula cells even when
  // their values are empty strings or not yet materialized (cache mode).
  registerExcelJumpNav(runtime)
  // Excel-standard keys Univer doesn't ship: worksheet-tab switching,
  // Ctrl+Home/End, Home, whole row/column selection. The used-end hint
  // covers streamed workbooks whose cell matrix is a loaded window.
  registerExcelShortcuts(
    runtime,
    (subUnitId) => {
      const state = lazyWorkbookRef.current
      if (!state) return null
      const sheet = state.file.sheets.find((candidate) => candidate.id === subUnitId)
      if (!sheet || sheet.rowCount <= 0 || sheet.columnCount <= 0) return null
      // positional mapping: an insert/delete moves the used end only when it
      // sits at or before it — a distant insert in the empty grid does not
      const ops = state.editJournal.structuralOps.get(subUnitId) ?? []
      const row = lastSurvivingScreenLine(ops, 'row', sheet.rowCount - 1)
      const column = lastSurvivingScreenLine(ops, 'column', sheet.columnCount - 1)
      return row !== null && column !== null ? { row, column } : null
    },
    (mode) => chrome.openDialog({ kind: 'cells', mode }),
  )
  // Wide expression CF rules register folded/windowed formula ranges so
  // the engine stops rebuilding millions of per-cell dependency trees on
  // every stream-in recalculation (gladoffice#158).
  const cfFormulaFoldDisposable = installCfFormulaFold(runtime)
  // duplicateValues / uniqueValues compare display text like Excel (1981233
  // and "1981233" are duplicates).
  const cfDisplayKeyDisposable = installCfDisplayKeyCompare(runtime)
  // Empty-value formula results (IFERROR/IF/CHOOSE over blank refs)
  // display as 0 like Excel.
  const nullResultDisposable = installFormulaNullResultFix(runtime)
  // Copy/cut load their selection into the lazy window first so streamed
  // workbooks don't serialize blanks for never-viewed rows.
  const copyMaterializeDisposable = installCopyMaterialize(runtime, lazyWorkbookRef, setMessage)
  statusBarStatsFilterRef.current = installStatusBarStatsFilter(
    runtime,
    () => statusBarFuncsRef.current,
  )
  // Footer statistics on streamed workbooks aggregate the real file, not
  // the loaded window (a whole-column count read 191 on a 185k-row file).
  const statusBarFileStatsDisposable = installStatusBarFileStats({
    runtime,
    lazyWorkbookRef,
    aggregate: async (sheetId, bounds) => {
      const { aggregateWorkbookRange } = await import('../ai/aggregate-range')
      return aggregateWorkbookRange(readContext(), sheetId, bounds, { skipFileHiddenRows: true })
    },
  })
  // Validation dropdowns and input messages follow the active cell, matching Excel.
  const dataValidationChromeDisposable = installActiveCellDataValidationChrome(runtime)
  // Excel shows no invalid-data marker until Circle Invalid Data is run.
  const dataValidationMarkerDisposable = installInvalidDataMarkerSuppression(runtime)
  // Univer's own UI (rule-management panels, dialogs) follows the app
  // language instead of hard-coded English, also when it changes live.
  void applyUniverLocale(runtime, getLang())
  const stopUniverLanguage = window.desktopApi.onLanguageChanged(
    (next) => void applyUniverLocale(runtime, next),
  )
  // Rule-management panels show what each rule actually does: list options /
  // source range, CF formula text, ⚠ on #REF! dead rules.
  const ruleDetailDisposable = installRuleDetail(runtime)
  // Ctrl+F covers every row of a streamed workbook, not just the loaded
  // window: the bridge pages the underlying file for out-of-window hits.
  const lazyFindDisposable = installLazyFindBridge({ runtime, lazyWorkbookRef, setMessage })
  // Replace mode searches as you type, like find mode, so Replace / Replace
  // All enable without a separate Find click.
  const replaceAutoSearchDisposable = installReplaceAutoSearch(
    runtime.univer.__getInjector().get(IFindReplaceService),
  )
  // Ctrl+F / Ctrl+H open the app's Excel-style Find & Replace panel; the
  // stock Univer dialog still mounts (it carries the session lifecycle) but
  // a styles.css rule keeps it invisible. The panel's code loads when the
  // service first reveals it, and the panel stays mounted from then on.
  const findService = runtime.univer.__getInjector().get(IFindReplaceService)
  const findRevealed = findService.state$.subscribe(() => {
    if (findService.revealed) setFindReplaceService(findService)
  })
  // A canvas extension highlights the active row and column without
  // allocating per-selection float DOM or covering interactive visuals.
  crossHighlightRef.current = installCrossHighlight(runtime, {
    theme: () => (isDarkTheme() ? 'dark' : 'light'),
  })
  const scrollDisposable = runtime.univerAPI.addEvent(runtime.univerAPI.Event.Scroll, (params) => {
    setAiSelectionAskAnchor(null)
    const { worksheet } = params
    // The event carries the true post-scroll position; getVisibleRange
    // inside loadVisibleRange lags a frame.
    const eventStart = params as { sheetViewStartRow?: number; sheetViewStartColumn?: number }
    void loadVisibleRange(
      runtime,
      lazyWorkbookRef,
      worksheet,
      setMessage,
      typeof eventStart.sheetViewStartRow === 'number' &&
        typeof eventStart.sheetViewStartColumn === 'number'
        ? { row: eventStart.sheetViewStartRow, column: eventStart.sheetViewStartColumn }
        : undefined,
    )
    let visible: ReturnType<typeof worksheet.getVisibleRange>
    try {
      visible = worksheet.getVisibleRange()
    } catch {
      // The lazy loader falls back to the top-left viewport while Univer
      // replaces its scroll controller; visual installation can wait.
      return
    }
    const viewportKey = visible
      ? `${worksheet.getSheetId()}:${visible.startRow}:${visible.endRow}:${visible.startColumn}:${visible.endColumn}`
      : worksheet.getSheetId()
    if (visualViewportKeyRef.current === viewportKey) return
    visualViewportKeyRef.current = viewportKey
    queueVisualInstall(
      runtime,
      lazyWorkbookRef,
      visualDisposablesRef,
      visualInstallTimerRef,
      chartEditRef,
      chartVectorRef,
      shapeEditRef,
    )
    queueSparklineInstall(runtime, lazyWorkbookRef, sparklineDisposablesRef, sparklineTimerRef)
  })
  const zoomDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.SheetZoomChanged,
    ({ worksheet }) => {
      setAiSelectionAskAnchor(null)
      setZoomPercent(Math.round(worksheet.getZoom() * 100))
    },
  )
  // Opening the editor is not an edit. Its text mutations below protect
  // drafts before they reach the worksheet journal on commit.
  const editStartDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.SheetEditStarted,
    () => {
      editingCellRef.current = true
      setAiSelectionAskAnchor(null)
    },
  )
  const editEndDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.SheetEditEnded,
    () => {
      editingCellRef.current = false
      if ('gladofficeWeb' in window)
        window.dispatchEvent(new CustomEvent('gladoffice-edit-finished'))
    },
  )
  const sheetDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.ActiveSheetChanged,
    ({ activeSheet }) => {
      setAiSelectionAskAnchor(null)
      void loadVisibleRange(runtime, lazyWorkbookRef, activeSheet, setMessage)
      // formula view is per-sheet (sheetView/@showFormulas)
      applyShowFormulasView(runtime, lazyWorkbookRef.current, activeSheet.getSheetId())
      // zoom is per-sheet state; echo the new sheet's level
      setZoomPercent(Math.round(activeSheet.getZoom() * 100))
      refreshSelectionFormatRef.current()
      visualViewportKeyRef.current = ''
      if (!lazyWorkbookRef.current) {
        queueDemoVisualInstall(runtime)
      }
      queueVisualInstall(
        runtime,
        lazyWorkbookRef,
        visualDisposablesRef,
        visualInstallTimerRef,
        chartEditRef,
        chartVectorRef,
        shapeEditRef,
      )
      queueSparklineInstall(runtime, lazyWorkbookRef, sparklineDisposablesRef, sparklineTimerRef)
    },
  )
  const editDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.BeforeSheetEditStart,
    (event) => {
      const state = lazyWorkbookRef.current
      if (!state) return
      const sheetId = event.worksheet.getSheetId()
      const sheet = state.file.sheets.find((candidate) => candidate.id === sheetId)
      if (!sheet) return
      // Chart sheets and pivot output: protected in every load mode.
      const refusal = cellEditRefusal(sheet, event.row, event.column)
      if (refusal) {
        event.cancel = true
        setMessage(t(refusal))
        return
      }
      // Fully-loaded workbooks have nothing left to stream in.
      if (state.flags.preloadComplete) return
      // Editing a cell whose original content hasn't streamed in yet would
      // silently overwrite data the user never saw. Beyond the file's used
      // range every cell is genuinely empty, so those edits are safe — and
      // so are rows/columns inserted this session (journal-owned, nothing
      // streams into them). Bounds are screen-space: structural ops shift
      // the data extent.
      const ops = state.editJournal.structuralOps.get(sheetId) ?? []
      const beyondData =
        event.row >= sheet.rowCount + netAxisDelta(ops, 'row') ||
        event.column >= sheet.columnCount + netAxisDelta(ops, 'column')
      const journalOwned =
        ops.length > 0 &&
        (screenToFile(ops, 'row', event.row) === null ||
          screenToFile(ops, 'column', event.column) === null)
      const loaded = state.loadedRanges.get(sheetId)
      const inLoaded =
        loaded !== undefined &&
        event.row >= loaded.startRow &&
        event.row <= loaded.endRow &&
        event.column >= loaded.startColumn &&
        event.column <= loaded.endColumn
      const inFrozen =
        loaded !== undefined &&
        (event.row < (sheet.freeze?.frozenRows ?? 0) ||
          event.column < (sheet.freeze?.frozenColumns ?? 0))
      if (!beyondData && !journalOwned && !inLoaded && !inFrozen) {
        event.cancel = true
        setMessage(t('appAreaStreaming'))
      }
    },
  )
  const calcEndDisposable = runtime.univerAPI.getFormula().calculationEnd((executed) => {
    if (executed === FormulaExecutedStateType.SUCCESS) {
      flushPendingChartDataSync(visualSyncContext())
    }
  })
  const journalDisposable = installJournalListener({
    runtime,
    editingCellRef,
    setNeedsSave,
    lazyWorkbookRef,
    queueChartDataSync,
    setMessage,
    setPendingEdits,
    pageBreakLayersRef,
    installPageBreakLayers,
    refreshLazyVisuals,
    sparklineDisposablesRef,
    sparklineTimerRef,
  })
  const structuralDisposable = installStructuralListener({
    runtime,
    lazyWorkbookRef,
    setMessage,
    fullLoadRunning,
    chrome,
  })
  // The shell asks for the bytes: run the journal save and report the outcome.
  const unsubscribeCloseSave =
    window.desktopApi?.onCloseSaveRequest?.(
      (request) => void closeSaveRef.current(request?.background === true),
    ) ?? (() => undefined)
  const gridHost = document.getElementById('univer-container')
  const disposePictureTransfer = gridHost
    ? installPictureTransfer(gridHost, {
        isCellEditing: () => editingCellRef.current,
        cellAtPoint: (x, y) => cellAtClientPoint(runtime, x, y),
        insert: (file, anchor) => handleInsertPictureFile(visualContext(), file, anchor),
      })
    : () => undefined
  const disposeWheelZoom = gridHost
    ? installWheelZoomSteps(gridHost, {
        isCellEditing: () => editingCellRef.current,
        getZoom: () => runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getZoom(),
        setZoom: (zoom) => {
          runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.zoom(zoom)
        },
      })
    : () => undefined
  let selectionAskRaf: number | null = null
  let selectionAskSettleRaf: number | null = null
  let selectionAskSettling = false
  const activeRangeKey = (): string | null => {
    try {
      const range = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()?.getRange()
      return range
        ? `${range.startRow}:${range.startColumn}:${range.endRow}:${range.endColumn}`
        : null
    } catch {
      return null
    }
  }
  const onSelectionPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || gridHost?.classList.contains('sheet-shape-drawing')) return
    setAiSelectionAskAnchor(null)
    selectionDragRef.current = {
      start: { x: event.clientX, y: event.clientY },
      initialRangeKey: activeRangeKey(),
      dragged: false,
      selectionChanged: false,
    }
  }
  const onSelectionPointerMove = (event: PointerEvent): void => {
    const gesture = selectionDragRef.current
    if (!gesture || gesture.dragged) return
    gesture.dragged = isSelectionDrag(gesture.start, { x: event.clientX, y: event.clientY })
  }
  const finishSelectionPointer = (event: PointerEvent): void => {
    const gesture = selectionDragRef.current
    selectionDragRef.current = null
    if (!gesture?.dragged || event.type === 'pointercancel') return
    const pointer = { x: event.clientX, y: event.clientY }
    selectionAskSettling = true
    if (selectionAskRaf !== null) cancelAnimationFrame(selectionAskRaf)
    selectionAskRaf = requestAnimationFrame(() => {
      selectionAskRaf = null
      if (editingCellRef.current || !gridHost) {
        selectionAskSettling = false
        return
      }
      try {
        const bounds = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()?.getRange()
        if (
          !bounds ||
          (bounds.endRow === bounds.startRow && bounds.endColumn === bounds.startColumn)
        ) {
          setAiSelectionAskAnchor(null)
          return
        }
        const finalRangeKey = activeRangeKey()
        if (!gesture.selectionChanged && finalRangeKey === gesture.initialRangeKey) return
        const viewport = gridHost.getBoundingClientRect()
        setAiSelectionAskAnchor({
          pointer,
          bounds: {
            left: viewport.left,
            top: viewport.top,
            right: viewport.right,
            bottom: viewport.bottom,
          },
        })
      } catch {
        setAiSelectionAskAnchor(null)
      } finally {
        if (selectionAskSettleRaf !== null) cancelAnimationFrame(selectionAskSettleRaf)
        selectionAskSettleRaf = requestAnimationFrame(() => {
          selectionAskSettleRaf = null
          selectionAskSettling = false
        })
      }
    })
  }
  const cancelSelectionPointer = (): void => {
    if (!selectionDragRef.current) return
    selectionDragRef.current = null
    setAiSelectionAskAnchor(null)
  }
  gridHost?.addEventListener('pointerdown', onSelectionPointerDown, true)
  window.addEventListener('pointermove', onSelectionPointerMove, true)
  window.addEventListener('pointerup', finishSelectionPointer, true)
  window.addEventListener('pointercancel', finishSelectionPointer, true)
  window.addEventListener('blur', cancelSelectionPointer)
  const selectionDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.SelectionChanged,
    () => {
      if (selectionDragRef.current) selectionDragRef.current.selectionChanged = true
      else if (!selectionAskSettling) setAiSelectionAskAnchor(null)
      refreshSelectionFormatRef.current()
      // A grid click ends any floating-visual selection.
      clearVisualSelection()
    },
  )
  // Style edits (ribbon, dialog, undo/redo, AI apply) all land as these
  // mutations; re-reading the selection keeps the ribbon echo current.
  const formatEchoDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.CommandExecuted,
    ({ id }) => {
      if (
        id === SET_RANGE_VALUES_MUTATION ||
        id === SET_NUMFMT_MUTATION ||
        id === REMOVE_NUMFMT_MUTATION
      ) {
        refreshSelectionFormatRef.current()
      }
    },
  )
  const clickDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.CellClicked,
    ({ worksheet, row, column }) => {
      const state = lazyWorkbookRef.current
      if (!state) return
      // A journaled link edit (set, changed, or removed) wins over the
      // file's streamed target.
      const journaled = hyperlinkEditAt(state.editJournal, worksheet.getSheetId(), row, column)
      const target =
        journaled !== undefined
          ? journaled
          : state.hyperlinkTargets.get(worksheet.getSheetId())?.get(`${row}:${column}`)
      if (target?.startsWith('http')) {
        void window.desktopApi.openExternal(target)
      } else if (target?.startsWith('#')) {
        navigateToAnchor(runtime, target.slice(1), setMessage)
      }
    },
  )
  // Track "any cell has content" for the ribbon's AI action buttons.
  // Mutations fire in bursts (paste, AI plans), so recompute on a short
  // trailing debounce; the scan itself early-exits on the first value.
  let contentTimer: ReturnType<typeof setTimeout> | null = null
  const contentDisposable = runtime.univerAPI.addEvent(
    runtime.univerAPI.Event.CommandExecuted,
    (event) => {
      if (!event.id.includes('mutation')) return
      if (contentTimer) clearTimeout(contentTimer)
      contentTimer = setTimeout(recomputeSheetContent, 200)
    },
  )
  return () => {
    unsubscribeCloseSave()
    offThemeChanged?.()
    undoRedoSub.unsubscribe()
    findRevealDispose()
    gridGrowthDispose()
    calcModeDispose()
    fontRedrawDispose()
    mutationFontsDispose()
    wrapMeasureDisposable.dispose()
    prefersDark.removeEventListener('change', applyUniverDark)
    dateTextDisposable.dispose()
    filteredCopyDisposable.dispose()
    tsvClipboardDisposable.dispose()
    pastePrivacyDisposable.dispose()
    remoteImageDisposable.dispose()
    formulaViewDisposable.dispose()
    formulaTextDisposable.dispose()
    formulaBarAutosizeDisposable.dispose()
    formulaDescriptionsDisposable.dispose()
    cachedValueDisposable.dispose()
    formulaNewlineDisposable.dispose()
    functionProbeDisposable.dispose()
    numberFormatFixDisposable.dispose()
    errorAlignDisposable.dispose()
    cellFilenameDisposable.dispose()
    rateFallbackDisposable.dispose()
    dateFunctionsDisposable.dispose()
    ifsEmptySetDisposable.dispose()
    criteriaCompareCacheDisposable.dispose()
    formulaLexerFixDisposable.dispose()
    sheetRenameFixDisposable.dispose()
    selectionWrapGuardDisposable.dispose()
    arrowCollapseDisposable.dispose()
    ctrlDragFillDisposable.dispose()
    contextSubmenuReopenDisposable.dispose()
    univerMenuFitDisposable.dispose()
    multiRowAutofitDisposable.dispose()
    formatPainterDisposable.dispose()
    cfFormulaFoldDisposable.dispose()
    cfDisplayKeyDisposable.dispose()
    nullResultDisposable.dispose()
    copyMaterializeDisposable.dispose()
    statusBarFileStatsDisposable.dispose()
    statusBarStatsFilterRef.current?.dispose()
    statusBarStatsFilterRef.current = null
    dataValidationChromeDisposable.dispose()
    dataValidationMarkerDisposable.dispose()
    ruleDetailDisposable()
    stopUniverLanguage()
    lazyFindDisposable.dispose()
    replaceAutoSearchDisposable.dispose()
    findRevealed.unsubscribe()
    setFindReplaceService(null)
    crossHighlightRef.current?.dispose()
    crossHighlightRef.current = null
    scrollDisposable.dispose()
    zoomDisposable.dispose()
    editStartDisposable.dispose()
    editEndDisposable.dispose()
    sheetDisposable.dispose()
    editDisposable.dispose()
    calcEndDisposable.dispose()
    journalDisposable.dispose()
    structuralDisposable.dispose()
    selectionDisposable.dispose()
    formatEchoDisposable.dispose()
    clickDisposable.dispose()
    if (contentTimer) clearTimeout(contentTimer)
    contentDisposable.dispose()
    disposePictureTransfer()
    disposeWheelZoom()
    gridHost?.removeEventListener('pointerdown', onSelectionPointerDown, true)
    window.removeEventListener('pointermove', onSelectionPointerMove, true)
    window.removeEventListener('pointerup', finishSelectionPointer, true)
    window.removeEventListener('pointercancel', finishSelectionPointer, true)
    window.removeEventListener('blur', cancelSelectionPointer)
    if (selectionAskRaf !== null) cancelAnimationFrame(selectionAskRaf)
    if (selectionAskSettleRaf !== null) cancelAnimationFrame(selectionAskSettleRaf)
    if (visualInstallTimerRef.current) clearTimeout(visualInstallTimerRef.current)
    disposeVisuals(visualDisposablesRef.current)
    visualViewportKeyRef.current = ''
    const lazyState = lazyWorkbookRef.current
    const disposeSource = () => {
      if (lazyWorkbookRef.current === lazyState) lazyWorkbookRef.current = null
      clearLazyState(lazyState)
      if (lazyState) void window.desktopApi.closeWorkbook(lazyState.file.sessionId)
      runtime.univer.dispose()
      if (univerRef.current === runtime) univerRef.current = null
    }
    disposeSource()
  }
}
