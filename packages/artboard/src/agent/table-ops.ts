// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import {
  applyChartStyle,
  changeChartType,
  CHART_PALETTES,
  CHART_TYPES,
  createChart,
  has3D,
  setAxisTitle,
  setChartColors,
  setChartPalette,
} from '../chart/data'
import { setParagraphs, setPlainText } from '../text/runs'
import {
  CHART_MARKERS,
  CHART_STYLE_RANGES,
  type ArtboardDocument,
  type ChartElement,
  type ChartPalette,
  type ChartType,
  type TableElement,
  type TableStyleId,
} from '../types'
import { LIMITS } from '../export/glad-limits'
import { pageHeight, designScaleOf } from '../utils/pages'
import {
  applyTableStyle,
  createTable,
  deleteColumn,
  deleteRow,
  editCellText,
  insertColumn,
  insertRow,
  mergeCells,
  mergeWithRight,
  spanOwner,
  splitCell,
  TABLE_STYLES,
} from '../utils/table'
import {
  boxFields,
  color,
  element,
  elementId,
  pageIndex,
  pageRef,
  paragraphs,
  fontName,
  relayIn,
  type OpRecord,
} from './op-common'
import { INFOGRAPHIC_LAYOUTS, infographicsOf, tableToInfographic } from './table-infographic'

/**
 * Table and chart ops of the design catalog (design-ops.ts): Insert › Table and Chart,
 * cell text, rows and columns, merges, table styles and chart data. Each runs the
 * editor's own edit (utils/table.ts, chart/data.ts).
 */

const tableStyle = z.enum(Object.keys(TABLE_STYLES) as [TableStyleId, ...TableStyleId[]])
/** a chart's title, a category or a name */
const label = z.string().max(LIMITS.name)
const categories = z.array(label).min(1).max(LIMITS.chartCategories)
const series = z
  .array(
    z
      .object({
        name: label,
        values: z
          .array(z.number().nullable().describe("a value in the data's own units, any"))
          .describe('one per category; null for a blank'),
        color: color.optional(),
        pointColors: z
          .array(color.nullable())
          .optional()
          .describe(
            'Color single values: one per category (pie wedges, single bars); null: the series colour',
          ),
        plot: z.enum(['column', 'line']).optional().describe('combo charts: columns or a line'),
        secondary: z.boolean().optional().describe('combo charts: on the secondary value axis'),
      })
      .strict(),
  )
  .min(1)
  .max(LIMITS.chartSeries)
const chartColors = z.union([
  z.array(color).min(1).max(LIMITS.chartCategories),
  z.record(z.string().regex(/^\d{1,3}$/), color),
])
const chartOptions = {
  title: label.nullable().optional().describe('null removes it'),
  legend: z.enum(['none', 'bottom', 'top', 'right', 'left']).optional(),
  dataLabels: z.boolean().optional(),
  dataLabelFmt: label.nullable().optional().describe('Data label number format, e.g. 0%'),
  valAxisFmt: label.nullable().optional().describe('Value axis number format, e.g. 0.0%'),
  gridlines: z.boolean().optional(),
  grouping: z.enum(['clustered', 'stacked', 'percent']).optional().describe('column and bar only'),
  threeD: z.boolean().optional().describe('3-D: clustered column or bar charts and pies'),
  axisTitles: z
    .object({ category: label.optional(), value: label.optional() })
    .strict()
    .optional()
    .describe('Chart elements › Axis titles; "" removes one'),
  palette: z
    .union([z.enum(Object.keys(CHART_PALETTES) as [ChartPalette, ...ChartPalette[]]), chartColors])
    .optional()
    .describe('Chart colors: recolours every series (their own colours go); a list as colors'),
  colors: chartColors
    .optional()
    .describe('the series in order, repeated (a pie\'s slices), or single ones {"0":"#rrggbb"}'),
  // the style fields (docs/spec/editors.md, Charts › Style fields); null removes one
  lineWidth: z
    .number()
    .min(CHART_STYLE_RANGES.lineWidth[0])
    .max(CHART_STYLE_RANGES.lineWidth[1])
    .nullable()
    .optional()
    .describe('px: the lines of line, scatter, radar and combo series'),
  barRadius: z
    .number()
    .min(CHART_STYLE_RANGES.barRadius[0])
    .max(CHART_STYLE_RANGES.barRadius[1])
    .nullable()
    .optional()
    .describe("corner radius as a fraction of a bar's thickness (0.5: round ends)"),
  gapWidthPct: z
    .number()
    .min(CHART_STYLE_RANGES.gapWidthPct[0])
    .max(CHART_STYLE_RANGES.gapWidthPct[1])
    .nullable()
    .optional()
    .describe("gap between bars, % of a bar's thickness (150 without it; 50: thick bars)"),
  gridColor: color.nullable().optional().describe('the major gridlines (with gridlines on)'),
  fontSize: z
    .number()
    .min(CHART_STYLE_RANGES.fontSize[0])
    .max(CHART_STYLE_RANGES.fontSize[1])
    .nullable()
    .optional()
    .describe('px: axis labels, legend and data labels; the title is 1.2 times it'),
  marker: z.enum(CHART_MARKERS).nullable().optional().describe('the points of line series'),
}
const CHART_STYLE_FIELDS = [
  'lineWidth',
  'barRadius',
  'gapWidthPct',
  'gridColor',
  'fontSize',
  'marker',
  'dataLabelFmt',
  'valAxisFmt',
] as const
const chartType = z
  .enum(CHART_TYPES as [ChartType, ...ChartType[]])
  .describe('combo: columns with the last series as a line')

export const TABLE_OP_SCHEMAS = {
  addTable: z
    .object({
      op: z.literal('addTable'),
      page: pageRef,
      rows: z.number().int().min(1).max(100).describe('count'),
      cols: z.number().int().min(1).max(50).describe('count'),
      ...boxFields,
      cells: z
        .array(z.array(z.string()))
        .optional()
        .describe('text by row then column (missing cells stay empty)'),
      style: tableStyle.optional(),
      fontFamily: fontName.optional(),
      fontSize: z.number().min(6).max(600).optional().describe('px'),
      color: color.optional(),
    })
    .describe(
      'Insert a table (default: centred on the page, sized as Insert › Table makes it). Returns its id',
    ),
  setTableCell: z
    .object({
      op: z.literal('setTableCell'),
      id: elementId,
      row: z.number().int().min(0).describe('0-based index'),
      col: z.number().int().min(0).describe('0-based index'),
      text: z.string().optional().describe('plain text (\\n between paragraphs)'),
      paragraphs: paragraphs.optional(),
      fill: color.nullable().optional().describe("the cell's own fill; null removes it"),
    })
    .describe("Set a table cell's text (plain or styled paragraphs) and fill"),
  tableStructure: z
    .object({
      op: z.literal('tableStructure'),
      id: elementId,
      kind: z.enum(['insert-row', 'delete-row', 'insert-col', 'delete-col']),
      index: z.number().int().min(0).describe('the row or column'),
      before: z.boolean().optional().describe('insert above/left of index (default: after)'),
    })
    .describe('Insert or delete a table row or column'),
  tableMerge: z
    .object({
      op: z.literal('tableMerge'),
      id: elementId,
      kind: z.enum(['merge-right', 'merge-down', 'split']),
      row: z.number().int().min(0).describe('0-based index'),
      col: z.number().int().min(0).describe('0-based index'),
    })
    .describe('Merge a cell with its neighbour to the right or below, or split a merged cell'),
  setTableStyle: z
    .object({
      op: z.literal('setTableStyle'),
      id: elementId,
      style: tableStyle.optional(),
      header: z.boolean().optional().describe('the first row is a header'),
      banded: z.boolean().optional().describe('body rows alternate'),
    })
    .describe('A table style and its header row and banded rows options'),
  tableToInfographic: z
    .object({
      op: z.literal('tableToInfographic'),
      id: elementId,
      layout: z
        .enum(INFOGRAPHIC_LAYOUTS)
        .optional()
        .describe('default: the first that holds all the table says'),
    })
    .describe(
      'Replace a table with an infographic of native elements in the colours of the page: charts of its numbers, large figures with labels, a timeline (rows by date or time) or cards. Refused, naming the layouts that suit, when text would be lost. Returns the new id',
    ),
  addChart: z
    .object({
      op: z.literal('addChart'),
      page: pageRef,
      type: chartType,
      categories: categories.describe('category labels (scatter: the x values)'),
      series,
      ...chartOptions,
      ...boxFields,
    })
    .describe(
      'Insert a chart with its data (default: centred on the page, sized as Insert › Chart makes it). Returns its id',
    ),
  setChartData: z
    .object({
      op: z.literal('setChartData'),
      id: elementId,
      type: chartType.optional(),
      categories: categories.optional(),
      series: series.optional(),
      style: z.number().int().min(1).max(9).optional().describe('Chart Styles 1–9 (1-based index)'),
      ...chartOptions,
    })
    .describe("Change a chart's type, data, title, legend, labels, gridlines or style"),
} as const

type TableOp = {
  [K in keyof typeof TABLE_OP_SCHEMAS]: z.infer<(typeof TABLE_OP_SCHEMAS)[K]>
}[keyof typeof TABLE_OP_SCHEMAS]

function table(doc: ArtboardDocument, id: string): TableElement {
  const { el } = element(doc, id)
  if (el.type !== 'table') throw new OpError(`element "${id}" is a ${el.type}, not a table`)
  return el
}

function chart(doc: ArtboardDocument, id: string): ChartElement {
  const { el } = element(doc, id)
  if (el.type !== 'chart') throw new OpError(`element "${id}" is a ${el.type}, not a chart`)
  return el
}

function cell(t: TableElement, row: number, col: number) {
  if (row >= t.rows.length || col >= t.columns.length)
    throw new OpError(
      `cell ${row},${col} is outside the ${t.rows.length}x${t.columns.length} table`,
      'out_of_range',
    )
  const owner = spanOwner(t, row, col)
  if (owner.row !== row || owner.col !== col)
    throw new OpError(`cell ${row},${col} is merged into cell ${owner.row},${owner.col}`)
  return t.rows[row]!.cells[col]!
}

/** a chart's data and options from an op (mutates `c`) */
function chartData(
  c: ChartElement,
  op: Omit<z.infer<typeof TABLE_OP_SCHEMAS.setChartData>, 'op' | 'id'>,
) {
  const data = c.chart
  if (op.type !== undefined) changeChartType(data, op.type)
  if (op.categories !== undefined) data.categories = op.categories
  if (op.series !== undefined) data.series = op.series
  for (const s of data.series) {
    if (s.values.length !== data.categories.length)
      throw new OpError(
        `series "${s.name}" has ${s.values.length} values for ${data.categories.length} categories`,
      )
    // colours past the last category have nothing to colour
    s.pointColors?.splice(data.categories.length)
  }
  if (op.title === null) delete data.title
  else if (op.title !== undefined) data.title = op.title
  if (op.legend !== undefined) data.legend = op.legend
  if (op.dataLabels !== undefined) data.dataLabels = op.dataLabels
  if (op.gridlines !== undefined) data.gridlines = op.gridlines
  if (op.grouping !== undefined) {
    if (data.type !== 'column' && data.type !== 'bar')
      throw new OpError('grouping is for column and bar charts')
    data.grouping = op.grouping
  }
  if (op.style !== undefined) applyChartStyle(data, op.style)
  if (typeof op.palette === 'string') setChartPalette(data, op.palette)
  const colors = op.colors ?? (typeof op.palette === 'string' ? undefined : op.palette)
  if (colors) setChartColors(data, colors)
  for (const [axis, title] of Object.entries(op.axisTitles ?? {}))
    setAxisTitle(data, axis as 'category' | 'value', title)
  if (op.threeD && !has3D(data))
    throw new OpError('threeD is for clustered column and bar charts and pies')
  if (op.threeD) data.threeD = true
  else if (op.threeD === false || !has3D(data)) delete data.threeD
  for (const key of CHART_STYLE_FIELDS) {
    const value = op[key]
    if (value === null) delete data[key]
    else if (value !== undefined) Object.assign(data, { [key]: value })
  }
}

/** the box of a new element: what the op gives, else `size` centred on the page */
export function placed(
  doc: ArtboardDocument,
  pageAt: number,
  op: { x?: number; y?: number; width?: number; height?: number },
  size: { width: number; height: number },
) {
  const width = op.width ?? size.width
  const height = op.height ?? size.height
  const h = pageHeight(doc, doc.pages[pageAt])
  return {
    x: op.x ?? Math.round((doc.width - width) / 2),
    y: op.y ?? Math.round((h - height) / 2),
    width,
    height,
  }
}

export function applyTableOp(doc: ArtboardDocument, op: TableOp): OpRecord {
  switch (op.op) {
    case 'addTable': {
      const at = pageIndex(doc, op.page)
      const k = designScaleOf(doc)
      // Insert › Table's size and type size
      const size = {
        width: Math.round(Math.min(240 * k * op.cols, doc.width * 0.8)),
        height: Math.round(Math.min(64 * k * op.rows, doc.height * 0.8)),
      }
      const t = createTable({
        rows: op.rows,
        cols: op.cols,
        ...placed(doc, at, op, size),
        fontSize: op.fontSize ?? Math.round(24 * k),
        ...(op.fontFamily ? { fontFamily: op.fontFamily } : {}),
        ...(op.color ? { color: op.color } : {}),
      })
      if (op.style) applyTableStyle(t, op.style)
      for (const [r, row] of (op.cells ?? []).entries())
        for (const [c, text] of row.entries()) {
          if (r >= op.rows || c >= op.cols)
            throw new OpError(`cells: ${r},${c} is outside the ${op.rows}x${op.cols} table`)
          if (text) editCellText(t, r, c, (box) => setPlainText(box, text))
        }
      doc.pages[at]!.elements.push(t)
      return { op: op.op, created: t.id }
    }
    case 'setTableCell': {
      const t = table(doc, op.id)
      const target = cell(t, op.row, op.col)
      if (op.text !== undefined && op.paragraphs !== undefined)
        throw new OpError('give text or paragraphs, not both')
      if (op.text === undefined && op.paragraphs === undefined && op.fill === undefined)
        throw new OpError('give text, paragraphs or fill')
      if (op.text !== undefined)
        editCellText(t, op.row, op.col, (box) => setPlainText(box, op.text!))
      if (op.paragraphs !== undefined)
        editCellText(t, op.row, op.col, (box) => setParagraphs(box, op.paragraphs!))
      if (op.fill === null) delete target.fill
      else if (op.fill !== undefined) target.fill = op.fill
      return { op: op.op, id: t.id }
    }
    case 'tableStructure': {
      const t = table(doc, op.id)
      const rows = op.kind.endsWith('row')
      const count = rows ? t.rows.length : t.columns.length
      if (op.index >= count)
        throw new OpError(
          `${rows ? 'row' : 'column'} ${op.index} out of range (0-${count - 1})`,
          'out_of_range',
        )
      if (op.kind.startsWith('delete') && count === 1)
        throw new OpError(`a table keeps at least one ${rows ? 'row' : 'column'}`)
      if (op.kind === 'insert-row') insertRow(t, op.index, op.before ? 'above' : 'below')
      if (op.kind === 'insert-col') insertColumn(t, op.index, op.before ? 'before' : 'after')
      if (op.kind === 'delete-row') deleteRow(t, op.index)
      if (op.kind === 'delete-col') deleteColumn(t, op.index)
      return { op: op.op, id: t.id }
    }
    case 'tableMerge': {
      const t = table(doc, op.id)
      if (op.row >= t.rows.length || op.col >= t.columns.length)
        throw new OpError(`cell ${op.row},${op.col} is outside the table`, 'out_of_range')
      if (op.kind === 'split') splitCell(t, op.row, op.col)
      else if (
        !(op.kind === 'merge-right'
          ? mergeWithRight(t, op.row, op.col)
          : mergeCells(t, op.row, op.col, 'down'))
      )
        throw new OpError('only whole, unmerged neighbouring cells inside the table can merge')
      return { op: op.op, id: t.id }
    }
    case 'setTableStyle': {
      const t = table(doc, op.id)
      if (op.style === undefined && op.header === undefined && op.banded === undefined)
        throw new OpError('give style, header or banded')
      if (op.style) applyTableStyle(t, op.style)
      // the Header row and Banded rows options, as Table Styles' checkboxes set them
      const look = { style: 'none' as const, header: false, banded: false, ...t.look }
      if (op.header !== undefined) look.header = op.header
      // "none" draws no header row: the plain grid's shows that it is one
      const filled = t.rows[0]?.cells.some((c) => c.fill)
      if (op.header && look.style === 'none' && !op.style && !filled) look.style = 'light-grid'
      // a PowerPoint table's own option, which would win over the look
      if (op.header !== undefined && t.firstRow !== undefined) t.firstRow = op.header
      if (op.banded !== undefined) look.banded = op.banded
      if (op.header !== undefined || op.banded !== undefined) t.look = look
      return { op: op.op, id: t.id }
    }
    case 'tableToInfographic': {
      const t = table(doc, op.id)
      const { page } = element(doc, op.id)
      const runs = t.rows.flatMap((r) =>
        r.cells.flatMap((c) => c.paragraphs?.flatMap((p) => p.runs) ?? []),
      )
      const styled = runs.some((run) => Object.keys(run).length > 1)
      const made = tableToInfographic(doc, page, t.id, op.layout)
      if (!made) {
        const suits = infographicsOf(doc, page, t.id).map((i) => i.layout)
        throw new OpError(
          suits.length
            ? `"${op.layout}" does not suit this table: use ${suits.join(', ')}`
            : 'no infographic suits this table: it needs 2 to 8 rows with labels, or columns of numbers',
        )
      }
      relayIn(doc, page)
      return {
        op: op.op,
        id: t.id,
        created: made.element.id,
        layout: made.layout,
        ...(styled ? { warnings: ['links and formatting of the text in cells are not kept'] } : {}),
      }
    }
    case 'addChart': {
      const at = pageIndex(doc, op.page)
      // Insert › Chart's size: 16:9
      const width = Math.round(Math.min(960 * designScaleOf(doc), doc.width * 0.7))
      const c = createChart({
        type: op.type,
        ...placed(doc, at, op, { width, height: Math.round((width * 9) / 16) }),
      })
      // the sample's title and labels go: the chart shows the data given
      delete c.chart.title
      chartData(c, op)
      doc.pages[at]!.elements.push(c)
      return { op: op.op, created: c.id }
    }
    case 'setChartData': {
      const c = chart(doc, op.id)
      chartData(c, op)
      return { op: op.op, id: c.id }
    }
  }
}
