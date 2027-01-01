// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The opened workbook as it crosses the bridge (desktop-api.ts). */
import { z } from 'zod'
import { seriesStatisticsShape } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import {
  drawingAnchorSchema,
  gradientFillSchema,
} from '@gladoffice/xlsx-gateway/shared/edit-schemas'

export const MAX_RANGE_CELLS = 100_000
export const cellScalarSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()])
export const cellAreaSchema = z
  .object({
    startRow: z.number().int().nonnegative(),
    startColumn: z.number().int().nonnegative(),
    endRow: z.number().int().nonnegative(),
    endColumn: z.number().int().nonnegative(),
  })
  .strict()
const sheetThreadReplySchema = z
  .object({
    id: z.string().max(64),
    personId: z.string().max(64),
    author: z.string().max(255),
    dT: z.string().max(40),
    text: z.string().max(32_767),
  })
  .strict()

/// Threaded (modern) comment identity; the root text is the note's `text`.
const sheetThreadSchema = z
  .object({
    id: z.string().max(64),
    personId: z.string().max(64),
    author: z.string().max(255),
    dT: z.string().max(40),
    done: z.boolean(),
    replies: z.array(sheetThreadReplySchema).max(500),
  })
  .strict()

const sheetProtectionAllowSchema = z
  .object({
    selectLockedCells: z.boolean(),
    selectUnlockedCells: z.boolean(),
    formatCells: z.boolean(),
    formatColumns: z.boolean(),
    formatRows: z.boolean(),
    insertColumns: z.boolean(),
    insertRows: z.boolean(),
    insertHyperlinks: z.boolean(),
    deleteColumns: z.boolean(),
    deleteRows: z.boolean(),
    sort: z.boolean(),
    autoFilter: z.boolean(),
    pivotTables: z.boolean(),
    objects: z.boolean(),
    scenarios: z.boolean(),
  })
  .strict()
const sheetPasswordHashSchema = z.union([
  z.object({ legacy: z.string().min(1).max(8) }).strict(),
  z
    .object({
      algorithmName: z.string().min(1).max(32),
      hashValue: z.string().max(1024),
      saltValue: z.string().max(1024),
      spinCount: z.number().int().nonnegative(),
    })
    .strict(),
])
/// null = no <sheetProtection> element in the worksheet.
export const sheetProtectionSchema = z
  .object({
    protected: z.boolean(),
    hasPassword: z.boolean(),
    allow: sheetProtectionAllowSchema.optional(),
    password: sheetPasswordHashSchema.optional(),
  })
  .strict()
  .nullable()
/// Allow-edit ranges (<protectedRanges>).
export const protectedRangesSchema = z
  .array(
    z
      .object({
        name: z.string().min(1),
        sqref: z.string().min(1),
        hasPassword: z.boolean(),
      })
      .strict(),
  )
  .max(1_024)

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
    /// What the file's <filterColumn> says when the grid has no form for it.
    file: z.string().optional(),
    /// Filter values are cell texts, so they share the cell's 32,767 cap.
    values: z.array(z.string().max(32_767)).optional(),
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
      column.file !== undefined ||
      column.values !== undefined ||
      column.blank !== undefined ||
      column.customs !== undefined,
    { message: 'A filter column needs values, a blank flag, or custom criteria.' },
  )

const worksheetMetadataSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    /// A chart sheet: one chart and no cells, so the grid refuses cell edits.
    chartSheet: z.boolean().default(false),
    rowCount: z.number().int().positive(),
    lastRow: z.number().int().positive().optional(),
    gridRows: z.number().int().positive().optional(),
    columnCount: z.number().int().positive(),
    /// Uncompressed worksheet XML size reported by the sidecar. Optional for
    /// compatibility with an older sidecar binary.
    sourceXmlBytes: z.number().int().nonnegative().optional(),
    /// Cells the sheet stores, those of them with a value, and the last row and
    /// column these reach. Absent once the engine has counted enough cells.
    storedCellCount: z.number().int().nonnegative().optional(),
    valueCellCount: z.number().int().nonnegative().optional(),
    valueRowCount: z.number().int().nonnegative().optional(),
    valueColumnCount: z.number().int().nonnegative().optional(),
    protection: z
      .object({ sheetProtection: sheetProtectionSchema, protectedRanges: protectedRangesSchema })
      .strict()
      .optional(),
    columnWidths: z.array(
      z
        .object({
          startColumn: z.number().int().nonnegative(),
          endColumn: z.number().int().nonnegative(),
          width: z.number().nonnegative().optional(),
          fitted: z.boolean().optional(),
          hidden: z.boolean(),
          outlineLevel: z.number().int().min(1).max(7).optional(),
          collapsed: z.boolean().optional(),
          styleIndex: z.number().int().positive().optional(),
        })
        .strict(),
    ),
    // 0 is legal in the file (sheetFormatPr on all-hidden sheets) and means
    // "no default"; the engine normalizes it to null, but a stray 0 must not
    // reject the whole workbook — the preload maps it back to null.
    defaultRowHeight: z.number().nonnegative().nullable(),
    /// sheetFormatPr/@customHeight — the default row height is user-fixed, so
    /// wrap rows without their own ht are NOT auto-fit on open. Optional for
    /// compatibility with an older sidecar binary.
    defaultRowHeightFixed: z.boolean().optional(),
    /// Rows a sheet with zeroHeight hides by not naming them, to the sheet's last row.
    hiddenRowRuns: z
      .array(
        z
          .object({
            startRow: z.number().int().nonnegative(),
            endRow: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .optional(),
    defaultColumnWidth: z.number().nonnegative().nullable(),
    /// sheetFormatPr/@baseColWidth — the built-in default column width is
    /// derived from this (default 8) when defaultColWidth is absent.
    /// Optional for compatibility with an older sidecar binary.
    baseColumnWidth: z.number().nonnegative().nullable().optional(),
    freeze: z
      .object({
        frozenColumns: z.number().int().nonnegative(),
        frozenRows: z.number().int().nonnegative(),
      })
      .strict()
      .nullable(),
    hidden: z.boolean(),
    /// state="veryHidden": only VBA can unhide it in Excel.
    veryHidden: z.boolean().optional(),
    tabColor: z.string().nullable(),
    showGridLines: z.boolean(),
    /// sheetView/@showFormulas — the sheet opens in formula view.
    showFormulas: z.boolean().optional(),
    showZeros: z.boolean().optional(),
    /// sheetView/@showRowColHeaders — false hides the heading strips.
    showRowColHeaders: z.boolean().optional(),
    /// sheetView/@rightToLeft — the grid is mirrored (column A at the right).
    rightToLeft: z.boolean().optional(),
    /// Saved normal-view zoom percent (10-400); omitted at the 100% default.
    zoomScale: z.number().int().min(10).max(400).optional(),
    /// The active cell and the top left cell of the view, left out at A1.
    savedView: z
      .object({
        row: z.number().int().nonnegative(),
        column: z.number().int().nonnegative(),
        topRow: z.number().int().nonnegative(),
        topColumn: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
    /// sheetFormatPr/@outlineLevelRow|Col — outline depth before rows stream in.
    outlineLevelRow: z.number().int().min(1).max(7).optional(),
    outlineLevelCol: z.number().int().min(1).max(7).optional(),
    /// sheetPr/outlinePr summaryBelow / summaryRight; omitted at the default (true).
    outlineSummaryBelow: z.literal(false).optional(),
    outlineSummaryRight: z.literal(false).optional(),
    tables: z.array(
      z
        .object({
          range: cellAreaSchema,
          headerRowCount: z.number().int().nonnegative(),
          showRowStripes: z.boolean(),
          showColumnStripes: z.boolean(),
          /// autoFilter has live criteria: Excel re-ranks row stripes by
          /// visible order while a filter hides rows.
          filterActive: z.boolean().optional(),
          filterColumns: z.array(filterColumnStateSchema).max(1_000).optional(),
          autoFilterXml: z.string().optional(),
          /// table/@displayName (falling back to @name) — the structured-reference token.
          name: z.string().optional(),
          /// tableColumn/@name in column order, for the formula engine's titleMap.
          columns: z.array(z.string()).optional(),
          /// Places in `columns` of those with a calculatedColumnFormula.
          calculatedColumns: z.array(z.number().int().nonnegative()).optional(),
          styleName: z.string().optional(),
          headerFill: z.string().optional(),
          headerFontColor: z.string().optional(),
          stripeFill: z.string().optional(),
          secondRowStripeFill: z.string().optional(),
          columnStripeFill: z.string().optional(),
          secondColumnStripeFill: z.string().optional(),
          wholeTableFill: z.string().optional(),
          firstColumnFill: z.string().optional(),
          lastColumnFill: z.string().optional(),
          totalRowFill: z.string().optional(),
          totalRowFontColor: z.string().optional(),
          /// Rule Excel draws across the top of the totals band.
          totalRowBorderColor: z.string().optional(),
          totalRowBorderStyle: z.string().optional(),
          /// Data-band text color (Dark families paint white on the solid body).
          bodyFontColor: z.string().optional(),
          firstHeaderCellFontColor: z.string().optional(),
          /// table/@totalsRowCount — bottom rows styled as the totals band.
          totalsRowCount: z.number().int().nonnegative().optional(),
          /// Style frame color (outline + header rule) for border-drawn families.
          borderColor: z.string().optional(),
          /// Custom-style wholeTable borders: outline + inner grid + header rule.
          wholeTableBorderColor: z.string().optional(),
          wholeTableBorderStyle: z.string().optional(),
          innerHorizontalBorderColor: z.string().optional(),
          innerHorizontalBorderStyle: z.string().optional(),
          innerVerticalBorderColor: z.string().optional(),
          innerVerticalBorderStyle: z.string().optional(),
          headerBottomBorderColor: z.string().optional(),
          headerBottomBorderStyle: z.string().optional(),
        })
        .strict(),
    ),
    comments: z.array(
      z
        .object({
          row: z.number().int().nonnegative(),
          column: z.number().int().nonnegative(),
          author: z.string(),
          text: z.string(),
          thread: sheetThreadSchema.extend({ text: z.string() }).optional(),
          /// The picture the note's shape shows, a readWorkbookMedia key.
          image: z.object({ id: z.string() }).strict().optional(),
        })
        .strict(),
    ),
    /// PivotTable output areas; the renderer blocks edits inside them.
    pivotRanges: z.array(cellAreaSchema).max(1_000),
    /// Part paths for on-demand pivot definition reads (refresh support).
    /// Defaulted so a stale sidecar binary degrades to "no refresh" gracefully.
    pivotTables: z
      .array(
        z
          .object({
            path: z.string().min(1),
            cachePath: z.string().min(1).nullable(),
            outputRef: z.string().min(1),
            /// Not from the engine: known once the definition is read.
            name: z.string().optional(),
            /// Pivot style bands resolved sidecar-side from pivotTableStyleInfo
            /// (Excel keeps pivot styling out of cell xfs). Each band carries
            /// fill / font color / bold; an absent value inherits the band
            /// below it. Precedence, lowest first: wholeTable, row stripes,
            /// column stripes, firstColumn, subheading / subtotal, header
            /// (+ firstHeaderCell), totalRow.
            headerFill: z.string().optional(),
            headerFontColor: z.string().optional(),
            headerBold: z.boolean().optional(),
            /// Top-left cell of the output area, above the header band.
            firstHeaderCellFontColor: z.string().optional(),
            firstHeaderCellBold: z.boolean().optional(),
            wholeTableFill: z.string().optional(),
            wholeTableFontColor: z.string().optional(),
            /// Row stripes: even offsets from firstDataRow take stripeFill,
            /// odd ones secondRowStripeFill (only sent with showRowStripes).
            stripeFill: z.string().optional(),
            secondRowStripeFill: z.string().optional(),
            /// Column stripes over the data columns from firstDataCol (only
            /// sent with showColStripes); they skip the header rows.
            columnStripeFill: z.string().optional(),
            secondColumnStripeFill: z.string().optional(),
            /// Row-label columns left of firstDataCol (Excel "Row Headers").
            firstColumnFill: z.string().optional(),
            firstColumnBold: z.boolean().optional(),
            /// Level-1 row subheadings (rowKinds 's').
            subheadingFill: z.string().optional(),
            subheadingFontColor: z.string().optional(),
            subheadingBold: z.boolean().optional(),
            /// Deeper row subheadings (rowKinds 'S').
            subheading2Fill: z.string().optional(),
            subheading2FontColor: z.string().optional(),
            subheading2Bold: z.boolean().optional(),
            /// Subtotal rows (rowKinds 't').
            subtotalFill: z.string().optional(),
            subtotalFontColor: z.string().optional(),
            subtotalBold: z.boolean().optional(),
            /// Grand-total row (rowKinds 'g').
            totalRowFill: z.string().optional(),
            totalRowFontColor: z.string().optional(),
            totalRowBold: z.boolean().optional(),
            /// A named pivotTableStyleInfo: band rows bold even with no fills.
            styled: z.boolean().optional(),
            firstDataRow: z.number().int().nonnegative().optional(),
            firstDataCol: z.number().int().nonnegative().optional(),
            rowGrandTotals: z.boolean().optional(),
            /// One char per output row from firstDataRow down: d data, s/S
            /// subheading level 1/deeper, t subtotal, g grand total, b blank.
            rowKinds: z
              .string()
              .regex(/^[dsStgb]*$/)
              .max(1_048_576)
              .optional(),
          })
          .strict(),
      )
      .max(100)
      .default([]),
    /// x14 sparkline groups (in-cell line/column/win-loss minicharts).
    /// Defaulted for stale sidecar binaries, like pivotTables.
    sparklines: z
      .array(
        z
          .object({
            type: z.enum(['line', 'column', 'stacked']),
            color: z.string().optional(),
            negativeColor: z.string().optional(),
            cells: z
              .array(
                z
                  .object({
                    /// A1 address of the host cell.
                    cell: z.string().min(2),
                    /// `Sheet1!A2:C2` source range (sheet-qualified, `$` allowed).
                    sourceRef: z.string().min(1),
                  })
                  .strict(),
              )
              .max(500),
          })
          .strict(),
      )
      .max(100)
      .default([]),
    /// Saved `_xlnm.Print_Area` / `_xlnm.Print_Titles` formulas for this
    /// sheet, verbatim from workbook.xml.
    printArea: z.string().min(1).max(2_000).optional(),
    printTitles: z.string().min(1).max(2_000).optional(),
    /// A localSheetId-scoped definedName the editor models (visible, not
    /// _xlnm.*) targets this sheet; duplication is gated on it up front
    /// because the save clones only hidden and _xlnm.* scoped names onto the
    /// copy. Optional for an older sidecar binary.
    hasScopedDefinedNames: z.boolean().optional(),
    /// In-cell rich-value pictures (Excel "place picture in cell"): the id is
    /// a media lookup key for readWorkbookMedia, like a visual id.
    /// Defaulted for stale sidecar binaries, like sparklines.
    cellImages: z
      .array(
        z
          .object({
            id: z.string().min(1),
            row: z.number().int().nonnegative(),
            column: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .max(500)
      .default([]),
  })
  .strict()
export const conditionalRuleSchema = z
  .object({
    ranges: z.array(cellAreaSchema),
    ruleType: z.string(),
    operator: z.string().optional(),
    formulas: z.array(z.string()),
    text: z.string().optional(),
    dxfIndex: z.number().int().nonnegative().optional(),
    priority: z.number().int(),
    /// cfRule/@stopIfTrue; optional so an older sidecar build stays parseable.
    stopIfTrue: z.boolean().optional(),
    rank: z.number().int().nonnegative().optional(),
    percent: z.boolean(),
    bottom: z.boolean(),
    aboveAverage: z.boolean().optional(),
    equalAverage: z.boolean().optional(),
    stdDev: z.number().int().nonnegative().optional(),
    cfvos: z.array(
      z
        .object({
          kind: z.string(),
          value: z.string().optional(),
          gte: z.boolean().optional(),
        })
        .strict(),
    ),
    colors: z.array(z.string()),
    iconSetName: z.string().optional(),
    iconReverse: z.boolean(),
    showValue: z.boolean(),
    /// x14:dataBar negativeFillColor merged from the worksheet extLst.
    negativeColor: z.string().optional(),
    /// x14:dataBar/@negativeBarColorSameAsPositive; absent means no x14 twin.
    negativeSameAsPositive: z.boolean().optional(),
    /// x14:dataBar/@gradient; absent means the ECMA default (gradient fill).
    gradient: z.boolean().optional(),
    /// x14:dataBar/@axisPosition; absent means automatic (or no x14 twin).
    axisPosition: z.enum(['automatic', 'middle', 'none']).optional(),
    /// x14:dataBar/axisColor as #RRGGBB (kept for the save side and future
    /// renderers; Univer's bar painter has no axis line).
    axisColor: z.string().optional(),
    /// Effective bar extents (% of the cell width): 2006 minLength/maxLength
    /// (defaults 10/90) or the x14 twin's (defaults 0/100). Only dataBar
    /// rules carry them; an older sidecar omits them.
    minLength: z.number().int().min(0).max(100).optional(),
    maxLength: z.number().int().min(0).max(100).optional(),
    /// The style of a rule of the extension list, which has it beside it.
    get dxf() {
      return cellStyleSchema.optional()
    },
    /// The icons of a set somebody put together, the lowest first.
    icons: z
      .array(z.object({ set: z.string(), id: z.number().int().nonnegative() }).strict())
      .optional(),
  })
  .strict()
const borderEdgeSchema = z
  .object({
    style: z.string().min(1),
    color: z.string().optional(),
  })
  .strict()
export const cellStyleSchema = z
  .object({
    fontFamily: z.string().optional(),
    fontSize: z.number().positive().optional(),
    bold: z.boolean(),
    italic: z.boolean(),
    underline: z.boolean(),
    underlineStyle: z.enum(['double', 'singleAccounting', 'doubleAccounting']).optional(),
    vertAlign: z.enum(['subscript', 'superscript']).optional(),
    strikethrough: z.boolean(),
    wrapText: z.boolean(),
    /// alignment/@shrinkToFit; omitted by the sidecar when false.
    shrinkToFit: z.boolean().optional(),
    /// alignment/@justifyLastLine (Excel's "Justify distributed"); omitted when false.
    justifyLastLine: z.boolean().optional(),
    fontColor: z.string().optional(),
    fillColor: z.string().optional(),
    /// The gradient fillColor is the middle of.
    fillGradient: gradientFillSchema.shape.gradient.optional(),
    /// Theme provenance (palette slot + tint) for theme-resolved colors, so
    /// the renderer can re-resolve them when the document theme changes.
    fontColorTheme: z.number().int().nonnegative().optional(),
    fontColorTint: z.number().min(-1).max(1).optional(),
    fillColorTheme: z.number().int().nonnegative().optional(),
    fillColorTint: z.number().min(-1).max(1).optional(),
    /// font/scheme: the family follows the theme's major/minor font.
    fontScheme: z.enum(['major', 'minor']).optional(),
    horizontalAlignment: z.string().optional(),
    verticalAlignment: z.string().optional(),
    /// OOXML alignment indent steps read from the xf; absent when 0.
    indent: z.number().int().nonnegative().optional(),
    /// alignment/@textRotation: 1-90 ccw, 91-180 encodes cw, 255 stacked.
    textRotation: z.number().int().min(1).max(255).optional(),
    numberFormat: z.string().optional(),
    borderTop: borderEdgeSchema.optional(),
    borderBottom: borderEdgeSchema.optional(),
    borderLeft: borderEdgeSchema.optional(),
    borderRight: borderEdgeSchema.optional(),
    borderDiagonal: borderEdgeSchema.optional(),
    diagonalUp: z.boolean(),
    diagonalDown: z.boolean(),
    /// protection/@locked; sent only when the xf unlocks.
    locked: z.boolean().optional(),
    /// protection/@hidden; sent only when the xf hides the formula.
    hidden: z.boolean().optional(),
  })
  .strict()
/// c:txPr//a:defRPr shorthand shared by the chart title and data labels.
const chartTextStyleSchema = z
  .object({
    size: z.number().finite().optional(),
    bold: z.boolean().optional(),
    color: z.string().optional(),
  })
  .strict()
const chartAxisInfoSchema = z
  .object({
    title: z.string().optional(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    majorUnit: z.number().finite().optional(),
    numFmt: z.string().optional(),
    majorGridlines: z.boolean(),
    /// c:delete — the axis scales series but is not drawn.
    hidden: z.boolean().default(false),
    /// c:scaling/c:orientation val="maxMin".
    reversed: z.boolean().default(false),
    /// c:axPos side the axis is drawn on.
    position: z.enum(['l', 'r', 't', 'b']).optional(),
    /// Tick label / axis title font sizes in points (c:txPr defRPr sz).
    labelSize: z.number().finite().positive().optional(),
    labelColor: z.string().optional(),
    titleSize: z.number().finite().positive().optional(),
    titleColor: z.string().optional(),
    /// c:dispUnits divisor; tick values display divided by it.
    displayUnit: z.number().finite().positive().optional(),
    /// c:dispUnitsLbl text, only when the file draws the label.
    displayUnitLabel: z.string().optional(),
  })
  .strict()

export const visualObjectSchema = z
  .object({
    id: z.string().min(1),
    sheetId: z.string().min(1),
    /// `ole`: a worksheet <oleObject> embed, read-only — rendered from its
    /// cached preview picture (mediaPath) or as an icon+caption placeholder.
    /// `slicer`: a slicer/timeline graphicFrame, read-only — drawn as a
    /// bordered frame with the caption (`text`) in place of the real control.
    kind: z.enum(['chart', 'image', 'shape', 'ole', 'slicer', 'group']),
    anchor: drawingAnchorSchema,
    chart: z
      .object({
        chartTypes: z.array(z.string()),
        seriesFixed: z.boolean().optional(),
        barDirection: z.string().optional(),
        title: z.string(),
        series: z.array(
          z
            .object({
              name: z.string(),
              /// `c:tx` cell reference when the name has no cached text; the
              /// renderer resolves it from the live cells.
              nameRef: z.string().optional(),
              categories: z.array(z.string()),
              values: z.array(z.number().finite()),
              /// Blank value-cache slots (values hold a 0 filler there);
              /// the chart-level dispBlanksAs decides how they plot.
              blanks: z.array(z.number().int().nonnegative()).optional(),
              numberFormat: z.string().optional(),
              /// numCache formatCode of the category (or scatter X) data.
              categoryFormat: z.string().optional(),
              color: z.string().optional(),
              trendline: z.string().optional(),
              /// `c:f` range references (groundwork for E5 data-range editing).
              valuesRef: z.string().optional(),
              categoriesRef: z.string().optional(),
              /// Explicit per-point fills (`c:dPt`), e.g. pie slice colors.
              pointColors: z
                .array(
                  z
                    .object({
                      index: z.number().int().nonnegative(),
                      color: z.string(),
                    })
                    .strict(),
                )
                .optional(),
              /// Pie `c:ser/c:explosion` (% of radius) and per-slice overrides.
              explosionPct: z.number().optional(),
              pointExplosions: z
                .array(
                  z
                    .object({
                      index: z.number().int().nonnegative(),
                      pct: z.number(),
                    })
                    .strict(),
                )
                .optional(),
              /// spPr/a:ln color; "none" for an explicit noFill line.
              lineColor: z.string().optional(),
              /// spPr/a:ln/@w in CSS px (EMU / 12700 pt · 96/72).
              lineWidth: z.number().finite().optional(),
              smooth: z.boolean().optional(),
              /// c:marker symbol — "none" hides scatter/line markers.
              marker: z.string().optional(),
              /// Parent plot group (barChart, lineChart, ...) of the series.
              plot: z.string().optional(),
              secondaryAxis: z.boolean().optional(),
              ...seriesStatisticsShape,
              /// A bubble chart's sizes, `scale` in percent of Excel's usual size.
              bubbles: z
                .object({
                  sizes: z.array(z.number().finite()),
                  sizesRef: z.string().optional(),
                  scale: z.number().finite(),
                  byWidth: z.boolean(),
                })
                .strict()
                .optional(),
              /// c:hiLowLines and c:upDownBars of the series' line or stock plot, and which plot.
              rangeMarks: z
                .object({ highLow: z.boolean(), upDown: z.boolean(), plot: z.number().int() })
                .strict()
                .optional(),
              /// The file has the series on `secondaryYAxis`; `secondaryAxis` is an edit's wish.
              onSecondaryAxis: z.boolean().optional(),
              /// Label mode the series resolves to: its own `c:dLbls`, else
              /// the plot element's.
              dataLabels: z
                .enum(['none', 'value', 'percent', 'category-percent', 'category-value-percent'])
                .optional(),
              /// Per-point `c:dLbl`: value shown, plus the manualLayout
              /// offset from the default anchor (fractions of the chart).
              pointLabels: z
                .array(
                  z
                    .object({
                      index: z.number().int().nonnegative(),
                      /// Absent: the series label mode applies to this point.
                      showVal: z.boolean().optional(),
                      offsetX: z.number().finite().optional(),
                      offsetY: z.number().finite().optional(),
                    })
                    .strict(),
                )
                .optional(),
              /// First outer multiLvlStrCache level; start/end index the
              /// compacted `categories` (end exclusive).
              categoryGroups: z
                .array(
                  z
                    .object({
                      label: z.string(),
                      start: z.number().int().nonnegative(),
                      end: z.number().int().nonnegative(),
                    })
                    .strict(),
                )
                .optional(),
            })
            .strict(),
        ),
        /// Parsed from the chart part by the sidecar; session edits overlay the
        /// same fields so the on-screen chart previews the pending save.
        legend: z.enum(['none', 'right', 'bottom', 'top', 'left']).optional(),
        axisTitles: z
          .object({
            category: z.string().nullable().optional(),
            value: z.string().nullable().optional(),
          })
          .strict()
          .optional(),
        /// 'category-value-percent' is read-only (parsed from files that show
        /// all three); edits write the four writable modes.
        dataLabels: z
          .enum(['none', 'value', 'percent', 'category-percent', 'category-value-percent'])
          .optional(),
        /// `c:dLblPos` and `c:numFmt` on the plot-level data labels.
        dataLabelPosition: z.enum(['center', 'inside-end', 'outside-end']).optional(),
        dataLabelFormat: z.string().optional(),
        /// bar/line/area `c:grouping`; absent for pie/scatter and older parts.
        grouping: z.enum(['clustered', 'stacked', 'percentStacked', 'standard']).optional(),
        /// Value-axis major gridlines; absent on pie/doughnut.
        gridlines: z.boolean().optional(),
        /// Explicit value-axis bounds (`c:scaling`); absent keys mean auto.
        valueAxis: z
          .object({
            min: z.number().finite().optional(),
            max: z.number().finite().optional(),
          })
          .strict()
          .optional(),
        /// `c:numFmt` on the category/date axis; wins over the series-level
        /// categoryFormat.
        categoryAxisFormat: z.string().optional(),
        gapWidthPct: z.number().optional(),
        holeSizePct: z.number().optional(),
        /// of a new chart alone: the PivotTable it was made from, by name
        pivotTable: z.string().optional(),
        /// of a chart in the file: its PivotTable, Sheet!Name
        pivotSource: z.string().optional(),
        /// Per-side axes (b/t → x, l/r → y): titles, explicit scale, numFmt.
        xAxis: chartAxisInfoSchema.optional(),
        yAxis: chartAxisInfoSchema.optional(),
        /// Second left/right value axis (combo charts).
        secondaryYAxis: chartAxisInfoSchema.optional(),
        /// c:scatterStyle — whether scatter points connect with lines.
        scatterStyle: z.string().optional(),
        /// Plot-level c:lineChart/c:marker flag; per-series symbols refine it.
        lineMarkers: z.boolean().optional(),
        /// `c:dispBlanksAs` — how blank cells plot (OOXML defaults to zero).
        dispBlanksAs: z.enum(['gap', 'zero', 'span']).optional(),
        titleStyle: chartTextStyleSchema.optional(),
        /// c:dLbls/c:txPr — explicit data-label font (Numbers' white labels).
        dataLabelStyle: chartTextStyleSchema.optional(),
        /// c:chartSpace/c:spPr and c:plotArea/c:spPr fills (flat colors).
        chartAreaFill: z.string().optional(),
        plotAreaFill: z.string().optional(),
        /// c:plotArea/c:dTable — the data table under the plot (an absent flag is off).
        dataTable: z
          .object({
            horzBorder: z.boolean(),
            vertBorder: z.boolean(),
            outline: z.boolean(),
            keys: z.boolean(),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
    chartPath: z.string().optional(),
    mediaPath: z.string().optional(),
    mediaType: z.string().optional(),
    /// a:blip/a:alphaModFix amt as 0..1 picture opacity.
    opacity: z.number().min(0).max(1).optional(),
    /// a:srcRect as 0..1 fractions cut from each source edge.
    crop: z
      .object({
        left: z.number().min(-1).max(1),
        top: z.number().min(-1).max(1),
        right: z.number().min(-1).max(1),
        bottom: z.number().min(-1).max(1),
      })
      .strict()
      .optional(),
    /// spPr/a:blipFill on a shape — the image painted clipped to the
    /// preset geometry.
    fillMediaPath: z.string().optional(),
    fillMediaType: z.string().optional(),
    /// Renderer-only: preview bytes for images added this session (not yet in
    /// the package); the sidecar never emits this.
    mediaDataUrl: z.string().optional(),
    name: z.string().optional(),
    shapeType: z.string().optional(),
    /// a:custGeom pathLst as one SVG path string in its own path coordinate
    /// space; the renderer scales it into the anchor frame.
    customPath: z
      .object({
        width: z.number().finite().positive(),
        height: z.number().finite().positive(),
        d: z.string(),
        /// Every subpath is stroke-only (a:path fill="none").
        strokeOnly: z.boolean().optional(),
        /// Fillable subpaths only; present when subpath fills are mixed.
        fillD: z.string().optional(),
      })
      .strict()
      .optional(),
    fillColor: z.string().optional(),
    /// xdr:style fillRef resolved against a theme fillStyleLst gradient;
    /// fillColor stays the flat approximation.
    fillGradient: z
      .object({
        /// Degrees clockwise, 0 = left-to-right.
        angle: z.number().finite(),
        stops: z
          .array(
            z
              .object({
                /// 0..1 along the gradient axis.
                position: z.number().min(0).max(1),
                color: z.string(),
              })
              .strict(),
          )
          .min(2),
      })
      .strict()
      .optional(),
    /// Shape outline (spPr/a:ln or xdr:style lnRef); "none" = no outline.
    lineColor: z.string().optional(),
    /// a:ln width in points.
    lineWidth: z.number().finite().optional(),
    /// a:ln/a:prstDash val — solid when absent.
    lineDash: z.string().optional(),
    /// a:ln cap — rnd | sq | flat.
    lineCap: z.string().optional(),
    /// a:xfrm flipH/flipV — mirror the preset geometry.
    flipH: z.boolean().optional(),
    flipV: z.boolean().optional(),
    /// xdr:style fontRef color — default run color.
    textColor: z.string().optional(),
    /// a:bodyPr anchor — t | ctr | b.
    textAnchor: z.string().optional(),
    /// a:bodyPr vertOverflow / horzOverflow — overflow (default) | clip | ellipsis.
    textVertOverflow: z.string().optional(),
    textHorzOverflow: z.string().optional(),
    /// txBody paragraphs with per-run styling; `text` stays the flat join.
    paragraphs: z
      .array(
        z
          .object({
            align: z.string().optional(),
            /// a:pPr marL / indent in points; a negative indent hangs the bullet.
            marginLeft: z.number().finite().optional(),
            indent: z.number().finite().optional(),
            /// a:buAutoNum type + startAt, or a:buChar char.
            bulletScheme: z.string().optional(),
            bulletStartAt: z.number().int().nonnegative().optional(),
            bulletChar: z.string().optional(),
            runs: z.array(
              z
                .object({
                  text: z.string(),
                  color: z.string().optional(),
                  bold: z.boolean().optional(),
                  italic: z.boolean().optional(),
                  underline: z.boolean().optional(),
                  underlineStyle: z.string().optional(),
                  size: z.number().finite().optional(),
                  /// a:rPr cap — all | small (display-only; `text` keeps its casing).
                  caps: z.enum(['all', 'small']).optional(),
                })
                .strict(),
            ),
          })
          .strict(),
      )
      .max(200)
      .optional(),
    text: z.string().optional(),
    /// <oleObject progId> of an `ole` visual (e.g. "Word.Document.12").
    progId: z.string().optional(),
    rotation: z.number().finite().optional(),
    /// a:xfrm ext in EMU — a rotated shape's true unrotated frame (the
    /// anchor stores rotated bounds, centered on the shape center).
    frameWidth: z.number().finite().positive().optional(),
    frameHeight: z.number().finite().positive().optional(),
    /// Save-side edit locator: the drawing part this visual lives in and its
    /// anchor index within that part (document order, skipped anchors counted).
    drawingPath: z
      .string()
      .regex(/^xl\/drawings\/[A-Za-z0-9._/-]+\.xml$/)
      .optional(),
    drawingIndex: z.number().int().nonnegative().max(10_000).optional(),
    /// cNvPr descr (alt text), twoCellAnchor editAs (absent for other anchor
    /// kinds), and the cNvPr hlinkClick target.
    altText: z.string().optional(),
    editAs: z.enum(['twoCell', 'oneCell', 'absolute']).optional(),
    hyperlink: z.string().optional(),
  })
  .strict()

export const workbookFileSchema = z
  .object({
    sessionId: z.string().uuid(),
    name: z.string().min(1),
    /// Absolute on-disk path; feeds CELL("filename"). Absent for sessions
    /// that never touched disk.
    path: z.string().min(1).optional(),
    sha256: z.string().length(64),
    /// Byte size of the opened snapshot; gates the IronCalc recalc fallback.
    fileBytes: z.number().int().nonnegative().optional(),
    entryCount: z.number().int().nonnegative(),
    sheets: z.array(worksheetMetadataSchema).min(1),
    /// workbookView/@activeTab — sheet index Excel had active on save.
    /// Defaulted so a stale sidecar binary keeps opening on the first sheet.
    activeTab: z.number().int().nonnegative().default(0),
    styles: z.array(cellStyleSchema),
    dxfStyles: z.array(cellStyleSchema),
    visuals: z.array(visualObjectSchema),
    definedNames: z.array(
      z
        .object({
          name: z.string().min(1),
          formula: z.string().min(1),
          /// localSheetId: position in workbook sheet order (sheet-scoped names).
          sheetIndex: z.number().int().nonnegative().optional(),
        })
        .strict(),
    ),
    readOnly: z.boolean(),
    /// A new workbook before its first save.
    unsavedNew: z.boolean().optional(),
    /// Theme palette as #RRGGBB in theme index order [lt1, dk1, lt2, dk2,
    /// accent1-6, hlink, folHlink]; absent without a readable theme.
    themeColors: z.array(z.string()).length(12).optional(),
    themeFonts: z
      .object({
        major: z.string(),
        minor: z.string(),
        /// minorFont <a:ea typeface> when non-empty (CJK scheme-font face).
        minorEa: z.string().optional(),
      })
      .strict()
      .optional(),
    /// Literal cached <name val> of the Normal (cellXfs[0]) font before
    /// theme-scheme substitution; column-width MDW follows this face.
    normalFontName: z.string().optional(),
    /// workbook.xml <workbookProtection>; absent when the element is missing.
    workbookProtection: z
      .object({ lockStructure: z.boolean(), hasPassword: z.boolean() })
      .strict()
      .optional(),
    /// workbookPr/@date1904: serial dates count from 1904-01-01.
    date1904: z.boolean().optional(),
    /// calcPr/@iterate: Excel calculates its circular formulas over and over.
    iterate: z.boolean().optional(),
    /// System short-date pattern the sidecar applied to builtin numFmtIds 14/22.
    shortDateFormat: z.string().optional(),
    /// A CSV with data past Excel's last row: how many rows were not opened.
    truncatedRows: z.number().int().positive().optional(),
    /// A CSV with data past Excel's last column, which was not opened.
    truncatedColumns: z.literal(true).optional(),
    /// A text file with bytes that are not valid in this encoding, by its name.
    invalidBytes: z.string().optional(),
    /// A CSV or TSV: the delimiter it opened with, and an ambiguous file's other reading
    /// (spreadsheet.md, CSV delimiter).
    textDelimiter: z.string().optional(),
    /// The decimal chosen for it by hand; none: Automatic (spreadsheet.md, CSV decimal separator).
    textDecimal: z.string().optional(),
    delimiterAlternative: z.string().optional(),
    /// A semicolon CSV whose commas read as decimals where the Region's do not (spreadsheet.md,
    /// CSV decimal separator).
    commaDecimals: z.literal(true).optional(),
    /// A merged .gladsheet: the cells, rows and names its check asks a person to review
    /// (docs/spec/gladsheet.md, The check on open).
    reviewCells: z.array(z.string()).optional(),
    /// Those of its references that point at nothing (missing-sheet, dangling-ref): they stay
    /// until the reference is fixed, saving does not clear them.
    lastingCells: z.array(z.string()).optional(),
    /// A .gladsheet made by a newer GladOffice (same schema, higher minor): it opens
    /// read-only until Save As (docs/spec/shell.md, A file that must not be saved over).
    newerMinor: z.literal(true).optional(),
  })
  .strict()
