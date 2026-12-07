// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Univer runtime synchronization helpers for the sheets renderer.
 *
 * Module-level functions that translate between the workbook file model
 * (snapshots, edit journal, lazy streaming state) and the live Univer
 * spreadsheet instance. Extracted from App.tsx; they hold no React state.
 *
 * The code lives in ./univer-sync/, one file per responsibility; this file
 * re-exports their public API so importers and test mocks keep one path.
 */
export {
  MINIMUM_SHEET_ROW_COUNT,
  MINIMUM_SHEET_COLUMN_COUNT,
  syncUniver,
  loadSnapshotIntoUniver,
  nextSessionPivotName,
  nextSessionTableName,
  applyFormatPatchToRange,
  setRangeStyleKey,
  toUniverFreeze,
  loadWorkbookSkeleton,
  characterWidthToPixels,
  paddedBaseColumnWidth,
  resolveNormalMdwFamily,
  resolveDefaultRowHeightPt,
  measureNormalFontMdw,
} from './univer-sync/load'
export {
  normalizeLinkTarget,
  workbookStructureLocked,
  protectSheetGuard,
  applyAiHyperlink,
  applyAiConditionalFormat,
  applyAiDataValidation,
} from './univer-sync/ai-apply'
export {
  revealCellBelowFreeze,
  installInjectorResolutionGuard,
  installFindRevealFix,
  navigateToAnchor,
} from './univer-sync/navigation'
export {
  applyDefinedNames,
  applyWorkbookNotes,
  univerDefinedNames,
  collectDefinedNamesState,
  collectNoteStates,
} from './univer-sync/names-notes'
export {
  getScrollAnchor,
  loadVisibleRange,
  activateFormulaClosure,
  clearLazyState,
  lazyCellReader,
  lazyWorkbookCellReader,
  lazyRangeEditable,
  lazyCellEditable,
} from './univer-sync/lazy-window'
export {
  readCopySourceDirect,
  pinStreamedPrecedents,
  noteSidecarCrash,
  recoverSidecarSession,
  readSheetRangeMapped,
} from './univer-sync/sidecar-read'
export type { RawCopyCell, MappedRangeRead } from './univer-sync/sidecar-read'
export {
  VISUAL_UNDO_COMMAND_ID,
  VISUAL_UNDO_REGISTRY_CAP,
  topUndoElement,
  attachVisualUndoToLastStep,
  pushVisualUndo,
  cellValueBounds,
  readDemoChartRangeVector,
  captureVisualJournal,
  restoreVisualJournal,
  readChartGridValues,
  readChartGrid,
  readChartRangeVector,
  disposeVisuals,
  columnLetter,
  measureImage,
  a1RangeRef,
  a1RowRangeRef,
  resolveRenderedSheetId,
  queueVisualInstall,
  queueSparklineInstall,
} from './univer-sync/visuals'
export { absRangeRef } from '@gladoffice/sheets-core/chart-series'
export {
  RECALC_MAX_FAILURES,
  RECALC_MAX_FILE_BYTES,
  RECALC_MAX_GRID_CELLS,
  recalcOverBudgetAtOpen,
  queueFormulaRecalc,
  truncatedIndexRetiresEngine,
} from './univer-sync/recalc'
export {
  groupRowRuns,
  nextIndexWaitStall,
  ensureLazyRangeLoaded,
  applyRangeInLoadedChunks,
} from './univer-sync/range-loading'
export {
  sheetRowColStyleKeys,
  hiddenRowsInfo,
  recordHiddenFileRows,
  recordRowStyleKeys,
  withRowColOverrides,
  applyRowProperties,
  sheetOutline,
} from './univer-sync/row-properties'
export type { HiddenRowsInfo } from './univer-sync/row-properties'
export {
  normalizeVisibleRange,
  applyJournalOverlay,
  patchWorksheetRangeInner,
  matrixBounds,
  journalRangeSnapshot,
} from './univer-sync/worksheet-patch'
export {
  EXCEL_ERROR_LITERALS,
  engineResultKeepsCache,
  recalcResultKeepsCache,
  cachedFormulaCellData,
  setSupportedFunctionProbe,
  formulaKeepsCache,
  formulaCellKeepsCache,
  hasUsableCachedValue,
} from './univer-sync/formula-cache'
export type { SupportedFunctionProbe } from './univer-sync/formula-cache'
export {
  numericWrapOverride,
  shrinkToFitApplies,
  joinManualBreaks,
  inheritedWrapLookup,
  wrapAutoFitRows,
  wrapAutoFitCells,
  coverageGaps,
  wrapRowsOutsideCoverage,
  coverWrapRows,
  wrapMeasureGate,
  installWrapMeasureLifecycle,
  trackPreIndexMeasuredRows,
  takeContaminatedRows,
  resetStaleWrapAutoHeights,
  measureWrapAutoFitRows,
} from './univer-sync/wrap-autofit'
export { applyTableBanding, applyPivotStyling } from './univer-sync/table-pivot-styling'
export {
  cellFontTextStyle,
  fontTextStyleOf,
  shrinkToFitFontSize,
  centerContinuousRunEnds,
  toRichTextDocument,
} from './univer-sync/cell-text'
export { collectArrayFollowers, preloadEntireWorkbook } from './univer-sync/preload'
export {
  applyFilterCriteria,
  advancedFilterColumnOptions,
  collectFilterStates,
} from './univer-sync/filters'
export { collectDvStates, toUniverDvRule, resolveDvListSource } from './univer-sync/data-validation'
export {
  collectCfStates,
  dropShadowedPaintOnceRules,
  buildConditionalRule,
  patchBuiltHighlightRule,
  cellIsBlankDiverges,
} from './univer-sync/conditional-format'
export type { BuiltHighlightRule } from './univer-sync/conditional-format'
export { toUniverStyle, mapBorderStyle } from './univer-sync/style-map'
