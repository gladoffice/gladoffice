// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Edits and the save request sent over the bridge (desktop-api.ts). */
import { z } from 'zod'
import { ADDABLE_SHAPE_TYPES } from '@gladoffice/xlsx-gateway/shared/shape-types'
import { PIVOT_AGGREGATIONS } from '@gladoffice/xlsx-gateway/domain/pivot-value-modes'
import { seriesStatisticsShape } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import { savedShowDataAs } from '@gladoffice/xlsx-gateway/glad/pivot-show-as'
import { CELL_TEXT_MAX, CHART_GRID_CELLS } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import {
  workbookStyleEditSchema,
  richRunSchema,
  drawingAnchorSchema,
  captionSchema,
  chartCategorySchema,
  hexColorSchema,
  workbookChartEditSchema,
  workbookVisualEditSchema,
} from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import { cellScalarSchema, cellAreaSchema, filterColumnStateSchema } from './file-schema'

const pivotMemberSchema = z.union([z.string(), z.number(), z.boolean(), z.null()])

export const workbookCellEditSchema = z
  .object({
    sheetId: z.string().min(1),
    row: z.number().int().nonnegative().max(1_048_575),
    column: z.number().int().nonnegative().max(16_383),
    /// false = style-only edit; the cell's stored content must stay untouched.
    writeValue: z.boolean(),
    value: cellScalarSchema,
    formula: z.string().min(1).max(8_192).optional(),
    /// The formula fills more cells than its own.
    spills: z.boolean().optional(),
    style: workbookStyleEditSchema.optional(),
    /// Per-run styling for a rich-text value; `value` holds the joined text.
    rich: z.array(richRunSchema).optional(),
    /// A picture placed in the cell; the value is null then.
    picture: z
      .string()
      .regex(/^data:image\/(?:png|jpeg|gif);base64,/)
      .optional(),
    /// Clear Formats / Clear All: reset the cell to the default style before
    /// applying any `style` delta.
    styleReset: z.boolean().optional(),
  })
  .strict()
  .refine((edit) => edit.writeValue || edit.style !== undefined || edit.styleReset === true, {
    message: 'A style-only edit needs a style delta or a reset.',
  })

/// One constant value painted over a rectangular range. Large lazy-workbook
/// fills stay declarative through renderer journal, IPC, and save planning
/// instead of allocating one object per cell.
export const workbookBulkConstantFillSchema = z
  .object({
    sheetId: z.string().min(1),
    startRow: z.number().int().nonnegative().max(1_048_575),
    endRow: z.number().int().nonnegative().max(1_048_575),
    startColumn: z.number().int().nonnegative().max(16_383),
    endColumn: z.number().int().nonnegative().max(16_383),
    value: cellScalarSchema,
  })
  .strict()
  .refine((fill) => fill.endRow >= fill.startRow && fill.endColumn >= fill.startColumn, {
    message: 'Invalid bulk constant-fill range.',
  })

const inOrder = (span: { start: number; end: number }) => span.end >= span.start

/// One structural operation, in the coordinate space produced by all
/// preceding operations (they replay in order at save time).
export const workbookStructuralOpSchema = z.union([
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.enum(['insert-rows', 'remove-rows', 'insert-cols', 'remove-cols']),
      index: z.number().int().nonnegative().max(1_048_575),
      count: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.literal('move-rows'),
      index: z.number().int().nonnegative().max(1_048_575),
      count: z.number().int().positive(),
      /// Pre-move insertion row; must lie outside the moved block.
      before: z.number().int().nonnegative().max(1_048_576),
    })
    .strict()
    .refine((op) => op.before < op.index || op.before > op.index + op.count, {
      message: 'A row move target must lie outside the moved block.',
    }),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.literal('move-range'),
      from: cellAreaSchema,
      to: cellAreaSchema,
      /// ids of the sheets a block goes to that leaves its own
      toSheet: z.string().min(1).optional(),
      locals: z.array(z.string()).readonly().optional(),
      into: z.array(z.string().min(1)).max(1_000).optional(),
    })
    .strict(),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.enum(['insert-cells', 'delete-cells']),
      axis: z.enum(['row', 'column']),
      area: cellAreaSchema,
    })
    .strict(),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.literal('sort-rows'),
      area: cellAreaSchema,
      rows: z.array(z.number().int().nonnegative().max(1_048_575)).max(1_048_576),
    })
    .strict()
    .refine((op) => op.rows.length === op.area.endRow - op.area.startRow + 1, {
      message: 'A sort names the row of each of its rows.',
    }),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.literal('grow'),
      area: cellAreaSchema,
      headers: z.number().int().nonnegative(),
      rows: z.array(z.number().int().positive()).min(1).max(1_048_576),
    })
    .strict(),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.enum(['merge-cells', 'unmerge-cells']),
      range: cellAreaSchema,
    })
    .strict(),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.enum(['set-row-size', 'set-col-size']),
      start: z.number().int().nonnegative().max(1_048_575),
      end: z.number().int().nonnegative().max(1_048_575),
      /// File units: points for rows (Excel max 409.5), character width for
      /// columns (max 255). null resets to the sheet default.
      size: z.union([z.number().positive().max(409.5), z.null()]),
      fitted: z.literal(true).optional(),
    })
    .strict()
    .refine(inOrder, 'Invalid axis span.'),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.literal('set-col-style'),
      start: z.number().int().nonnegative().max(1_048_575),
      end: z.number().int().nonnegative().max(1_048_575),
      /// Column default format (Excel select-all/full-column semantics): new
      /// cells in the span inherit it, at any row, forever.
      style: workbookStyleEditSchema,
    })
    .strict()
    .refine(inOrder, 'Invalid axis span.'),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.enum(['set-rows-hidden', 'set-cols-hidden']),
      start: z.number().int().nonnegative().max(1_048_575),
      end: z.number().int().nonnegative().max(1_048_575),
      hidden: z.boolean(),
    })
    .strict()
    .refine(inOrder, 'Invalid axis span.'),
  z
    .object({
      sheetId: z.string().min(1),
      kind: z.enum(['set-rows-outline', 'set-cols-outline']),
      start: z.number().int().nonnegative().max(1_048_575),
      end: z.number().int().nonnegative().max(1_048_575),
      /// Absolute outline level; 0 removes the attribute. An omitted collapsed
      /// leaves the file's collapsed flag untouched.
      level: z.number().int().min(0).max(7),
      collapsed: z.boolean().optional(),
    })
    .strict()
    .refine(inOrder, 'Invalid axis span.'),
])

/// Declarative conditional-formatting snapshot for one sheet: the FULL rule
/// set in evaluation order (empty = remove all rules). Each `rule` carries
/// the Univer rule-config JSON; the gateway maps it strictly to OOXML and
/// fails the save on shapes it cannot represent. A rule that is the `same` as
/// one of the file (`file`: its place there) stays the file's, with `ranges` when
/// only those changed, as do those the grid never had (`shown`: the others).
export const workbookCfStateSchema = z
  .object({
    sheetId: z.string().min(1),
    rules: z.array(
      z.union([
        z
          .object({
            file: z.number().int().nonnegative(),
            same: z.literal(true),
            ranges: z.array(cellAreaSchema).min(1).optional(),
            bar: z
              .object({
                rule: z.record(z.string(), z.unknown()),
                changed: z.array(
                  z.enum([
                    'min',
                    'max',
                    'positiveColor',
                    'nativeColor',
                    'isGradient',
                    'isShowValue',
                  ]),
                ),
              })
              .strict()
              .optional(),
          })
          .strict(),
        z
          .object({
            ranges: z.array(cellAreaSchema).min(1),
            stopIfTrue: z.boolean(),
            rule: z.record(z.string(), z.unknown()),
            file: z.number().int().nonnegative().optional(),
            dxfId: z.number().int().nonnegative().optional(),
          })
          .strict(),
      ]),
    ),
    shown: z.array(
      z.object({ n: z.number().int(), type: z.string(), priority: z.number() }).strict(),
    ),
  })
  .strict()

/// Declarative data-validation snapshot for one sheet: the FULL rule set
/// (empty = remove all rules). Same recipe as conditional formatting — the
/// Univer rule JSON is the wire format, mapped strictly by the gateway.
export const workbookDvStateSchema = z
  .object({
    sheetId: z.string().min(1),
    rules: z.array(
      z
        .object({
          ranges: z.array(cellAreaSchema).min(1),
          rule: z.record(z.string(), z.unknown()),
        })
        .strict(),
    ),
  })
  .strict()

/// One printed header or footer: Excel's left/center/right sections, each
/// carrying field codes verbatim (&P page, &N pages, &D date, &T time,
/// &F file name, &A sheet name, && literal ampersand).
const headerFooterPartsSchema = z
  .object({
    left: z.string().max(255).optional(),
    center: z.string().max(255).optional(),
    right: z.string().max(255).optional(),
  })
  .strict()

/// Page Layout settings the user changed this session for one sheet; absent
/// fields stay verbatim in the file. Margin presets use the standard
/// normal/wide/narrow values.
const workbookPageSetupStateSchema = z
  .object({
    sheetId: z.string().min(1),
    orientation: z.enum(['portrait', 'landscape']).optional(),
    /// OOXML paper-size code (1 = Letter, 9 = A4, …).
    paperSize: z.number().int().min(1).max(118).optional(),
    scale: z.number().int().min(10).max(400).optional(),
    fitToWidth: z.number().int().min(0).max(1_000).optional(),
    fitToHeight: z.number().int().min(0).max(1_000).optional(),
    fitToPage: z.boolean().optional(),
    margins: z.enum(['normal', 'wide', 'narrow']).optional(),
    printGridlines: z.boolean().optional(),
    printHeadings: z.boolean().optional(),
    showGridlines: z.boolean().optional(),
    /// sheetView/@zoomScale, normal-view zoom percent.
    zoomScale: z.number().int().min(10).max(400).optional(),
    showFormulas: z.boolean().optional(),
    showHeadings: z.boolean().optional(),
    printArea: z.union([z.string().min(1).max(8_192), z.null()]).optional(),
    printTitles: z.union([z.string().regex(/^\d{1,7}:\d{1,7}$/), z.null()]).optional(),
    /// Frozen pane counts; both present together, 0/0 removes the pane.
    frozenRows: z.number().int().min(0).max(1_048_575).optional(),
    frozenColumns: z.number().int().min(0).max(16_383).optional(),
    /// Printed header/footer sections, or null to clear that half.
    header: z.union([headerFooterPartsSchema, z.null()]).optional(),
    footer: z.union([headerFooterPartsSchema, z.null()]).optional(),
    /// Manual page breaks (0-based index of the row/column after the break).
    /// Presence replaces the sheet's break set; [] clears all manual breaks.
    rowBreaks: z.array(z.number().int().min(1).max(1_048_575)).max(1_023).optional(),
    colBreaks: z.array(z.number().int().min(1).max(16_383)).max(1_023).optional(),
    /// Sheet tab color "#RRGGBB", or null to remove it.
    tabColor: z.union([z.string().regex(/^#[0-9A-Fa-f]{6}$/), z.null()]).optional(),
  })
  .strict()
  .refine((state) => Object.keys(state).length > 1, {
    message: 'A page-setup state needs at least one setting.',
  })

/// One hyperlink change at a cell, in final (post-operation) coordinates.
/// A '#Sheet!A1' target becomes an internal `location` anchor; anything else
/// is written as a TargetMode="External" relationship. null removes the link.
export const workbookHyperlinkEditSchema = z
  .object({
    sheetId: z.string().min(1),
    row: z.number().int().nonnegative().max(1_048_575),
    column: z.number().int().nonnegative().max(16_383),
    target: z.union([z.string().min(1).max(2083), z.null()]),
  })
  .strict()

/// Declarative per-sheet filter snapshot taken at save time. `filter: null`
/// removes the sheet's autoFilter; `visibilityRange` rows not listed in
/// `hiddenRows` are unhidden (filtered-out rows and Excel's own filter
/// behavior treat hidden state declaratively within the range).
export const workbookFilterStateSchema = z
  .object({
    sheetId: z.string().min(1),
    filter: z
      .object({
        range: cellAreaSchema,
        columns: z.array(filterColumnStateSchema),
      })
      .strict()
      .nullable(),
    hiddenRows: z.array(z.number().int().nonnegative().max(1_048_575)),
    visibilityRange: cellAreaSchema,
  })
  .strict()

/// 1-31 characters, none of \ / ? * [ ] :, no leading/trailing apostrophe.
const sheetNameSchema = z
  .string()
  .min(1)
  .max(31)
  .regex(/^[^\\/?*[\]:]+$/)
  .refine((name) => !name.startsWith("'") && !name.endsWith("'"))

export const workbookSheetOpSchema = z.union([
  z
    .object({
      kind: z.literal('rename-sheet'),
      sheetId: z.string().min(1),
      newName: sheetNameSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('add-sheet'),
      sheetId: z.string().min(1),
      name: sheetNameSchema,
    })
    .strict(),
  /// Like add-sheet, but the part is seeded by cloning sourceSheetId's part.
  z
    .object({
      kind: z.literal('duplicate-sheet'),
      sheetId: z.string().min(1),
      name: sheetNameSchema,
      sourceSheetId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal('remove-sheet'),
      sheetId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal('set-sheet-hidden'),
      sheetId: z.string().min(1),
      hidden: z.boolean(),
    })
    .strict(),
  /// Marker: only the tab order changed; the order itself rides sheetOrder.
  z.object({ kind: z.literal('reorder-sheets') }).strict(),
])

/// '': decorative.
const altTextSchema = z.string().max(2_000).optional()

/// A visual created in the editor this session; the save writes charts as new
/// chart + drawing parts, shapes as anchors on the sheet's drawing part.
export const workbookVisualAddSchema = z
  .object({
    sheetId: z.string().min(1),
    anchor: drawingAnchorSchema,
    chart: z
      .object({
        chartType: z.enum([
          'column',
          'bar',
          'line',
          'area',
          'pie',
          'scatter',
          'radar',
          'doughnut',
          'combo',
        ]),
        title: captionSchema,
        series: z
          .array(
            z
              .object({
                name: captionSchema,
                categories: z.array(chartCategorySchema).max(CHART_GRID_CELLS),
                values: z.array(z.number().finite()).max(CHART_GRID_CELLS),
                blanks: z.array(z.number().int().min(0)).optional(),
                valuesRef: z.string().max(512).optional(),
                categoriesRef: z.string().max(512).optional(),
                categoryFormat: z.string().max(255).optional(),
                color: hexColorSchema.optional(),
                plot: z.enum(['barChart', 'lineChart']).optional(),
                secondaryAxis: z.boolean().optional(),
                ...seriesStatisticsShape,
                /// Per-point fills (`c:dPt`), keyed by 0-based point index.
                pointColors: z.record(z.string().regex(/^[0-9]{1,3}$/), hexColorSchema).optional(),
                explosionPct: z.number().int().min(0).max(400).optional(),
                pointExplosions: z
                  .record(z.string().regex(/^[0-9]{1,3}$/), z.number().int().min(0).max(400))
                  .optional(),
              })
              .strict(),
          )
          .min(1)
          .max(24),
        legend: z.enum(['none', 'right', 'bottom', 'top', 'left']).optional(),
        dataLabels: z.enum(['none', 'value', 'percent', 'category-percent']).optional(),
        dataLabelPosition: z.enum(['center', 'inside-end', 'outside-end']).optional(),
        dataLabelFormat: z.string().max(64).optional(),
        axisTitles: z
          .object({
            category: captionSchema.optional(),
            value: captionSchema.optional(),
          })
          .strict()
          .optional(),
        grouping: z.enum(['clustered', 'stacked', 'percentStacked', 'standard']).optional(),
        gridlines: z.boolean().optional(),
        valueAxis: z
          .object({
            min: z.number().finite().optional(),
            max: z.number().finite().optional(),
          })
          .strict()
          .optional(),
        gapWidthPct: z.number().int().min(0).max(500).optional(),
        holeSizePct: z.number().int().min(10).max(90).optional(),
        altText: altTextSchema,
        /// the PivotTable of the sheet the chart was made from, by name
        pivotTable: z.string().optional(),
      })
      .strict()
      .optional(),
    shape: z
      .object({
        shapeType: z.enum(ADDABLE_SHAPE_TYPES),
        fillColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        text: z.string().max(CELL_TEXT_MAX).optional(),
        isTextBox: z.boolean().optional(),
        altText: altTextSchema,
      })
      .strict()
      .optional(),
    image: z
      .object({
        mediaType: z.enum(['image/png', 'image/jpeg', 'image/gif']),
        /// ~20MB decoded
        base64: z.string().min(1).max(28_000_000),
        altText: altTextSchema,
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (visual) =>
      [visual.chart, visual.shape, visual.image].filter((kind) => kind !== undefined).length === 1,
    { message: 'A visual addition carries exactly one of chart, shape, or image.' },
  )

/// Declarative note snapshot: the sheet's full comment set after the edit
/// (empty list removes all comments).
export const workbookNoteStateSchema = z
  .object({
    sheetId: z.string().min(1),
    notes: z.array(
      z
        .object({
          row: z.number().int().nonnegative().max(1_048_575),
          column: z.number().int().nonnegative().max(16_383),
          author: z.string().max(255),
          text: z.string().max(CELL_TEXT_MAX),
          /// written in this session, not a note of the file with other words
          picture: z.null().optional(),
        })
        .strict(),
    ),
  })
  .strict()

/// A table (ListObject) created in the editor this session; the save writes
/// a new xl/tables part and registers it on the worksheet. The header row is
/// always the area's first row (headerRowCount=1).
export const workbookTableAddSchema = z
  .object({
    sheetId: z.string().min(1),
    /// Table range in final (post-operation) coordinates, header row included.
    area: cellAreaSchema,
    /// Final unique table name (renderer-assigned when the AI op omits one).
    name: z.string().min(1).max(255),
    /// Header-row cell texts captured at apply time. The save reconciles them
    /// against journaled header-cell edits; blanks become Column1, Column2, …
    columnNames: z.array(z.string().max(255)).min(1).max(1_000),
    /// Built-in table style name; omitted = TableStyleMedium2.
    style: z
      .string()
      .regex(/^TableStyle(?:Light|Medium|Dark)[1-9][0-9]?$/)
      .optional(),
    bandedRows: z.boolean(),
  })
  .strict()

/// A PivotTable created in the editor this session. The aggregated grid is
/// already baked into cells (as ordinary cell edits); the save additionally
/// writes native pivot parts (cache with refreshOnLoad + table definition)
/// so Excel turns the baked grid into a live pivot on open.
export const workbookPivotAddSchema = z
  .object({
    /// Sheet that receives the pivot output.
    sheetId: z.string().min(1),
    sourceSheetId: z.string().min(1),
    /// Source data range, header row included (final coordinates).
    sourceArea: cellAreaSchema,
    /// The table it reads instead, where that stands now; the save finds it by the area.
    sourceTable: z.string().optional(),
    /// Baked output area, headers and grand totals included.
    location: cellAreaSchema,
    name: z.string().min(1).max(255),
    /// All source field headers, in source-column order (cacheFields order).
    fieldNames: z.array(captionSchema.min(1)).min(1).max(200),
    /// Indices into fieldNames for the row dimension levels (outer → inner).
    rowFieldIndices: z.array(z.number().int().nonnegative()).min(1).max(8),
    columnFieldIndex: z.number().int().nonnegative().optional(),
    /// Indices into fieldNames for page (report-filter) fields.
    pageFieldIndices: z.array(z.number().int().nonnegative()).max(4).optional(),
    /// The number format of each field's members, when they have one.
    fieldFormats: z.array(z.string().nullable()).max(200).optional(),
    /// Their member lists (parallel), and the selected member per field (null = all). Items
    /// are cells' whole values here and below: the cache's records find them by their value.
    pageLevelItems: z.array(z.array(pivotMemberSchema)).max(4).optional(),
    pageItems: z.array(z.number().int().nonnegative().nullable()).max(4).optional(),
    sourceColumns: z.array(z.number().int().nonnegative().nullable()).max(200).optional(),
    /// Distinct row/column items in baked order.
    rowItems: z.array(pivotMemberSchema).min(1),
    /// Deduplicated member lists per row level (required for multi-level rows;
    /// omissible for single level = [rowItems]).
    rowLevelItems: z.array(z.array(pivotMemberSchema)).max(8).optional(),
    /// Row-by-row layout of the output data rows (required for multi-level rows):
    /// data rows' members cover all levels; default (subtotal) rows only hold the
    /// fixed prefix levels.
    rowLines: z
      .array(
        z
          .object({
            t: z.enum(['data', 'default']),
            members: z.array(z.number().int().nonnegative()).min(1).max(8),
          })
          .strict(),
      )
      .optional(),
    columnItems: z.array(pivotMemberSchema).max(1_000).optional(),
    /// Multi-level columns: column dimension field indices (outer → inner). Takes
    /// precedence over columnFieldIndex when provided.
    columnFieldIndices: z.array(z.number().int().nonnegative()).min(1).max(8).optional(),
    /// Deduplicated member lists per column level (required with ≥2 column levels,
    /// symmetric with rowLevelItems).
    colLevelItems: z.array(z.array(pivotMemberSchema).max(1_000)).max(8).optional(),
    /// Column-by-column layout of the output data columns (excluding the trailing
    /// grand-total column; required with ≥2 column levels): data columns' members
    /// cover all levels; default (subtotal) columns only hold the fixed prefix
    /// levels.
    colLines: z
      .array(
        z
          .object({
            t: z.enum(['data', 'default']),
            members: z.array(z.number().int().nonnegative()).min(1).max(8),
          })
          .strict(),
      )
      .max(1_000)
      .optional(),
    /// Value/label filters: applied to row/column dimension fields, at most one
    /// per field.
    filters: z
      .array(
        z.discriminatedUnion('kind', [
          z
            .object({
              kind: z.literal('label'),
              field: z.number().int().nonnegative(),
              op: z.enum(['equal', 'contains', 'beginsWith']),
              value: captionSchema,
            })
            .strict(),
          z
            .object({
              kind: z.literal('value'),
              field: z.number().int().nonnegative(),
              /// The data field it measures (values array index).
              dataField: z.number().int().nonnegative(),
              op: z.enum(['top', 'greaterThan', 'between']),
              count: z.number().int().min(1).max(10_000).optional(),
              from: z.number().finite().optional(),
              to: z.number().finite().optional(),
            })
            .strict(),
        ]),
      )
      .max(16)
      .optional(),
    /// Filter-hidden member indices per row/column level (matching level items
    /// order).
    rowHiddenItems: z.array(z.array(z.number().int().nonnegative())).max(8).optional(),
    colHiddenItems: z.array(z.array(z.number().int().nonnegative()).max(1_000)).max(8).optional(),
    /// Grouping rules for dimension fields (dates by year/quarter/month, numbers by
    /// fixed-step intervals).
    groupings: z
      .array(
        z.discriminatedUnion('kind', [
          z
            .object({
              kind: z.literal('date'),
              fieldIndex: z.number().int().nonnegative(),
              dateUnit: z.enum(['year', 'quarter', 'month']),
              date1904: z.boolean().optional(),
            })
            .strict(),
          z
            .object({
              kind: z.literal('range'),
              fieldIndex: z.number().int().nonnegative(),
              rangeStep: z.number().positive().finite(),
              rangeStart: z.number().finite().optional(),
            })
            .strict(),
        ]),
      )
      .max(8)
      .optional(),
    values: z
      .array(
        z
          .object({
            /// Source field index; -1 for calculated fields (formula present).
            fieldIndex: z.number().int().min(-1),
            agg: z.enum(PIVOT_AGGREGATIONS),
            /// Optional Excel number format string, e.g. "#,##0.00"
            numFmt: z.string().min(1).max(255).optional(),
            /// "Show values as" mode; absent = plain aggregate value.
            showDataAs: savedShowDataAs.optional(),
            /// Its base field (an index into fieldNames, on rows or columns) and base item
            /// (an index into that field's member list), for the modes that have them.
            baseFieldIndex: z.number().int().nonnegative().max(199).optional(),
            baseItemIndex: z.number().int().nonnegative().optional(),
            /// Custom data-field caption; absent = "Sum of <field>".
            name: captionSchema.min(1).optional(),
            /// Calculated field: formula (referencing source field names) plus the new
            /// field name; agg is fixed to sum.
            formula: z.string().min(1).max(1_024).optional(),
            calcName: z.string().min(1).max(255).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(8),
  })
  .strict()

const pivotLinesSchema = z
  .array(
    z
      .object({
        t: z.string(),
        members: z.array(z.number().int().nullable()).readonly(),
        depth: z.number().int(),
        dataField: z.number().int(),
      })
      .strict(),
  )
  .readonly()
const pivotRefreshLayoutSchema = z
  .object({
    members: z
      .array(
        z
          .object({
            field: z.number().int().nonnegative(),
            items: z.array(pivotMemberSchema).readonly(),
            shown: z
              .array(z.object({ x: z.number().int().nullable(), hidden: z.boolean() }).strict())
              .readonly(),
            item: z.number().int().nullable(),
            dates: z.boolean(),
          })
          .strict(),
      )
      .readonly(),
    rowLines: pivotLinesSchema,
    colLines: pivotLinesSchema,
  })
  .strict()

/// A pivot part's path; some producers store it at the package root.
const pivotPartSchema = z.string().regex(/^[A-Za-z0-9._/-]+\.xml$/i)

/// Holds the shapes and Excel's own limits, no counts: it is the app's own data for its own
/// worker, and a count refused here would leave the person unable to save (spreadsheet.md, Limits).
export const workbookSaveRequestSchema = z
  .object({
    sessionId: z.string().uuid(),
    mode: z.enum(['save', 'save-as']),
    /// The first phase of a two-phase save: open its output as a session of its
    /// own, so the second phase can apply to it.
    reopen: z.boolean().optional(),
    edits: z.array(workbookCellEditSchema),
    bulkConstantFills: z.array(workbookBulkConstantFillSchema).optional(),
    /// Areas of formulas that keep the file's value, as the save leaves them; an
    /// area may hold cells of their arrays too.
    heldCells: z.array(cellAreaSchema.extend({ sheetId: z.string().min(1) })).optional(),
    structuralOps: z.array(workbookStructuralOpSchema),
    chartEdits: z.array(workbookChartEditSchema),
    visualEdits: z.array(workbookVisualEditSchema),
    visualAdditions: z.array(workbookVisualAddSchema),
    tableAdditions: z.array(workbookTableAddSchema),
    tableGrowth: z
      .array(
        workbookTableAddSchema.pick({ sheetId: true, name: true }).extend({
          appendRows: z.number().int().nonnegative(),
          appendColumns: z.array(z.string()),
        }),
      )
      .optional(),
    pivotAdditions: z.array(workbookPivotAddSchema),
    pivotRemovals: z
      .array(z.object({ sheetId: z.string().min(1), name: z.string().min(1) }).strict())
      .optional(),
    sheetOps: z.array(workbookSheetOpSchema),
    /// Final tab order (Univer sheet ids); required with any sheet op.
    sheetOrder: z.array(z.string().min(1)),
    filterStates: z.array(workbookFilterStateSchema),
    hyperlinkEdits: z.array(workbookHyperlinkEditSchema),
    cfStates: z.array(workbookCfStateSchema),
    dvStates: z.array(workbookDvStateSchema),
    pageSetupStates: z.array(workbookPageSetupStateSchema),
    noteStates: z.array(workbookNoteStateSchema),
    /// pivotCacheDefinition paths to flag refreshOnLoad (recomputed pivots).
    pivotCacheRefreshPaths: z.array(pivotPartSchema),
    /// Pivot output-area expansion after layout growth: on save, the
    /// pivotTableDefinition's location ref is widened to newOutputRef (conflict
    /// checks fail closed in the gateway). When relayout (an A3 layout edit) is
    /// present, the whole definition/cacheDefinition is regenerated from the new
    /// layout (original name/cacheId/records rel kept; records are emptied and
    /// rebuilt via refreshOnLoad); its name is a placeholder — the saver uses the
    /// original name from the file.
    pivotRefreshUpdates: z.array(
      z
        .object({
          path: pivotPartSchema,
          cachePath: pivotPartSchema,
          sheetId: z.string().min(1),
          newOutputRef: z.string().min(3).max(64),
          layout: pivotRefreshLayoutSchema.optional(),
          relayout: workbookPivotAddSchema.optional(),
        })
        .strict(),
    ),
    /// Desired worksheet-protection state per sheet (no password support);
    /// without `allow` the sheet keeps the permissions it has.
    sheetProtections: z.array(
      z
        .object({
          sheetId: z.string().min(1),
          protected: z.boolean(),
          allow: z.record(z.string(), z.boolean().optional()).optional(),
        })
        .strict(),
    ),
    /// x14 sparkline groups created this session (defaulted so older callers
    /// keep working).
    sparklineAdditions: z
      .array(
        z
          .object({
            sheetId: z.string().min(1),
            type: z.enum(['line', 'column', 'stacked']),
            color: hexColorSchema.optional(),
            cells: z
              .array(
                z
                  .object({
                    cell: z.string().regex(/^[A-Z]{1,3}[1-9][0-9]{0,6}$/),
                    /// Sheet-qualified source range, e.g. `Sheet1!A2:F2`.
                    sourceRef: z.string().min(1).max(512),
                  })
                  .strict(),
              )
              .min(1),
          })
          .strict(),
      )
      .default([]),
    /// Declarative defined-names snapshot (null = untouched). `preserveNames`
    /// lists file names the editor could not model — they stay verbatim, as do
    /// _xlnm.* built-ins and hidden names.
    definedNamesState: z
      .object({
        names: z.array(
          z
            .object({
              name: z.string().min(1).max(255),
              formula: z.string().min(1).max(8_192),
              sheetIndex: z.number().int().nonnegative().optional(),
            })
            .strict(),
        ),
        preserveNames: z.array(
          z
            .object({
              name: z.string().min(1).max(255),
              sheetIndex: z.number().int().nonnegative().optional(),
            })
            .strict(),
        ),
      })
      .strict()
      .nullable(),
    /// Document theme change (null = untouched): rewrites theme1.xml's
    /// clrScheme and/or fontScheme. Colors are #RRGGBB in theme index order.
    themeState: z
      .object({
        colors: z
          .object({
            name: z.string().min(1).max(64),
            values: z.array(hexColorSchema).length(12),
          })
          .strict()
          .optional(),
        fonts: z
          .object({
            name: z.string().min(1).max(64),
            major: z.string().min(1).max(128),
            minor: z.string().min(1).max(128),
          })
          .strict()
          .optional(),
      })
      .strict()
      .nullable()
      .default(null),
    /// Desired workbook structure protection (null = untouched, no password).
    workbookProtectionState: z
      .object({ lockStructure: z.boolean() })
      .strict()
      .nullable()
      .default(null),
    /// Full allow-edit-range snapshots for sheets whose set changed.
    protectedRangeStates: z
      .array(
        z
          .object({
            sheetId: z.string().min(1),
            ranges: z.array(
              z
                .object({
                  name: z.string().min(1).max(255),
                  sqref: z.string().min(1).max(1_024),
                })
                .strict(),
            ),
          })
          .strict(),
      )
      .default([]),
  })
  .strict()
  .refine(
    (request) =>
      // An explicit Save As is valid even with nothing to apply.
      request.mode === 'save-as' ||
      request.edits.length > 0 ||
      (request.bulkConstantFills?.length ?? 0) > 0 ||
      request.structuralOps.length > 0 ||
      request.chartEdits.length > 0 ||
      request.visualEdits.length > 0 ||
      request.sheetOps.length > 0 ||
      request.filterStates.length > 0 ||
      request.hyperlinkEdits.length > 0 ||
      request.cfStates.length > 0 ||
      request.dvStates.length > 0 ||
      request.pageSetupStates.length > 0 ||
      request.noteStates.length > 0 ||
      request.pivotCacheRefreshPaths.length > 0 ||
      request.pivotRefreshUpdates.length > 0 ||
      request.sheetProtections.length > 0 ||
      request.definedNamesState !== null ||
      request.themeState !== null ||
      request.workbookProtectionState !== null ||
      request.protectedRangeStates.length > 0 ||
      request.visualAdditions.length > 0 ||
      request.tableAdditions.length > 0 ||
      request.pivotAdditions.length > 0 ||
      (request.pivotRemovals?.length ?? 0) > 0 ||
      request.sparklineAdditions.length > 0,
    { message: 'A save needs at least one edit.' },
  )
  .refine((request) => request.sheetOps.length === 0 || request.sheetOrder.length > 0, {
    message: 'Sheet operations need the final sheet order.',
  })
