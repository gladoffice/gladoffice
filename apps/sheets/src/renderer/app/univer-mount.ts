// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  loadSnapshotIntoUniver,
  installInjectorResolutionGuard,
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
import { installRestBehind } from '../rest-behind'
import { installSortOrder } from '../sort-order'
import { drawOnChange } from '../draw-on-change'
import { installMutationFontLoads } from '../mutation-fonts'
import { installJournalSuppressionUndoFilter, installLoadAutoHeightGate } from '../univer-state'
import { LocaleType, ThemeService, InterceptorEffectEnum, CellValueType } from '@univerjs/core'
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
import { provideFind } from '../find-loader'
import { installCrossHighlight } from '../cross-highlight'
import { installLineMoves, refuseTablePaste } from '../line-moves'
import { isSelectionDrag } from '../ai/selection-ask'
import {
  GRID_CONFIG,
  SET_RANGE_VALUES_MUTATION,
  SET_NUMFMT_MUTATION,
  REMOVE_NUMFMT_MUTATION,
} from '../app-constants'
import { cellAtClientPoint, handleInsertPictureFile } from '../visual-actions'
import { installTsvClipboardFix } from '../clipboard-tsv'
import { installPastePrivacy } from '../paste-privacy'
import { installRemoteImageGuard } from '../remote-image'
import { installFilteredCopyHook } from '../filtered-copy'
import { installFormulaSafeFormatPaste } from '../style-replay-undo'
import { keepFileCriteria } from '../filter-panel'
import { installFilterRangeOutlineSuppression } from '../filter-range-outline'
import { installFormulaBarAutosize } from '../formula-bar-autosize'
import { installFormulaDescriptions } from '../formula-descriptions'
import {
  installFormulaViewInterceptor,
  installFormulaTextInterceptor,
  applyShowFormulasView,
  indexedFormulaText,
} from '../formula-view'
import { installCachedValueFallbackInterceptor } from '../formula-cached-fallback'
import { installSupportedFunctionProbe } from '../function-registry-probe'
import { installCellFilenameFunction } from '../cell-function'
import { installFormatRules } from '../format-rules'
import { installFormulaLexerFix } from '../formula-lexer-fix'
import { installErrorValueAlignment } from '../error-value-align'
import { installCellWriteRule } from '../cell-write-rule'
import { installMultilineText } from '../multiline-text'
import { installFunctionCompletion } from '../function-completion'
import { installUntouchedEdit } from '../untouched-edit'
import { installCfDisplayKeyCompare } from '../cf-duplicate-key'
import { installCfFormulaFold } from '../cf-formula-fold'
import { installSheetRenameFix } from '../sheet-rename-fix'
import { installArrowCollapse } from '../arrow-collapse-fix'
import { installCtrlDragFill } from '../ctrl-drag-fill'
import { installHeldFormulas } from '../held-formulas'
import { installContextSubmenuReopenFix } from '../context-submenu-reopen-fix'
import { installUniverMenuKeys } from '../univer-menu-keys'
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
import { disposeUniver } from '../univer-dispose'
import { installRichTextBidiFix } from '../rich-text-bidi-fix'
import { installRtlTextDirectionFix } from '../rtl-text-fix'
import { installRtlGridMirror } from '../rtl-grid-mirror'
import { installMultiRowAutofit } from '../autofit-multi-row'
import { registerExcelJumpNav } from '../excel-jump-nav'
import { registerExcelShortcuts, watchUndo } from '../excel-shortcuts'
import { installFormatPainter } from '../format-painter'
import { installLightCanvas } from '../light-canvas'
import { installCopyMaterialize } from '../copy-materialize'
import { installStatusBarFileStats } from '../statusbar-file-stats'
import { installStatusBarStatsFilter } from '../status-bar-stats'
import { sheetsUniverLocale, applyUniverLocale } from '../univer-locales'
import { installRuleDetail } from '../univer-rule-detail'
import { installActiveCellDataValidationChrome } from '../data-validation-dropdown'
import {
  installInvalidDataMarkerSuppression,
  installStopAlertTitle,
} from '../data-validation-marker'
import { installFormulaNullResultFix } from '../formula-null-result'
import { installNumberFormatFix } from '../numfmt-fix'
import { installRegionTyping } from '../region-typing'
import { installTypedWidth } from '../typed-width'
import { installValidationDates } from '../validation-dates'
import { provideRegionPaste } from '../region-paste-loader'
import { installIfsEmptySetFix } from '../ifs-empty-set'
import { installCriteriaCompareCacheFix } from '../criteria-compare-cache'
import { installRateFallback } from '../rate-function'
import { installDateFunctions } from '../formula-functions'
import { installSheetRangeReferences } from '../formula-3d-reference'
import { installFormulaExcelFixes } from '../formula-excel-fixes'
import { installExtraFunctions } from '../formula-extra-functions'
import { cellEditRefusal } from '../sheet-edit-guard'
import { followCalculation } from '../visual-edit-sync'
import { hyperlinkEditAt } from '../edit-journal'
import { getLang, t } from '../i18n/locale'
import { lastSurvivingScreenLine, netAxisDelta, screenToFile } from '../view-transform'
import { installPictureTransfer } from '../picture-paste'
import { installWheelZoomSteps } from '../wheel-zoom'
import { runtimeLifecycle, steadyAfterFirstDraw } from '../steady'
import { isManualCalculation, onCalculationModeChange, watchEdits } from '../calc-options'
import { watchEntries } from '../cell-entry'
import { clearVisualSelection } from '../visual-state'
import { installJournalListener, installStructuralListener } from './sheet-listeners'
import { installTakenFormats } from '../taken-format'
import { dateTextKind } from './date-text-kind'
import type { UniverMountDeps } from './univer-mount-deps'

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
  drawOnChange()
  const runtime = createUniver({
    // green selection/highlight instead of Univer's default blue
    theme: greenTheme,
    darkMode: isDarkTheme(),
    locale: LocaleType.EN_US,
    locales: {
      [LocaleType.EN_US]: sheetsUniverLocale(
        [
          UniverPresetSheetsCoreEnUS,
          UniverPresetSheetsConditionalFormattingEnUS,
          UniverPresetSheetsFilterEnUS,
          UniverPresetSheetsDataValidationEnUS,
          UniverPresetSheetsNoteEnUS,
          UniverPresetSheetsFindReplaceEnUS,
          UniverPresetSheetsSortEnUS,
          UniverPresetSheetsTableEnUS,
        ],
        'en',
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
        sheets: GRID_CONFIG,
      }),
      UniverSheetsDrawingPreset(),
      UniverSheetsConditionalFormattingPreset(),
      UniverSheetsFilterPreset(),
      UniverSheetsDataValidationPreset(),
      UniverSheetsNotePreset(),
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
  keepFileCriteria(runtime.univer.__getInjector())
  // the grid stays light in a dark interface (shell.md, UI consistency)
  installLightCanvas(runtime)
  loadSnapshotIntoUniver(runtime, initialWorkbook, 'new-workbook', 'Untitled')
  univerRef.current = runtime
  installSortOrder(runtime)
  // the Format Painter, the fill handle, find and replace and the drawing menus work from
  // the first click: Univer's Steady stage follows the first draw (steady.ts)
  steadyAfterFirstDraw(runtimeLifecycle(runtime))
  // The hidden spare can have a canvas/editor before Univer finishes booting.
  // Expose its lifecycle readiness only to explicitly enabled e2e drivers.
  if ((window as unknown as Record<string, unknown>).__gladofficeDebugHooks === true) {
    ;(window as unknown as Record<string, unknown>).__gladofficeSpareViewReady = () =>
      runtime.univerAPI.getCurrentLifecycleStage() === runtime.univerAPI.Enum.LifecycleStages.Steady
  }
  // a throwing construction must not poison the injector's depth counter
  installInjectorResolutionGuard(runtime)
  // the grid is sized to the data, so a blank sheet stops scrolling a few
  // columns past its last cell; this extends it ahead of the viewport
  const gridGrowthDispose = installGridGrowth(runtime)
  watchEdits(runtime)
  watchEntries(runtime)
  // the ribbon's Calculation Options echo follows the AI's mode changes too
  const calcModeDispose = onCalculationModeChange(runtime, setCalcManual)
  // a font the grid measured before it loaded: measure and draw again (fonts.md, Sheets)
  const fontRedrawDispose = installFontLoadRedraw(() => redrawGrid(runtime))
  // behind another tab the grid stops drawing (docs/spec/shell.md, Background tabs rest)
  const restDispose = installRestBehind(runtime)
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
  const undoRedoSub = watchUndo(runtime.univer.__getInjector(), setUniverHist)
  // Programmatic installs (viewport streaming, file loads, merges, row
  // heights, notes, CF/filter rules) run through the same undoable commands
  // as user edits; they all raise journalSuppression, so drop their undo
  // entries there too — a freshly opened workbook starts with an empty
  // stack and undo can never strip loaded file content or layout.
  // The patch must live on the class prototype: the injector hands out a
  // lazy redi proxy, so assigning onto the resolved instance only shadows
  // the proxy — Univer-internal callers keep hitting the real method.
  installJournalSuppressionUndoFilter()
  installCellWriteRule()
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
  installFormatRules(runtime)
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
  const formatPasteDisposable = installFormulaSafeFormatPaste(runtime)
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
  // A plain value's line breaks, in a wrapped cell and in the cell editor.
  const multilineTextDisposable = installMultilineText(runtime)
  const untouchedEditDisposable = installUntouchedEdit(runtime)
  const functionCompletionDisposable = installFunctionCompletion(runtime)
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
  const date1904 = () => lazyWorkbookRef.current?.file.date1904 === true
  const regionTypingDisposable = installRegionTyping(runtime, date1904)
  const typedWidthDisposable = installTypedWidth(runtime, date1904)
  const validationDatesDisposable = installValidationDates(runtime, date1904)
  provideRegionPaste(runtime, date1904, setMessage)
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
  // 3D references (Sheet1:Sheet4!C1) read every sheet in the span.
  const sheetRangeReferencesDisposable = installSheetRangeReferences(runtime)
  // CEILING/FLOOR.MATH, AGGREGATE's COUNTA, FORMULATEXT of a kept cell, references past the grid.
  const formulaExcelFixesDisposable = installFormulaExcelFixes(runtime, (sheetId, row, column) =>
    indexedFormulaText(lazyWorkbookRef.current, sheetId, row, column),
  )
  // GETPIVOTDATA from the file's PivotTables, INFO's offline answers, REGEXTEST.
  const extraFunctionsDisposable = installExtraFunctions(runtime, {
    path: () => lazyWorkbookRef.current?.file.path ?? null,
    pivots: (sheetId) => {
      const state = lazyWorkbookRef.current
      const sheet = state?.file.sheets.find((candidate) => candidate.id === sheetId)
      return (sheet?.pivotTables ?? []).flatMap((pivot) => {
        const definition = state?.pivotDefinitions.get(pivot.path)
        return definition ? [definition] : []
      })
    },
    manual: () => isManualCalculation(runtime),
  })
  // MINIFS/MAXIFS over zero matching cells return 0, not blank.
  const ifsEmptySetDisposable = installIfsEmptySetFix(runtime)
  // Repeated *IF(S) '=' compares on text columns survive the inverted-
  // index cache when the criteria was number-coerced ("2026-06").
  const criteriaCompareCacheDisposable = installCriteriaCompareCacheFix()
  // Escaped quotes ("") no longer shift lexer indices and silently
  // rewrite committed formulas.
  const formulaLexerFixDisposable = installFormulaLexerFix(runtime)
  const lineMovesDisposable = installLineMoves(runtime)
  refuseTablePaste(runtime, setMessage)
  // Renaming a sheet to a case variant of itself is not a duplicate.
  const sheetRenameFixDisposable = installSheetRenameFix()
  // Arrow keys stop at the sheet edge instead of wrapping to the far side.
  const selectionWrapGuardDisposable = installSelectionWrapGuard(runtime)
  // Arrows on a multi-cell selection collapse to the active cell first,
  // then move one step (Excel), instead of stepping past the range edge.
  const arrowCollapseDisposable = installArrowCollapse(runtime)
  const ctrlDragFillDisposable = installCtrlDragFill(runtime)
  installHeldFormulas(runtime, lazyWorkbookRef)
  // A context-menu submenu re-hovered within Univer's close delay stays
  // invisible; re-trigger its positioning (gladoffice#337).
  const contextSubmenuReopenDisposable = installContextSubmenuReopenFix()
  // Univer's menus stay in the window once their items arrive (docs/spec/shell.md)
  const univerMenuFitDisposable = installUniverMenuFit()
  const univerMenuKeysDisposable = installUniverMenuKeys(runtime)
  // Enter in a context-menu count box (insert N rows/columns, column
  // width) runs the row's action instead of only committing the number.
  installMenuInputEnter(runtime)
  // Pasting into an anchor-shaped target (rows a multiple, columns
  // narrower than the copy — or vice versa) repeats like Excel.
  installClipboardAnchorTile(runtime, lazyWorkbookRef)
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
  const stopAlertTitleDisposable = installStopAlertTitle(runtime)
  // Univer's own UI (rule-management panels, dialogs) follows the app
  // language instead of hard-coded English, also when it changes live.
  void applyUniverLocale(runtime, getLang())
  const stopUniverLanguage = window.desktopApi.onLanguageChanged(
    (next) => void applyUniverLocale(runtime, next),
  )
  // Rule-management panels show what each rule actually does: list options /
  // source range, CF formula text, ⚠ on #REF! dead rules.
  const ruleDetailDisposable = installRuleDetail(runtime)
  const stopFind = provideFind(runtime, { lazyWorkbookRef, setMessage, setFindReplaceService })
  // A canvas extension highlights the active row and column without
  // allocating per-selection float DOM or covering interactive visuals.
  crossHighlightRef.current = installCrossHighlight(runtime, {
    theme: () => 'light',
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
      true,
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
  const calcEndDisposable = followCalculation(runtime, visualSyncContext)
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
  const takenFormatsDisposable = installTakenFormats(runtime, lazyWorkbookRef, setPendingEdits)
  // The shell asks for the bytes: run the journal save and report the outcome.
  const unsubscribeCloseSave =
    window.desktopApi?.onCloseSaveRequest?.(
      (request) => void closeSaveRef.current(request?.background === true),
    ) ?? (() => undefined)
  const gridHost = document.getElementById('univer-container')
  const disposePictureTransfer =
    gridHost &&
    installPictureTransfer(gridHost, {
      isCellEditing: () => editingCellRef.current,
      cellAtPoint: (x, y) => cellAtClientPoint(runtime, x, y),
      insert: (file, anchor) => handleInsertPictureFile(visualContext(), file, anchor),
    })
  const disposeWheelZoom =
    gridHost &&
    installWheelZoomSteps(gridHost, {
      isCellEditing: () => editingCellRef.current,
      getZoom: () => runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getZoom(),
      setZoom: (zoom) => {
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.zoom(zoom)
      },
    })
  if (gridHost && navigator.maxTouchPoints)
    void import('../touch-scroll')
      .then((m) => runtime.univer.onDispose(m.installTouchScroll(runtime, gridHost)))
      .catch(() => undefined)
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
    // a finger's press handed on again (touch-scroll.ts) began here already
    if (!event.isTrusted) return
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
  return () => {
    unsubscribeCloseSave()
    offThemeChanged?.()
    undoRedoSub.unsubscribe()
    gridGrowthDispose()
    calcModeDispose()
    fontRedrawDispose()
    restDispose()
    mutationFontsDispose()
    wrapMeasureDisposable.dispose()
    prefersDark.removeEventListener('change', applyUniverDark)
    dateTextDisposable.dispose()
    filteredCopyDisposable.dispose()
    formatPasteDisposable.dispose()
    tsvClipboardDisposable.dispose()
    pastePrivacyDisposable.dispose()
    remoteImageDisposable.dispose()
    formulaViewDisposable.dispose()
    formulaTextDisposable.dispose()
    formulaBarAutosizeDisposable.dispose()
    formulaDescriptionsDisposable.dispose()
    cachedValueDisposable.dispose()
    multilineTextDisposable.dispose()
    untouchedEditDisposable.dispose()
    functionCompletionDisposable.dispose()
    functionProbeDisposable.dispose()
    numberFormatFixDisposable.dispose()
    regionTypingDisposable.dispose()
    typedWidthDisposable.dispose()
    validationDatesDisposable.dispose()
    errorAlignDisposable.dispose()
    cellFilenameDisposable.dispose()
    rateFallbackDisposable.dispose()
    dateFunctionsDisposable.dispose()
    sheetRangeReferencesDisposable.dispose()
    formulaExcelFixesDisposable.dispose()
    extraFunctionsDisposable.dispose()
    ifsEmptySetDisposable.dispose()
    criteriaCompareCacheDisposable.dispose()
    formulaLexerFixDisposable.dispose()
    lineMovesDisposable.dispose()
    sheetRenameFixDisposable.dispose()
    selectionWrapGuardDisposable.dispose()
    arrowCollapseDisposable.dispose()
    ctrlDragFillDisposable.dispose()
    contextSubmenuReopenDisposable.dispose()
    univerMenuFitDisposable.dispose()
    univerMenuKeysDisposable.dispose()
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
    stopAlertTitleDisposable.dispose()
    ruleDetailDisposable()
    stopUniverLanguage()
    stopFind()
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
    takenFormatsDisposable.dispose()
    selectionDisposable.dispose()
    formatEchoDisposable.dispose()
    clickDisposable.dispose()
    disposePictureTransfer?.()
    disposeWheelZoom?.()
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
      disposeUniver(runtime.univer)
      if (univerRef.current === runtime) univerRef.current = null
    }
    disposeSource()
  }
}
