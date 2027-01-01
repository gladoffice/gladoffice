// SPDX-License-Identifier: Apache-2.0
// What gateway/xlsx-gateway.ts takes from us, by one import: a merge of upstream's import list stays small.
export { sharedGuides, keepGuides } from './pronunciation'
export { besideCustomViews, placeSheetChild } from './sheet-children'
export { withStoredRows } from './table-references'
export { unsetRow } from './batched-ops'
export { pivotCacheReadsFromTable } from './pivot-sources'
export { readAttribute, renameSheetElement } from './sheet-list'
export type { CfKeptRule, ShownCfRules } from './cf-rules'
export { cellStringText, sharedStringTexts } from '@gladoffice/ooxml-repair/shared-strings'
export { joinLongTexts } from './excel-limits'
export { sparklinesOfCopy } from './sheet-copy'
export { moveSheetNotes } from './move-notes'
export { dynamicArrayMetadata } from './dynamic-array-metadata'
export { allocateSheets } from './added-sheets'
export { readWorkbook } from './basic-workbook'
export {
  clearRewrittenArrayRanges,
  newSpill,
  patchCellKeepingStyle,
  patchFormulaCachedValue,
} from './formula-cells'
export { ensureFullCalcOnLoad } from './full-calc'
export {
  addWorkbookPart,
  dropCalcChain,
  mayReferenceSheet,
  FORMULA_PARTS,
  movePivots,
  movePivotSources,
  partsNamedBy,
  partsOfSheet,
  relationshipsOf,
  resolveWorksheetPath,
  tablesOnSheet,
  worksheetPartPaths,
} from './save-parts'
export { isCellMove, isLineMove, runsOf, sheetsOf } from './sheet-positions'
export { assertDistinctSheetNames, forgetSheets } from './sheet-renames'
export {
  afterCells,
  afterCopies,
  afterSave,
  applyEntry,
  beforeSave,
  canonicalSource,
  dropOld,
  requestedSource,
  assertHasCells,
  formatWriters,
  insertedHeaders,
  type CanonicalSource,
} from './save-hooks'
export { PartNames, removePartOverrides } from './xlsx-part-names'
export { removePivots, type SheetPivotRemoval } from './pivot-remove'
export { applyTableGrowth, type SheetTableGrowth } from './table-growth'
