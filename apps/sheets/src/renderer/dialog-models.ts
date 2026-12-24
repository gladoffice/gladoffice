// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. The data the dialogs exchange with the workbook code, moved out of
// the React dialog components when the chrome moved to Svelte.
import { BooleanNumber } from '@univerjs/core'
import type { IFilterColumn } from '@univerjs/preset-sheets-filter'
import type { FilterOperator } from '@gladoffice/sheets-core/filter-conditions'
import type { HeaderFooterParts } from './edit-journal'
import { t } from './i18n/locale'

// ---- Name Manager ----

export interface DefinedNameRow {
  readonly name: string
  readonly ref: string
  /// null = workbook scope.
  readonly scopeSheetId: string | null
  readonly scopeLabel: string
}

export type DefinedNameAction =
  | { kind: 'add'; name: string; ref: string; sheetId: string | null }
  | {
      kind: 'update'
      originalName: string
      scopeSheetId: string | null
      name: string
      ref: string
    }
  | { kind: 'remove'; name: string; scopeSheetId: string | null }

// ---- Pivot tables (native OOXML pivot parts, the same path the AI uses) ----

export interface PivotField {
  readonly label: string
  readonly colIndex: number
}

/// The "show values as" modes the dialog offers; the engine knows more.
const PIVOT_SHOW_OPTIONS = ['percentOfTotal', 'percentOfRow', 'percentOfCol'] as const
export type PivotShowDataAsOption = (typeof PIVOT_SHOW_OPTIONS)[number]

export function isPivotShowOption(
  mode: string | undefined,
): mode is PivotShowDataAsOption | undefined {
  return mode === undefined || (PIVOT_SHOW_OPTIONS as readonly string[]).includes(mode)
}

/// Grouping mode for dimension fields: dates by year/quarter/month, numbers by
/// fixed-step intervals.
export type PivotGroupingOption =
  | { readonly kind: 'date'; readonly dateUnit: 'year' | 'quarter' | 'month' }
  | { readonly kind: 'range'; readonly rangeStep: number }

/// Label filter for row/column fields (equals/contains/begins-with).
export interface PivotLabelFilterOption {
  readonly op: 'equal' | 'contains' | 'beginsWith'
  readonly value: string
}

/// Value filter on a data field (top N / greater than / between), applied to
/// level-1 row-field members.
export interface PivotValueFilterOption {
  readonly op: 'top' | 'greaterThan' | 'between'
  readonly count?: number | undefined
  readonly from?: number | undefined
  readonly to?: number | undefined
}

export interface PivotValueSpec {
  readonly fieldIndex: number // index into PivotField[]; -1 for calculated fields
  readonly agg: 'sum' | 'count' | 'average' | 'max' | 'min'
  /// "Show values as" mode; undefined = normal (show the aggregate directly).
  readonly showDataAs?: PivotShowDataAsOption | undefined
  /// The existing field's number format, carried through Edit PivotTable so OK keeps it.
  readonly numFmt?: string | undefined
  /// Calculated field: name + formula (basic arithmetic over other field names,
  /// e.g. Revenue-Cost).
  readonly calcName?: string | undefined
  readonly formula?: string | undefined
}

/// Dialog prefill context assembled by App when editing an existing pivot (A3).
export interface PivotEditSeed {
  readonly fields: readonly PivotField[]
  readonly sourceRange: string
  readonly initial: {
    readonly rowFieldIndices: readonly number[]
    readonly colFieldIndices: readonly number[]
    readonly values: readonly PivotValueSpec[]
    readonly targetCell: string
  }
}

/// Full OOXML pivot configuration passed to onCreate on success.
export interface OoXmlPivotConfig {
  readonly sourceRange: string // e.g. "A1:C10"
  /// Row dimension fields (ordered, outer first), indices into fields; at least 1.
  readonly rowFieldIndices: readonly number[]
  /// Column dimension fields (ordered, outer first), indices into fields; empty
  /// array = no column dimension.
  readonly colFieldIndices: readonly number[]
  /// Grouping modes of dimension fields (fieldIndex points into fields; only
  /// row/column dimension fields).
  readonly groupings: readonly { readonly fieldIndex: number; readonly rule: PivotGroupingOption }[]
  /// Label filters on row/column fields (fieldIndex points into fields).
  readonly labelFilters: readonly {
    readonly fieldIndex: number
    readonly rule: PivotLabelFilterOption
  }[]
  /// Value filter (valueIndex points into values; applied to the level-1 row
  /// field).
  readonly valueFilters: readonly {
    readonly valueIndex: number
    readonly rule: PivotValueFilterOption
  }[]
  readonly values: readonly PivotValueSpec[]
  readonly targetCell: string // e.g. "F1"
}

// ---- Data > Subtotal ----

export interface SubtotalConfig {
  readonly groupCol: number
  readonly valueCol: number
  readonly agg: 'sum' | 'count' | 'average'
}

// ---- Insert > Header & Footer ----

export interface HeaderFooterResult {
  readonly header: HeaderFooterParts | null
  readonly footer: HeaderFooterParts | null
}

// ---- Review > Allow Edit Ranges ----

export interface AllowEditRange {
  readonly name: string
  readonly sqref: string
}

// ---- Data > Advanced filter ----

/// Mirrors both the gateway's custom-filter operators and Univer's
/// CustomFilterOperator string values (whose .d.ts declaration is missing,
/// so the enum itself would type as `any`).
export type AdvancedFilterOperator = FilterOperator

export interface AdvancedFilterCondition {
  readonly operator: AdvancedFilterOperator
  readonly val: string
}

/// A column choice: colId is the 0-based offset inside the filter range
/// (the same colId the gateway serializes).
export interface AdvancedFilterColumn {
  readonly colId: number
  readonly label: string
}

export interface AdvancedFilterCriteria {
  readonly colId: number
  readonly and: boolean
  readonly filters: readonly AdvancedFilterCondition[]
}

/// Builds the Univer `customFilters` payload from the dialog's conditions.
/// Univer evaluates an explicit `equal` operator numerically only, so it is
/// dropped: a missing operator is the OOXML default (equality, with text
/// matching) — exactly how the gateway serializes `equal` too.
export function buildCustomFilters(
  and: boolean,
  conditions: readonly AdvancedFilterCondition[],
): NonNullable<IFilterColumn['customFilters']> {
  const [first, second] = conditions
  if (first === undefined) throw new Error(t('dlgAdvFilterNeedCondition'))
  if (conditions.length > 2) throw new Error(t('dlgAdvFilterMaxTwo'))
  return {
    // `and` only matters (and only serializes) with two conditions.
    ...(and && second !== undefined ? { and: BooleanNumber.TRUE } : {}),
    customFilters:
      second === undefined
        ? [toUniverCustomFilter(first)]
        : [toUniverCustomFilter(first), toUniverCustomFilter(second)],
  }
}

function toUniverCustomFilter(condition: AdvancedFilterCondition): {
  val: string
  operator?: AdvancedFilterOperator
} {
  return condition.operator === 'equal'
    ? { val: condition.val }
    : { val: condition.val, operator: condition.operator }
}

// ---- Insert > Symbol ----

/// Appends a picked symbol to whatever the cell already holds. Numbers and
/// booleans coerce to text: Excel's Symbol dialog also turns the cell into
/// text when characters are appended.
export function appendSymbol(
  existing: string | number | boolean | null | undefined,
  char: string,
): string {
  if (existing === null || existing === undefined || existing === '') return char
  return `${String(existing)}${char}`
}
