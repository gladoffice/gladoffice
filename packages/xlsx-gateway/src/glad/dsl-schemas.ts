// SPDX-License-Identifier: Apache-2.0
// The operations of the workbook DSL that upstream has not, and those of upstream's that ours widen,
// narrow or describe (docs/spec/sheets-agent.md). Each of the latter starts from upstream's schema, so
// that an update reaches the fields we leave alone. The place of a field is what the CLI's catalogue
// prints. What an update changes in a field named here does not arrive: tools/upstream.mjs reports it.
import { z } from 'zod'
import * as theirs from '../domain/workbook-dsl'
import {
  cellAddressSchema,
  cellRangeSchema,
  columnLabelSchema,
  hexColorSchema,
  ROW_SPAN_ERROR,
  rowSpanFits,
  rowStartSchema,
  styleColorSchema,
} from '../domain/workbook-dsl'
import { OOXML_ICON_SET_NAMES } from '../gateway/xlsx-cf'
import { MAX_GRID_COLUMNS, MAX_GRID_ROWS } from '../shared/grid-bounds'
import { CELL_STYLE_PRESETS } from './cell-styles'
import { DV_LIST_MAX, isListChoice } from './dv-list'
import { CELL_LIMIT_ERROR, fitsCell, fitsFormula, headerFooterFits } from './excel-limits'
import { savedShowDataAs } from './pivot-show-as'
import { MAX_THEN_BY } from './sort-keys'

export type TheirOption = (typeof theirs.workbookOperationSchema.options)[number]
type Named<Op extends string, Option = TheirOption> = Option extends {
  shape: { op: z.ZodLiteral<Op> }
}
  ? Option
  : never

/** Upstream's schema of an operation */
function upstreams<Op extends TheirOption['shape']['op']['value']>(op: Op): Named<Op> {
  return theirs.workbookOperationSchema.options.find(
    (option) => option.shape.op.value === op,
  ) as Named<Op>
}

const setCell = upstreams('set_cell')
const newCellValueSchema = setCell.shape.value.refine(fitsCell, CELL_LIMIT_ERROR)
export const setCellSchema = setCell.extend({ value: newCellValueSchema })

export const setRangeSchema = upstreams('set_range').extend({
  values: z.array(z.array(newCellValueSchema).min(1).max(100)).min(1).max(500),
})

export const copyRangeSchema = upstreams('copy_range').extend({
  /** Paste Special: what lands on the target. 'all' (default) pastes values,
   * formulas and formats; 'values' pastes computed values only; 'formulas'
   * pastes formulas and constants; 'formats' pastes cell formats only. The
   * last three keep what the target has of the rest. */
  paste: z.enum(['all', 'values', 'formulas', 'formats']).optional(),
  /** Paste Special › Transpose: source rows become target columns */
  transpose: z.boolean().optional(),
})

const rowCount = z.number().int().min(1).max(500).describe('number of rows')
export const insertRowsSchema = upstreams('insert_rows').safeExtend({ count: rowCount })
export const deleteRowsSchema = upstreams('delete_rows').safeExtend({ count: rowCount })

const columnCount = z.number().int().min(1).max(100).describe('number of columns')
export const insertColsSchema = upstreams('insert_cols').extend({ count: columnCount })
export const deleteColsSchema = upstreams('delete_cols').extend({ count: columnCount })

export const addSheetSchema = upstreams('add_sheet').extend({
  /** writes and formula spills beyond the grid are rejected/truncated, so size it to the expected data */
  rows: z
    .number()
    .int()
    .min(1)
    .max(MAX_GRID_ROWS)
    .optional()
    .describe('number of grid rows, default 1000'),
  columns: z
    .number()
    .int()
    .min(1)
    .max(MAX_GRID_COLUMNS)
    .optional()
    .describe('number of grid columns, default 20'),
})

/** a chart's colours, as in every other editor (docs/spec/agent-editors.md, Chart colours) */
const chartColors = z
  .union([
    z.array(hexColorSchema).min(1).max(255),
    z
      .record(z.string().regex(/^[0-9]{1,3}$/), hexColorSchema)
      .refine((colors) => Object.keys(colors).length > 0, 'colors names no colour'),
  ])
  .optional()
  .describe('the series in order, repeated (on a pie or doughnut its slices), or {"0": "#RRGGBB"}')

export const addChartSchema = upstreams('add_chart').extend({ colors: chartColors })

const { seriesData: theirSeriesData, ...chartFields } = upstreams('edit_chart').shape
export const editChartSchema = z.object({
  ...chartFields,
  colors: chartColors,
  /** value-axis bounds and major unit (axis-based charts); null resets one to automatic */
  valueAxis: z
    .object({
      min: z.number().finite().nullable().optional(),
      max: z.number().finite().nullable().optional(),
      majorUnit: z.number().finite().positive().nullable().optional(),
    })
    .optional(),
  /** series index ("0"-based, as string) → the value axis it plots on */
  seriesAxis: z
    .record(z.string().regex(/^[0-9]{1,3}$/), z.enum(['primary', 'secondary']))
    .optional(),
  /** series index → a linear trendline, or "none" to remove it (bar, column, line, scatter) */
  trendlines: z.record(z.string().regex(/^[0-9]{1,3}$/), z.enum(['linear', 'none'])).optional(),
  switchRowColumn: z.literal(true).optional(),
  /** an index at or past the series count adds one, remove drops one (sheets-core chart-series) */
  seriesData: z
    .array(
      theirSeriesData.unwrap().element.extend({
        index: z.number().int().min(0).max(255).describe('0-based series index'),
        remove: z.literal(true).optional(),
      }),
    )
    .min(1)
    .max(24)
    .optional(),
})

// In the editor's dock a picture attached to the message ("attachment:<index>"); headless a local
// file (~/ allowed) or an http(s) URL.
export const addImageSchema = upstreams('add_image')

// A table added this session in the editor, or one of the file's own in `sheet apply`
// (sheets-agent.md, A file's own tables, shapes and visuals).
const dataRow = z.number().int().min(1).max(MAX_GRID_ROWS)
const tableRows = z.number().int().min(1).max(1000).default(1).describe('number of rows')
const tableColumn = z.number().int().min(1).max(16_384)
const tableColumns = z.number().int().min(1).max(100).default(1).describe('number of columns')
export const addTableRowSchema = upstreams('add_table_row').extend({
  row: dataRow.optional().describe('1-based data row under the header'),
  count: tableRows,
})
export const addTableColumnSchema = upstreams('add_table_column').extend({
  column: tableColumn.optional().describe('1-based column within the table'),
  count: tableColumns,
})
export const deleteTableRowSchema = upstreams('delete_table_row').extend({
  row: dataRow.describe('1-based data row under the header'),
  count: tableRows,
})
export const deleteTableColumnSchema = upstreams('delete_table_column').extend({
  column: tableColumn.describe('1-based column within the table'),
  count: tableColumns,
})

const theirPivot = upstreams('add_pivot')
const [dateGrouping, rangeGrouping] = theirPivot.shape.groupings.unwrap().element.options
const [labelFilter, valueFilter] = theirPivot.shape.filters.unwrap().element.options
export const addPivotSchema = theirPivot.extend({
  values: z
    .array(theirPivot.shape.values.element.extend({ showDataAs: savedShowDataAs.optional() }))
    .min(1)
    .max(8),
  groupings: z
    .array(
      z.discriminatedUnion('kind', [
        dateGrouping,
        rangeGrouping.extend({
          rangeStep: z
            .number()
            .positive()
            .finite()
            .describe("bucket width, in the field's own units"),
          rangeStart: z
            .number()
            .finite()
            .optional()
            .describe("first bucket boundary, in the field's own units, any; default 0"),
        }),
      ]),
    )
    .max(8)
    .optional(),
  filters: z
    .array(
      z.discriminatedUnion('kind', [
        labelFilter,
        valueFilter.extend({
          count: z
            .number()
            .int()
            .min(1)
            .max(10_000)
            .optional()
            .describe('top: number of members kept'),
          from: z
            .number()
            .finite()
            .optional()
            .describe("an aggregate in the measured field's units, any"),
          to: z
            .number()
            .finite()
            .optional()
            .describe("between: upper aggregate, in the field's units, any"),
        }),
      ]),
    )
    .max(8)
    .optional(),
})

// Edit PivotTable: new row, column and value fields, groupings and filters
// for an existing pivot (cell is any cell of its output, on sheetId) over its
// own source; the output is recomputed where the pivot starts. A pivot that
// already has report filters, calculated fields, groupings or filters cannot
// be edited yet.
const { sheetId, rowFields, columnField, values, groupings, filters } = addPivotSchema.shape
export const editPivotSchema = z.object({
  sheetId,
  rowFields,
  columnField,
  values,
  groupings,
  filters,
  op: z.literal('edit_pivot'),
  cell: cellAddressSchema,
})
export const deletePivotSchema = z
  .object({
    op: z.literal('delete_pivot'),
    sheetId,
    cell: cellAddressSchema.optional().describe('any of its cells'),
    name: z.string().min(1).max(255).optional(),
  })
  .refine(
    ({ cell, name }) => (cell === undefined) !== (name === undefined),
    'Give "cell", any cell of the PivotTable, or its "name".',
  )

export const setRowsHiddenSchema = upstreams('set_rows_hidden').safeExtend({
  count: z.number().int().min(1).max(10000).default(1).describe('number of rows, default 1'),
})
export const setColsHiddenSchema = upstreams('set_cols_hidden').extend({
  count: z.number().int().min(1).max(1000).default(1).describe('number of columns, default 1'),
})

// A password never goes through an AI (docs/spec/agent-editors.md, Not offered); dropped in
// silence, a sheet would pass as locked with a password it does not have. What `allow` leaves
// out is as Excel's dialog starts.
const theirProtection = upstreams('protect_sheet')
export const protectSheetSchema = theirProtection
  .omit({ password: true })
  .extend({ allow: theirProtection.shape.allow.unwrap().strict().optional() })
  .strict()

const filteredTableSchema = z.string().min(1).max(255).optional()
export const clearFilterSchema = upstreams('clear_filter').extend({
  tableName: filteredTableSchema,
})
export const reapplyFilterSchema = z.object({
  op: z.literal('reapply_filter'),
  sheetId: z.string().min(1),
  tableName: filteredTableSchema,
})

// Column criteria on an existing auto-filter: rows whose cell text is in `values` stay
// visible (values: null clears the column's criteria), or the rows that meet one or two
// Advanced Filter `conditions` (docs/spec/sheets-agent.md, Filter by condition).
export const setFilterCriteriaSchema = z
  .object({
    op: z.literal('set_filter_criteria'),
    sheetId: z.string().min(1),
    tableName: filteredTableSchema,
    column: columnLabelSchema,
    values: z.array(z.string().max(32_767)).min(1).max(1000).nullable().optional(),
    conditions: z
      .object({
        and: z.boolean().optional(),
        filters: z
          .array(
            z.object({
              operator: z.enum([
                'equal',
                'notEqual',
                'greaterThan',
                'greaterThanOrEqual',
                'lessThan',
                'lessThanOrEqual',
              ]),
              value: z.string().max(255),
            }),
          )
          .min(1)
          .max(2),
      })
      .optional(),
  })
  .refine(
    (op) => (op.values === undefined) !== (op.conditions === undefined),
    'Give either values or conditions.',
  )

/** A color-scale, data-bar or icon threshold (docs/spec/sheets-agent.md, Icon sets and thresholds). */
export const cfThresholdSchema = z.object({
  type: z.enum(['min', 'max', 'num', 'percent', 'percentile', 'formula']),
  /** num: a number; percent and percentile: 0-100; formula: "=…"; none for min and max */
  value: z.union([z.number().finite(), z.string().max(8192)]).optional(),
})

const cfIconThresholdSchema = cfThresholdSchema.extend({
  /** false: the icon starts above the value instead of at it */
  gte: z.boolean().optional(),
})

const [number, text, blank, duplicate, top10, formula, colorScale, dataBar, ...otherRules] =
  theirs.cfRuleSchema.options
const comparisonSchema = number.shape.operator

export const cfRuleSchema = z.discriminatedUnion('kind', [
  number,
  text,
  blank,
  duplicate,
  top10.extend({
    rank: z
      .number()
      .int()
      .min(1)
      .max(1000)
      .describe('number of items, or a percent with percent: true'),
  }),
  formula,
  colorScale.extend({
    /** default {type: "min"} */
    min: cfThresholdSchema.optional(),
    /** with midColor; default {type: "percentile", value: 50} */
    mid: cfThresholdSchema.optional(),
    /** default {type: "max"} */
    max: cfThresholdSchema.optional(),
  }),
  dataBar.extend({ min: cfThresholdSchema.optional(), max: cfThresholdSchema.optional() }),
  z.object({
    kind: z.literal('iconSet'),
    icons: z.enum(OOXML_ICON_SET_NAMES),
    /** one per icon above the lowest, ascending; default an even percent split */
    thresholds: z.array(cfIconThresholdSchema).max(4).optional(),
    /** reverses the icon order */
    reverse: z.boolean().optional(),
    /** false shows the icons only */
    showValue: z.boolean().optional(),
  }),
  ...otherRules,
])
export type CfRule = z.infer<typeof cfRuleSchema>

export const addConditionalFormatSchema = upstreams('add_conditional_format').extend({
  rule: cfRuleSchema,
})

export const clearConditionalFormatsSchema = upstreams('clear_conditional_formats').extend({
  /** removes only the rules that touch this range, each with all its ranges */
  range: cellRangeSchema.optional().describe('default: every rule of the sheet'),
})

/// A range that may name its sheet, kept as formula text, so a name that needs
/// quotes must have them (`resolveSheetRanges` in sheets-core quotes and checks the name)
const sheetRangeSchema = z
  .string()
  .regex(
    /^(?:(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?[A-Z]{1,3}[1-9][0-9]{0,6}(:[A-Z]{1,3}[1-9][0-9]{0,6})?$/,
    'expected a cell or range such as A1:E10 or Sheet!A1:E10',
  )

// from 1900: Excel's dates have no serial before it
const isoDateSchema = z.string().regex(/^(19|[2-9]\d)\d{2}-\d{2}-\d{2}$/)

// The Data Validation dialog's Input Message and Error Alert tabs; titles and messages at
// Excel's lengths (docs/spec/sheets-agent.md, Data validation).
const dvOptions = {
  ignoreBlank: z.boolean().optional().describe('default true: an empty cell passes'),
  inputTitle: z.string().max(32).optional(),
  inputMessage: z.string().max(255).optional().describe('shown while the cell is selected'),
  errorStyle: z
    .enum(['stop', 'warning', 'information'])
    .optional()
    .describe('default stop: refuses a wrong entry; warning and information let it in'),
  errorTitle: z.string().max(32).optional(),
  errorMessage: z.string().max(255).optional(),
}

export const dvRuleSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('list'),
      values: z.array(z.string().min(1).max(255)).min(1).max(100),
      showDropdown: z.boolean().optional().describe('default true: the in-cell dropdown'),
      ...dvOptions,
    }),
    z.object({
      kind: z.literal('listRef'),
      /** range whose cell values form the dropdown options, on this sheet or another */
      range: sheetRangeSchema,
      showDropdown: z.boolean().optional().describe('default true: the in-cell dropdown'),
      ...dvOptions,
    }),
    z.object({
      kind: z.literal('numberBetween'),
      min: z.number().finite(),
      max: z.number().finite(),
      ...dvOptions,
    }),
    z.object({
      kind: z.literal('dateBetween'),
      /** ISO dates, e.g. "2026-01-31" */
      start: isoDateSchema,
      end: isoDateSchema,
      ...dvOptions,
    }),
    z.object({
      kind: z.literal('number'),
      integer: z.boolean().optional().describe('whole numbers only'),
      operator: comparisonSchema,
      value: z.number().finite(),
      value2: z.number().finite().optional().describe('only and always with between / notBetween'),
      ...dvOptions,
    }),
    z.object({
      kind: z.literal('date'),
      operator: comparisonSchema,
      value: isoDateSchema,
      value2: isoDateSchema.optional().describe('only and always with between / notBetween'),
      ...dvOptions,
    }),
    z.object({
      kind: z.literal('textLength'),
      operator: comparisonSchema,
      value: z.number().int().min(0),
      value2: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('only and always with between / notBetween'),
      ...dvOptions,
    }),
    z.object({ kind: z.literal('checkbox'), ...dvOptions }),
    z.object({
      kind: z.literal('formula'),
      formula: z.string().startsWith('=').max(8192),
      ...dvOptions,
    }),
    z.object({
      kind: z.literal('any').describe('any value: the input message only'),
      ...dvOptions,
    }),
    // in the schema, so the dock and `sheet apply` (which does not expand this op) both refuse
  ])
  .superRefine((rule, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (rule.kind === 'list' && !rule.values.every(isListChoice))
      issue('a list value cannot hold a comma or start with =; use listRef for such choices')
    if (rule.kind === 'list' && rule.values.join(',').length > DV_LIST_MAX)
      issue(
        'a list joined by commas holds more than 255 characters; put the values in cells and use listRef',
      )
    // the shorthands are between rules
    const [low, high, range] =
      rule.kind === 'numberBetween'
        ? [rule.min, rule.max, true]
        : rule.kind === 'dateBetween'
          ? [rule.start, rule.end, true]
          : 'operator' in rule
            ? [
                rule.value,
                rule.value2,
                rule.operator === 'between' || rule.operator === 'notBetween',
              ]
            : []
    if (low === undefined) return
    if (range !== (high !== undefined))
      issue(`${rule.kind}: value2 goes with between and notBetween only, and they need it`)
    else if (range && low > high!)
      issue(`${rule.kind} needs its low bound first (min ≤ max, start ≤ end, value ≤ value2)`)
    if (rule.kind !== 'date' && rule.kind !== 'dateBetween') return
    for (const date of [low, high] as (string | undefined)[]) {
      const time = date === undefined ? NaN : Date.parse(`${date}T00:00:00Z`)
      if (
        date !== undefined &&
        (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date)
      )
        ctx.addIssue({ code: 'custom', message: `${date} is no calendar date` })
    }
  })

export const setDataValidationSchema = upstreams('set_data_validation').extend({
  validation: dvRuleSchema.nullable(),
})

const theirPageSetup = upstreams('set_page_setup')
const headerFooterPartsSchema = theirPageSetup.shape.header
  .unwrap()
  .unwrap()
  .refine(headerFooterFits, 'The parts can hold 255 characters together, with &L, &C and &R.')
export const setPageSetupSchema = theirPageSetup.extend({
  paperSize: z
    .number()
    .int()
    .min(1)
    .max(118)
    .optional()
    .describe('OOXML paper size index: 1 Letter, 8 A3, 9 A4, 11 A5 …'),
  scale: z.number().int().min(10).max(400).optional().describe('print scale, percent'),
  fitToWidth: z.number().int().min(0).max(1000).optional().describe('pages wide, 0 automatic'),
  fitToHeight: z.number().int().min(0).max(1000).optional().describe('pages tall, 0 automatic'),
  header: headerFooterPartsSchema.nullable().optional(),
  footer: headerFooterPartsSchema.nullable().optional(),
  /** manual page breaks; [] clears */
  rowBreaks: z
    .array(z.number().int().min(1).max(1_048_575).describe('1-based row number a new page follows'))
    .max(1_023)
    .optional(),
  /** manual page breaks; [] clears */
  colBreaks: z
    .array(z.number().int().min(1).max(16_383).describe('1-based column number a new page follows'))
    .max(1_023)
    .optional(),
})

export const setFreezeSchema = upstreams('set_freeze').extend({
  rows: z.number().int().min(0).max(100).describe('number of frozen rows, 0 none'),
  columns: z.number().int().min(0).max(100).describe('number of frozen columns, 0 none'),
})

export const moveSheetSchema = upstreams('move_sheet').extend({
  position: z.number().int().min(1).max(1000).describe('1-based tab position'),
})

const theirName = upstreams('add_defined_name')
export const addDefinedNameSchema = theirName.extend({
  ref: theirName.shape.ref.refine(fitsFormula, CELL_LIMIT_ERROR),
})

// Per-cell edge semantics: every cell in the range gets the named edge(s);
// 'outline' draws only the range's outer edges; 'none' removes all borders.
// Clearing is 'none', so null is not accepted.
export const borderPatchSchema = z.object({
  type: z.enum(['all', 'outline', 'top', 'bottom', 'left', 'right', 'none']),
  color: styleColorSchema.optional(),
  /** the Format Cells line styles; Excel's Thick Box Border is outline + medium */
  style: z
    .enum(['thin', 'medium', 'thick', 'double', 'hair', 'dashed', 'dotted'])
    .optional()
    .describe('line style, default thin'),
})

const theirFormatRange = upstreams('format_range')
const theirFormat = theirFormatRange.shape.format.shape
// Every field optional; null clears that property back to the default.
export const formatPatchSchema = z
  .object({
    bold: theirFormat.bold,
    italic: theirFormat.italic,
    underline: theirFormat.underline,
    /** sets the underline in this style */
    underlineStyle: z.enum(['single', 'double']).optional(),
    strikethrough: theirFormat.strikethrough,
    fontFamily: theirFormat.fontFamily,
    fontSize: z.number().min(1).max(409).nullable().optional().describe('pt'),
    fontColor: theirFormat.fontColor,
    fillColor: theirFormat.fillColor,
    fill: theirFormat.fill,
    numberFormat: theirFormat.numberFormat,
    horizontalAlign: z
      .enum(['left', 'center', 'right', 'justify', 'distributed'])
      .nullable()
      .optional(),
    verticalAlign: z.enum(['top', 'center', 'bottom', 'distributed']).nullable().optional(),
    /** Excel's "Justify distributed" */
    justifyLastLine: z
      .boolean()
      .optional()
      .describe("only with horizontalAlign 'distributed' in the same format"),
    wrapText: theirFormat.wrapText,
    textRotation: theirFormat.textRotation,
    /** renders as left cell padding */
    indent: z
      .number()
      .int()
      .min(0)
      .max(250)
      .nullable()
      .optional()
      .describe('OOXML indent steps, 0 or null clears'),
    border: borderPatchSchema.optional(),
    /** cell protection; takes effect once the sheet is protected (protectSheet) */
    locked: z.boolean().optional(),
    hidden: z.boolean().optional().describe('hides the formula while the sheet is protected'),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), {
    message: 'format must set at least one property',
  })
  .refine(
    (patch) => patch.justifyLastLine === undefined || patch.horizontalAlign === 'distributed',
    { message: "justifyLastLine needs horizontalAlign 'distributed' in the same format" },
  )
  .refine(
    (patch) =>
      patch.underlineStyle === undefined ||
      !(patch.underline === false || patch.underline === null),
    {
      message: 'underlineStyle sets an underline; it does not go with underline false or null',
    },
  )

export const formatRangeSchema = theirFormatRange.extend({ format: formatPatchSchema })

const { hasHeader, ...sortFields } = upstreams('sort_range').shape
export const sortRangeSchema = z.object({
  ...sortFields,
  /** more keys for rows that tie, in order (the Sort dialog's Then by; sort-keys.ts) */
  thenBy: z
    .array(z.object({ column: columnLabelSchema, order: z.enum(['asc', 'desc']) }))
    .min(1)
    .max(MAX_THEN_BY)
    .optional()
    .describe('further keys, in order, for rows that tie on byColumn'),
  hasHeader,
})

export const setRowHeightSchema = upstreams('set_row_height').safeExtend({
  count: z.number().int().min(1).max(500).default(1).describe('number of rows, default 1'),
  heightPoints: z.number().min(2).max(409).describe('pt'),
})
export const setColWidthSchema = upstreams('set_col_width').extend({
  count: z.number().int().min(1).max(100).default(1).describe('number of columns, default 1'),
})

/// Home › Format › AutoFit Row Height / Column Width over whole rows or columns: the
/// editor measures the text it lays out (docs/spec/sheets-agent.md, Editor operations).
export const autofitRowHeightSchema = z
  .object({
    op: z.literal('autofit_row_height'),
    sheetId: z.string().min(1),
    row: rowStartSchema,
    count: z.number().int().min(1).max(500).default(1).describe('number of rows, default 1'),
  })
  .refine(rowSpanFits, ROW_SPAN_ERROR)

export const autofitColWidthSchema = z.object({
  op: z.literal('autofit_col_width'),
  sheetId: z.string().min(1),
  column: columnLabelSchema,
  count: z.number().int().min(1).max(100).default(1).describe('number of columns, default 1'),
})

// Data › Remove Duplicates: keeps the first occurrence of each row of the
// range (text compared case-insensitively), moves the kept rows up and clears
// the rows left over. Values move with their type, formats stay in place, and
// a formula in a moved row lands as its computed value.
export const removeDuplicatesSchema = z.object({
  op: z.literal('remove_duplicates'),
  sheetId: z.string().min(1),
  range: cellRangeSchema,
  /** the first row holds headers: it stays and is never compared */
  hasHeader: z.boolean().optional(),
  /** column letters inside the range that decide a duplicate; default: all */
  columns: z.array(columnLabelSchema).min(1).max(100).optional(),
})

// Data › Text to Columns: splits one column's text at a delimiter into the
// cells to its right (they are overwritten); a blank cell, or text without
// the delimiter, stays as it is. Numeric fields land as numbers.
export const textToColumnsSchema = z.object({
  op: z.literal('text_to_columns'),
  sheetId: z.string().min(1),
  /** one column, e.g. "A2:A200" */
  range: cellRangeSchema,
  delimiter: z.enum(['comma', 'semicolon', 'space', 'tab', 'custom']),
  /** the one character to split at, with delimiter "custom" */
  custom: z.string().length(1).optional(),
  /** consecutive delimiters count as one */
  treatConsecutiveAsOne: z.boolean().optional(),
})

// Home › Insert Cells / Delete Cells with a shift: the neighbours of the range
// move right or down to make room, or left or up to close the gap; formulas
// that point at moved cells follow them.
export const insertCellsSchema = z.object({
  op: z.literal('insert_cells'),
  sheetId: z.string().min(1),
  range: cellRangeSchema,
  shift: z.enum(['right', 'down']),
})

export const deleteCellsSchema = z.object({
  op: z.literal('delete_cells'),
  sheetId: z.string().min(1),
  range: cellRangeSchema,
  shift: z.enum(['left', 'up']),
})

// Data › Outline: group (outline level +1) or ungroup (-1) rows/columns, or
// hide/show a group's detail (the summary row/column is the one right after
// the span, and is marked collapsed or expanded).
export const outlineActionSchema = z.enum(['group', 'ungroup', 'hide_detail', 'show_detail'])

export const groupRowsSchema = z
  .object({
    op: z.literal('group_rows'),
    sheetId: z.string().min(1),
    /** 1-based first row of the span */
    row: rowStartSchema,
    count: z.number().int().min(1).max(100_000).describe('number of rows, 1-100000'),
    /** default "group" */
    action: outlineActionSchema.optional(),
  })
  .refine(rowSpanFits, ROW_SPAN_ERROR)

export const groupColsSchema = z.object({
  op: z.literal('group_cols'),
  sheetId: z.string().min(1),
  column: columnLabelSchema,
  count: z.number().int().min(1).max(16_384).describe('number of columns, 1-16384'),
  action: outlineActionSchema.optional(),
})

// Data › Subtotal: range's first row holds headers; at each change of the
// groupBy column's value a total row is inserted below the group ("<label>
// Total" plus a SUBTOTAL formula per column), then a Grand Total row.
export const subtotalSchema = z.object({
  op: z.literal('subtotal'),
  sheetId: z.string().min(1),
  range: cellRangeSchema,
  /** column letter inside range whose value changes start a new group */
  groupBy: columnLabelSchema,
  /** column letters inside range that get a SUBTOTAL formula */
  columns: z.array(columnLabelSchema).min(1).max(50),
  function: z.enum(['sum', 'count', 'average']),
})

// Review › Protect Workbook: locks the workbook structure (sheets cannot be
// added, deleted, moved, renamed or hidden). No password is written; a
// structure protected with a password cannot be changed.
export const protectWorkbookSchema = z.object({
  op: z.literal('protect_workbook'),
  protected: z.boolean(),
})

// Review › Allow Edit Ranges: replaces the sheet's list of ranges people may
// edit while the sheet is protected (protect_sheet). [] removes them all.
export const setAllowEditRangesSchema = z.object({
  op: z.literal('set_allow_edit_ranges'),
  sheetId: z.string().min(1),
  ranges: z
    .array(z.object({ name: z.string().trim().min(1).max(255), range: cellRangeSchema }).strict())
    .max(64),
})

// Home › Cell Styles: one of the gallery's built-in named styles, applied as
// its format patches (the same as format_range).
export const applyCellStyleSchema = z.object({
  op: z.literal('apply_cell_style'),
  sheetId: z.string().min(1),
  range: cellRangeSchema,
  style: z.enum(Object.keys(CELL_STYLE_PRESETS) as [string, ...string[]]),
})

// What a screen reader says of a picture, chart or shape: `text`, or that it is decorative.
export const setAltTextSchema = z
  .object({
    op: z.literal('set_alt_text'),
    visualId: z.string().min(1).max(300),
    text: z.string().trim().min(1).max(2000).optional(),
    decorative: z.literal(true).optional(),
  })
  .refine(
    ({ text, decorative }) => (text === undefined) !== (decorative === undefined),
    'Give text or decorative, not both.',
  )

// The sheet's tab color; null removes it.
export const setTabColorSchema = z.object({
  op: z.literal('set_tab_color'),
  sheetId: z.string().min(1),
  color: hexColorSchema.nullable(),
})

// Page Layout › Themes: a theme preset (its colors and fonts), or a Theme
// Colors / Theme Fonts scheme on its own; ids are the editor's (see the
// guide). Cells using theme colors and fonts follow.
const themeIdSchema = z.string().regex(/^[a-z0-9-]{1,32}$/)
export const setThemeSchema = z.object({
  op: z.literal('set_theme'),
  theme: themeIdSchema.optional(),
  colors: themeIdSchema.optional(),
  fonts: themeIdSchema.optional(),
})

// Formulas › Calculation Options: automatic, or manual (formulas recalculate
// only on calculate). Editor state for this session, not saved in the file.
export const setCalculationModeSchema = z.object({
  op: z.literal('set_calculation_mode'),
  mode: z.enum(['automatic', 'manual']),
})

// Formulas › Calculate Now (the whole workbook), or Calculate Sheet with sheetId.
export const calculateSchema = z.object({
  op: z.literal('calculate'),
  sheetId: z.string().min(1).optional(),
})

// Data › What-If Analysis › Goal Seek: changes byCell (a number or empty)
// until the formula in setCell reaches toValue (within 0.001, at most 100
// steps); without a solution byCell keeps its value.
export const goalSeekSchema = z.object({
  op: z.literal('goal_seek'),
  sheetId: z.string().min(1),
  setCell: cellAddressSchema,
  toValue: z.number().finite(),
  byCell: cellAddressSchema,
})
