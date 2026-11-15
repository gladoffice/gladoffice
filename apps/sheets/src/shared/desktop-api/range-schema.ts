// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Cell ranges, formula cells and recalculation read over the bridge (desktop-api.ts). */
import { z } from 'zod'
import { HEADER_FOOTER_PICTURE_POSITION } from '../ipc-channels'
import { richRunSchema } from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import type { WorkbookCellRecord } from '../desktop-api'
import {
  cellScalarSchema,
  MAX_RANGE_CELLS,
  cellAreaSchema,
  conditionalRuleSchema,
} from './file-schema'

export interface WorkbookRangeRequest {
  sessionId: string
  sheetId: string
  range: { startRow: number; endRow: number; startColumn: number; endColumn: number }
}

export const workbookCellRecordSchema = z
  .object({
    row: z.number().int().nonnegative(),
    column: z.number().int().nonnegative(),
    value: cellScalarSchema,
    formula: z.string().optional(),
    /// `<f t="array" ref>`: the legacy CSE range this master formula fills.
    arrayRef: z.string().max(64).optional(),
    styleIndex: z.number().int().nonnegative().optional(),
    rich: z.array(richRunSchema).optional(),
  })
  .strict()

/// OOXML customFilter comparison operators; absent means "equal". Wildcard
/// matching (contains / begins with) is encoded in the value string itself.
const customFilterOperatorSchema = z.enum([
  'equal',
  'notEqual',
  'greaterThan',
  'greaterThanOrEqual',
  'lessThan',
  'lessThanOrEqual',
])

/// One filter column's criteria — shared by the save snapshot
/// (WorkbookFilterState) and the open-time restore (WorkbookRangeResult).
export const filterColumnStateSchema = z
  .object({
    /// 0-based offset from the filter range's first column, per OOXML.
    colId: z.number().int().nonnegative().max(16_383),
    /// Filter values are cell texts, so they share the cell's 32,767 cap.
    values: z.array(z.string().max(32_767)).max(10_000).optional(),
    blank: z.boolean().optional(),
    customs: z
      .object({
        and: z.boolean().optional(),
        filters: z
          .array(
            z
              .object({
                val: z.union([z.string().max(32_767), z.number().finite()]),
                operator: customFilterOperatorSchema.optional(),
              })
              .strict(),
          )
          .min(1)
          .max(2),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (column) =>
      column.values !== undefined || column.blank !== undefined || column.customs !== undefined,
    { message: 'A filter column needs values, a blank flag, or custom criteria.' },
  )

export const workbookRangeResultSchema = z
  .object({
    cells: z.array(workbookCellRecordSchema).max(MAX_RANGE_CELLS),
    rows: z
      .array(
        z
          .object({
            row: z.number().int().nonnegative(),
            height: z.number().nonnegative().optional(),
            /// customHeight="1": user-fixed height (clip); absent means ht is
            /// an auto-fit result the renderer may grow past.
            customHeight: z.boolean().optional(),
            hidden: z.boolean(),
            outlineLevel: z.number().int().min(1).max(7).optional(),
            collapsed: z.boolean().optional(),
            styleIndex: z.number().int().positive().optional(),
          })
          .strict(),
      )
      .max(MAX_RANGE_CELLS),
    merges: z.array(cellAreaSchema).max(MAX_RANGE_CELLS),
    hyperlinks: z
      .array(
        z
          .object({
            row: z.number().int().nonnegative(),
            column: z.number().int().nonnegative(),
            target: z.string(),
          })
          .strict(),
      )
      .max(MAX_RANGE_CELLS),
    conditionalRules: z.array(conditionalRuleSchema).max(MAX_RANGE_CELLS),
    autoFilter: cellAreaSchema.nullable(),
    /// The autoFilter's live per-column criteria; sheet-wide, complete-only,
    /// empty when the filter has none (or the sheet has no filter).
    autoFilterColumns: z.array(filterColumnStateSchema).max(1_000),
    dataValidations: z
      .array(
        z
          .object({
            ranges: z.array(cellAreaSchema),
            ruleType: z.string(),
            operator: z.string().optional(),
            formulas: z.array(z.string()),
            allowBlank: z.boolean(),
            /// Raw OOXML showDropDown flag — true SUPPRESSES the in-cell dropdown.
            suppressDropdown: z.boolean(),
            showInputMessage: z.boolean(),
            showErrorMessage: z.boolean(),
            errorStyle: z.string().optional(),
            errorTitle: z.string().optional(),
            error: z.string().optional(),
            promptTitle: z.string().optional(),
            prompt: z.string().optional(),
          })
          .strict(),
      )
      .max(MAX_RANGE_CELLS),
    /// Sheet-wide, delivered complete-only (like autoFilter). null = no
    /// <sheetProtection> element in the worksheet.
    sheetProtection: z
      .object({
        protected: z.boolean(),
        hasPassword: z.boolean(),
      })
      .strict()
      .nullable(),
    /// Manual page breaks (0-based index of the row/column after the break);
    /// sheet-wide, complete-only.
    rowBreaks: z.array(z.number().int().nonnegative()).max(1_024),
    colBreaks: z.array(z.number().int().nonnegative()).max(1_024),
    /// Saved print settings (pageSetup / pageMargins / printOptions /
    /// headerFooter); sheet-wide, complete-only. Absent/null when the sheet
    /// declares none (also for stale sidecar binaries).
    pageSetup: z
      .object({
        orientation: z.enum(['portrait', 'landscape']).optional(),
        paperSize: z.number().int().min(1).max(256).optional(),
        scale: z.number().int().min(10).max(400).optional(),
        fitToWidth: z.number().int().min(0).max(32_767).optional(),
        fitToHeight: z.number().int().min(0).max(32_767).optional(),
        fitToPage: z.boolean().optional(),
        /// Inches.
        margins: z
          .object({
            left: z.number().min(0).max(10),
            right: z.number().min(0).max(10),
            top: z.number().min(0).max(10),
            bottom: z.number().min(0).max(10),
            header: z.number().min(0).max(10),
            footer: z.number().min(0).max(10),
          })
          .strict()
          .optional(),
        printGridlines: z.boolean().optional(),
        printHeadings: z.boolean().optional(),
        /// Excel-encoded odd header/footer (&L/&C/&R sections, field codes).
        oddHeader: z.string().min(1).max(500).optional(),
        oddFooter: z.string().min(1).max(500).optional(),
        /// headerFooter/@differentOddEven and @differentFirst: even pages
        /// print the even* texts, page 1 the first* texts.
        differentOddEven: z.boolean().optional(),
        differentFirst: z.boolean().optional(),
        /// headerFooter/@scaleWithDoc="0": the header/footer keeps its size
        /// instead of following the print scale (Excel's default).
        headerFooterFixedSize: z.boolean().optional(),
        evenHeader: z.string().min(1).max(500).optional(),
        evenFooter: z.string().min(1).max(500).optional(),
        firstHeader: z.string().min(1).max(500).optional(),
        firstFooter: z.string().min(1).max(500).optional(),
        /// `&G` pictures (legacyDrawingHF): `id` is a readWorkbookMedia key,
        /// `position` the VML slot (L/C/R × H/F, optional EVEN/FIRST suffix).
        headerFooterPictures: z
          .array(
            z
              .object({
                id: z.string().min(1).max(64),
                position: z.string().regex(HEADER_FOOTER_PICTURE_POSITION),
                widthPt: z.number().positive().max(2_000),
                heightPt: z.number().positive().max(2_000),
                mediaType: z.string().regex(/^image\//),
              })
              .strict(),
          )
          .max(18)
          .optional(),
      })
      .strict()
      .nullish()
      .default(null),
    /// Allow-edit ranges (<protectedRanges>); sheet-wide, complete-only.
    protectedRanges: z
      .array(
        z
          .object({
            name: z.string().min(1),
            sqref: z.string().min(1),
            hasPassword: z.boolean(),
          })
          .strict(),
      )
      .max(1_024),
    indexedThroughRow: z.number().int().nonnegative().nullable(),
    indexingComplete: z.boolean(),
  })
  .strict()

export interface WorkbookFormulaCellsRequest {
  sessionId: string
  sheetId: string
}

/// All formula cells of one sheet, for closure-mode analysis.
export interface WorkbookFormulaCellsResult {
  cells: WorkbookCellRecord[]
  indexingComplete: boolean
  truncated: boolean
}

/// IronCalc recalculation fallback (closure mode unavailable): pending edits
/// go in as user input (formulas verbatim), evaluated values come back for the
/// requested ranges. The main process resolves sheet ids to file sheet names
/// — sheets added this session have no file part and fail the request.
export interface WorkbookRecalcRequest {
  sessionId: string
  edits: { sheetId: string; row: number; column: number; input: string }[]
  reads: {
    sheetId: string
    range: { startRow: number; endRow: number; startColumn: number; endColumn: number }
  }[]
}

export interface WorkbookRecalcResult {
  cells: {
    sheetId: string
    row: number
    column: number
    formatted: string
    number?: number | undefined
    isError?: boolean | undefined
    isFormula: boolean
  }[]
}
