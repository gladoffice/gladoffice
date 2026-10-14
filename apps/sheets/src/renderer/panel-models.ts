// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. The data the floating panels (chart Format and Select Data,
// slicers, timelines) exchange with the workbook code, moved out of the React panel
// components when the panels moved to Svelte.
import type { ChartVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import {
  monthKeyParts,
  type MonthKey,
  type TimelineMember,
} from '@gladoffice/xlsx-gateway/domain/pivot-timeline'
import type { WorkbookChartEdit } from '../shared/desktop-api'

// ---- Charts ----

export type ChartEditData = Omit<WorkbookChartEdit, 'chartPath'>

export interface ChartVectorRead {
  readonly vector: readonly (string | number | boolean | null | undefined)[]
  readonly ref: string
}

/// Selection of an element INSIDE a chart (title, legend, one series, one
/// point/slice, an axis); the format pane reads it to scope its controls.
export type ChartElementRef =
  | { kind: 'chart' | 'title' | 'legend' | 'value-axis' | 'category-axis' }
  | { kind: 'series'; seriesIndex: number }
  | { kind: 'point'; seriesIndex: number; pointIndex: number }

export type ChartDialogKind = 'select-data' | 'format'

/// The open chart panel, its chart resolved live (pending edits applied).
export interface ChartPanelState {
  readonly kind: ChartDialogKind
  readonly chart: ChartVisualState
  /// The element selected inside this chart; null = the whole chart.
  readonly element: ChartElementRef | null
  /// Select Data: single-plot chart families only; scatter/combos fail closed at save.
  readonly supported: boolean
}

// ---- Slicers ----

/// Slicer: a visual filter control bound to one pivot dimension field. When
/// members are clicked, App writes the unselected members as the pivot's hidden
/// entries and recomputes (pivot-engine's applyPivotSlicer), matching how Excel
/// slicers drive pivotField hidden items.
///
/// TODO(OOXML persistence): the xl/slicers/slicer1.xml + xl/slicerCaches/ parts
/// (incl. workbook rels, contentTypes, and x14/x15 extensions) are heavy, so
/// slicers currently exist only within the session (App state); the hidden
/// entries and output-area data they drive are persisted through the existing
/// pivot refresh write-back path — Excel shows the same filtered result on open,
/// just without the slicer control itself.

export interface SlicerMember {
  /// fieldItems index (the member's entry position in the pivot cache, stable
  /// across layout growth).
  readonly member: number
  readonly label: string
}

export interface SlicerUiState {
  readonly id: string
  readonly sheetId: string
  /// Bound pivot part path (fileMeta.pivotTables[].path).
  readonly pivotPath: string
  /// Cache-field index and display name of the sliced field.
  readonly field: number
  readonly fieldName: string
  readonly members: readonly SlicerMember[]
  /// Selected members (fieldItems indices); all selected = unfiltered.
  readonly selected: readonly number[]
}

// ---- Timelines ----

/// Timeline: a month-granularity date-range filter bound to one pivot date
/// field. Like slicers it drives the pivot's hidden entries (applyPivotSlicer)
/// and exists only within the session; the filtered output area persists
/// through the pivot refresh write-back path.
export interface TimelineUiState {
  readonly id: string
  readonly sheetId: string
  /// Bound pivot part path (fileMeta.pivotTables[].path).
  readonly pivotPath: string
  /// Cache-field index and display name of the filtered date field.
  readonly field: number
  readonly fieldName: string
  readonly members: readonly TimelineMember[]
  readonly minMonth: MonthKey
  readonly maxMonth: MonthKey
  /// Selected inclusive month range; null = unfiltered.
  readonly range: { readonly start: MonthKey; readonly end: MonthKey } | null
}

export function monthLabel(key: MonthKey): string {
  const { year, month } = monthKeyParts(key)
  return `${year}-${String(month).padStart(2, '0')}`
}

// ---- Field pickers ----

/// Which panel a field picker creates.
export type PivotFilterKind = 'slicer' | 'timeline'

/// The "Insert Slicer" / "Insert Timeline" field picker: the pivot at the
/// selection and its fields that can take a new panel.
export interface PivotFieldPicker {
  readonly sheetId: string
  readonly pivotPath: string
  readonly fields: readonly { readonly field: number; readonly name: string }[]
}
