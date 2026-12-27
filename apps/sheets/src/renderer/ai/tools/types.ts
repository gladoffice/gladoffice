// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** What the workbook tools read and return, and the deps the app hands them (ai/tools.ts). */
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type {
  CellScalar,
  CellFormatState,
  ChangePlan,
  ApplyOutcome,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { RangeAggregate } from '../aggregate'

export interface SheetRef {
  readonly id: string
  readonly name: string
  /** Data extent (from the xlsx dimension or known cells); may drift slightly
   * after structural changes within the session */
  readonly rows?: number
  readonly columns?: number
  /** Worksheet XML above the gateway save-patch cap: readable, never editable. */
  readonly readOnlyOversized?: boolean
}

export interface ChartRef {
  readonly path: string
  readonly title: string
  readonly types: string
  readonly sheetId: string
}

/**
 * The user's selection captured when they sent the message. The grid selection
 * is live: users keep clicking around while the AI works, so reading it at
 * tool-call time would silently retarget "this column" mid-run.
 */
export interface FrozenSelection {
  /** A1 notation on the sheet it was taken from, clamped to the data extent so
   *  a whole-column click is not reported as a million rows */
  readonly a1: string
  readonly sheetId: string
  /** header names when the selection covers whole columns */
  readonly columns?: readonly string[]
}

export interface ActiveSheetInfo {
  readonly mode: 'demo' | 'lazy' | 'none'
  /** lazy mode only: the file is too large for a full load — cached values
   * stream in per viewport, and the live formula engine never sees the whole
   * data (formula writes over the file's sheets are gated) */
  readonly streaming?: boolean | undefined
  readonly sheetId: string
  readonly sheetName: string
  /** demo mode only: current revision, needed for the CAS-checked plan() call */
  readonly revision?: number
  /** non-empty cell addresses known to the caller without an extra read */
  readonly knownAddresses: readonly string[]
  /** lazy mode only: the viewport-backed range currently present in Univer */
  readonly loadedRange?: string | undefined
  /** every sheet in the workbook, active one included */
  readonly sheets: readonly SheetRef[]
  /** the selection to interpret "this column / these rows" against, in A1
   * notation (sheet-qualified when it is not the active sheet) */
  readonly selection?: string | undefined
  /** the selection above is the send-time snapshot rather than a live read */
  readonly selectionFrozen?: boolean | undefined
  /** header names of the columns the selection covers, when it covers whole
   * ones — what the user means by "this column" */
  readonly selectionColumns?: readonly string[] | undefined
  /** merged ranges on the active sheet (A1 notation) */
  readonly merges?: readonly string[] | undefined
  readonly visuals?: readonly { id: string; sheetId: string; chartPath?: string | undefined }[]
  readonly charts?: readonly ChartRef[] | undefined
}

export interface FindCellsOptions {
  /** empty only when errorsOnly is set */
  readonly query: string
  readonly regex: boolean
  readonly lookIn: 'values' | 'formulas' | 'both'
  readonly errorsOnly: boolean
  readonly sheetId?: string | undefined
  readonly maxResults: number
}

export interface FindCellsMatch {
  readonly sheetName: string
  readonly address: string
  readonly value: CellScalar
  readonly formula?: string | undefined
}

export interface FindCellsOutcome {
  readonly matches: readonly FindCellsMatch[]
  /** the scan stopped at maxResults or the scan budget; more matches may exist */
  readonly truncated: boolean
  /** sheets whose background indexing hasn't finished — results there may be partial */
  readonly incompleteSheets: readonly string[]
  readonly error?: string
}

export interface SelectRangeOutcome {
  readonly ok: boolean
  readonly sheetName?: string
  readonly error?: string
}

export interface TraceCellSample {
  readonly address: string
  readonly value: CellScalar
  readonly formula?: string | undefined
}

export interface TraceRefInfo {
  /** display label like "B2:B9" or "Data!A1" */
  readonly label: string
  readonly cellCount: number
  readonly samples: readonly TraceCellSample[]
  /** some sampled value is a formula error (#REF!, #DIV/0!, …) */
  readonly hasError: boolean
  /** qualifier didn't match any sheet — external workbook or unresolvable */
  readonly external?: boolean
}

export interface TracePrecedentsOutcome {
  readonly formula?: string | undefined
  readonly value?: CellScalar
  readonly refs: readonly TraceRefInfo[]
  /** the formula had more references than the tracer reports */
  readonly truncatedRefs?: boolean
  /** formula also uses defined names / identifiers the tracer cannot resolve */
  readonly usesNames?: boolean
  readonly error?: string
}

export interface TraceDependentInfo {
  readonly sheetName: string
  readonly address: string
  readonly formula: string
  readonly value: CellScalar
}

export interface TraceDependentsOutcome {
  readonly dependents: readonly TraceDependentInfo[]
  readonly truncated: boolean
  readonly incompleteSheets: readonly string[]
  readonly error?: string
}

export interface SheetsSkillDeps {
  getActiveSheetInfo(): ActiveSheetInfo
  /** Ensure a lazy workbook range is present in Univer before reading it. */
  ensureRangeLoaded?(range: RangeBounds, sheetId?: string): boolean | Promise<boolean>
  /** cell values/formulas; reads the active sheet unless sheetId targets another */
  readCells(
    addresses: readonly string[],
    sheetId?: string,
  ): Record<string, { value: CellScalar; formula?: string }>
  /** per-cell explicit formatting; cells with no explicit format are omitted */
  readFormats(addresses: readonly string[], sheetId?: string): Record<string, CellFormatState>
  /** formatted report of a sheet's feature state (filters, CF, DV, names, visuals, …) */
  readSheetFeatures(sheetId?: string): string
  /** workbook-wide value/formula search (ai/workbook-search.ts) */
  findCells(options: FindCellsOptions): FindCellsOutcome | Promise<FindCellsOutcome>
  /** activate a sheet, select a range, and scroll it into view */
  selectRange(
    sheetId: string | undefined,
    bounds: RangeBounds,
  ): SelectRangeOutcome | Promise<SelectRangeOutcome>
  /** formula audit: what a formula reads (ai/formula-audit.ts) */
  tracePrecedents(
    sheetId: string | undefined,
    address: string,
  ): TracePrecedentsOutcome | Promise<TracePrecedentsOutcome>
  /** formula audit: which formulas read a cell (ai/formula-audit.ts) */
  traceDependents(
    sheetId: string | undefined,
    address: string,
  ): TraceDependentsOutcome | Promise<TraceDependentsOutcome>
  /** Batched statistics over a large range (lazy mode streams it through the
   * sidecar without loading the grid) — the supported path for distinct
   * counts / frequency questions that must never become COUNTIF formulas. */
  aggregateRange?(
    sheetId: string | undefined,
    range: RangeBounds,
    /** Only rows whose cell in this zero-based column equals `equals`. */
    where?: { column: number; equals: CellScalar },
  ): Promise<{ ok: true; aggregate: RangeAggregate } | { ok: false; error: string }>
  /** `applied` resolves with the real apply result (the lazy path applies async);
   * the tool awaits it so the model never hears "applied" for a batch that failed */
  proposeOperations(
    operations: readonly WorkbookOperation[],
    summary: string,
  ): { ok: true; plan: ChangePlan; applied?: Promise<ApplyOutcome> } | { ok: false; error: string }
}
