// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { workbookOperationSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { z } from 'zod'
import {
  FIELD_NOTATION,
  groupExamples,
  renderGroups,
  signatureFromSchema,
  withFingerprint,
  type JsonSchema,
  type OpCatalog,
  type OpEntry,
} from '../op-catalog'
import { REFUSED_DSL_OPS } from './xlsx-gateway-ops'
import { DOC_INFO_OP, docInfoEntry } from './doc-info'

/** Presentation order of the guide; a test asserts every supported op sits in exactly one group. */
export const SHEET_OP_GROUPS: Record<string, readonly string[]> = {
  content: [
    'set_cell',
    'set_formula',
    'set_range',
    'clear_cell',
    'clear_range',
    'fill_range',
    'copy_range',
    'find_replace',
    'sort_range',
    'convert_to_values',
    'remove_duplicates',
    'text_to_columns',
  ],
  format: [
    'format_range',
    'apply_cell_style',
    'add_conditional_format',
    'clear_conditional_formats',
    'set_data_validation',
  ],
  layout: [
    'merge_cells',
    'unmerge_cells',
    'set_row_height',
    'set_col_width',
    'set_rows_hidden',
    'set_cols_hidden',
    'group_rows',
    'group_cols',
    'set_freeze',
    'set_filter',
    'set_filter_criteria',
    'clear_filter',
    'set_page_setup',
    'protect_sheet',
    'protect_workbook',
    'set_tab_color',
  ],
  data: [
    'set_hyperlink',
    'set_note',
    'add_defined_name',
    'delete_defined_name',
    'add_table',
    'add_pivot',
    'subtotal',
  ],
  visuals: ['add_chart', 'edit_chart', 'add_image', 'add_shape', 'add_sparkline'],
  structure: [
    'insert_rows',
    'delete_rows',
    'insert_cols',
    'delete_cols',
    'add_sheet',
    'delete_sheet',
    'rename_sheet',
    'duplicate_sheet',
    'move_sheet',
    'set_sheet_hidden',
  ],
}

const GROUP_SUMMARIES: Record<string, string> = {
  content: 'cell values, formulas, fills, find/replace, sorting, duplicates',
  format: 'cell formats, conditional formats, data validation',
  layout: 'merges, sizes, hidden rows/columns, panes, filters, page setup, protection',
  data: 'hyperlinks, notes, defined names, Excel tables, pivot tables',
  visuals: 'charts, images, shapes, sparklines',
  structure: 'rows, columns and sheets; later ops in the batch use the shifted addresses',
  'editor-only': 'accepted by the app, refused headless',
}

const NOTES: Record<string, string> = {
  set_cell:
    'a string value starting with "=" is written as a formula; type: "text" keeps such a string as literal cell text',
  set_range: 'start is the top-left cell; range, when given instead, must match the values grid',
  format_range:
    'null clears a property; colors are #RRGGBB or theme slots ("accent1", "accent1+40%", "dk2-25%", {theme, tint}) that follow the workbook theme; fill = {pattern, fg, bg?} or {gradient: {angle?, stops}}; border type none removes all borders',
  apply_cell_style: 'a Cell Styles gallery style, as format_range patches',
  add_conditional_format:
    'adds to the rules the sheet already has (clear_conditional_formats first to start over); format = {fillColor?, fontColor?, bold?, italic?}; thresholds (colorScale min/mid/max, dataBar min/max, iconSet thresholds) = {type, value?}: min and max take no value, percent and percentile 0-100, formula "=…"; iconSet thresholds: one per icon above the lowest, ascending, default an even percent split',
  clear_conditional_formats:
    'removes every rule of the sheet; later add_conditional_format ops in the batch rebuild from scratch',
  set_data_validation:
    'adds to the rules the sheet already has; on a range that has one it replaces it, null removes it',
  set_freeze: '0/0 unfreezes',
  set_tab_color: 'null removes the color',
  protect_workbook: 'locks the sheet structure; no password',
  set_filter_criteria: 'needs a filter without criteria; null clears the column',
  set_page_setup:
    'paperSize 9 = A4, 1 = Letter; scale and fitToWidth/fitToHeight are exclusive; margins normal|wide|narrow; printArea/printTitles/header/footer null clears; rowBreaks/colBreaks replace the manual breaks',
  add_pivot:
    'sourceRange first row = field names; the output is written as cells at targetCell (must be empty) plus a native pivot Excel can refresh; targetSheet must already exist in the file; not in a batch with sheet or row/column ops',
  add_sparkline:
    'one sparkline per row of dataRange (at most 200 rows per op), in the column right of it unless targetCell; type line|column|stacked',
  convert_to_values:
    'replaces the formulas in range with the values the workbook engine computes; cells that evaluate to an error keep their formula',
  set_col_width: 'px',
  set_row_height: 'pt',
  add_defined_name: 'ref like "Sheet1!$A$2:$A$9"; not in a batch with sheet or row/column ops',
  delete_defined_name: 'not in a batch with sheet or row/column ops',
  add_table:
    'first row = unique, non-empty column names; not in a batch with row/column, merge or size ops on the same sheet',
  add_chart:
    'header row and a leading category column are detected; the chart lands two columns right of the data unless anchorCell',
  edit_chart:
    'chartPath: a chart id from sheet read (features.charts, visual-1) or its part (xl/charts/chart1.xml); repointing a series at other cells needs the app; valueAxis {min?, max?, majorUnit?} sets the value axis, null resets one to automatic; seriesAxis {"1": "secondary"|"primary"} and trendlines {"0": "linear"|"none"} are keyed by series index',
  add_image: 'path is a local file (absolute or relative) or an https URL',
  add_shape: 'shapeType "textbox" for a text box',
  sort_range:
    'hasHeader keeps the first row in place; formulas that stay in their own row (a row total =SUM(B2:D2)) move with their rows, one that refers to another row of the block is refused',
  remove_duplicates: 'keeps each first row (columns: which decide); kept rows move up as values',
  text_to_columns:
    'splits one column at the delimiter into the cells to its right (overwritten); numeric fields become numbers',
  subtotal:
    'range starts with its header row; inserts a "<value> Total" row after each group and a Grand Total row, so later ops address the shifted grid',
  group_rows:
    'group/ungroup move the outline level by one (0-7); hide_detail/show_detail hide or show the span and mark the next row as its summary',
  copy_range: 'paste values|formulas|formats and transpose are Paste Special; formats need the app',
  duplicate_sheet: 'the copy is cloned from the file; cell edits of the same batch are not in it',
}

/**
 * One op each (JSON), shown under its group in the guide; every group has one, and each passes
 * a dry run on a book made from a table (tests/guide-completeness.test.ts).
 */
const EXAMPLES: Record<string, readonly string[]> = {
  set_formula: ['{"op":"set_formula","address":"D2","formula":"=B2*C2"}'],
  set_range: ['{"op":"set_range","start":"A5","values":[["Fig",4,1.2]]}'],
  format_range: [
    '{"op":"format_range","range":"A1:C1","format":{"bold":true,"fillColor":"accent1+40%"}}',
  ],
  add_conditional_format: [
    '{"op":"add_conditional_format","range":"B2:B4","rule":{"kind":"number","operator":"greaterThan","value":3,"format":{"fillColor":"#FFF2CC"}}}',
  ],
  set_freeze: ['{"op":"set_freeze","rows":1,"columns":0}'],
  set_col_width: ['{"op":"set_col_width","column":"A","widthPx":120}'],
  set_page_setup: [
    '{"op":"set_page_setup","orientation":"landscape","paperSize":9,"fitToWidth":1,"fitToHeight":0}',
  ],
  set_note: ['{"op":"set_note","address":"C1","text":"Unit price in EUR"}'],
  add_table: ['{"op":"add_table","range":"A1:C4","name":"Fruit"}'],
  add_chart: ['{"op":"add_chart","chartType":"column","dataRange":"A1:B4","title":"Quantity"}'],
  insert_rows: ['{"op":"insert_rows","row":2,"count":1}'],
  add_sheet: ['{"op":"add_sheet","name":"Summary"}'],
}

const HEADER = [
  'Excel ops (`gladoffice sheet apply --ops`): a JSON array; every entry has "op". Address a worksheet with',
  '"sheet": "<name>" (omitted = the active sheet; `gladoffice sheet read` lists names). Ranges are A1:D9,',
  'rows are 1-based, columns are letters. Strings starting with "=" are formulas.',
  FIELD_NOTATION,
]

/** `.gladsheet`, a workbook kept in git (docs/spec/gladsheet.md, CLI and MCP). */
const GLADSHEET_NOTE = [
  'A workbook kept in git is a .gladsheet: the same workbook as text files a diff shows and git merges (one cell per line under a row id, one file per style). ' +
    'Make one with `gladoffice convert book.xlsx --to gladsheet` (a ZIP; `--out book.gladsheet/` or `--folder` for the folder a repository holds) and go back with `gladoffice convert book.gladsheet --to xlsx` (formulas calculated as apply writes them). ' +
    'sheet read, apply and check take a .gladsheet file or folder as they take an .xlsx; apply writes it back in its form, rows keep their ids and a one-cell edit changes one line.',
  'Merges are plain git (no driver, no settings): resolve a conflict in the .gst lines, then run <!-- cli -->`gladsheet check book.gladsheet` (or `sheet check`)<!-- /cli --><!-- mcp -->sheet_check on it<!-- /mcp -->. ' +
    'A text merge cannot see rows moved on both branches, or a formula written against rows the other branch moved; the save records them, and the check reports them as review issues naming the rows and cells to look at (exit non-zero). ' +
    'Check those, fix them with sheet apply if needed, then <!-- cli -->`gladsheet check book.gladsheet --reviewed`<!-- /cli --><!-- mcp -->gladsheet check --reviewed on the command line<!-- /mcp --> clears them.',
]

const FOOTER = [
  'Ops run in order: after insert/delete rows or columns, the ops that follow address the shifted grid, and a',
  'sheet added or renamed earlier in the batch is addressed by its new name. Rules, links, notes, filters and',
  'visuals must come after any row/column op of their sheet; defined-name ops cannot share a batch with sheet',
  'or row/column ops. Formulas written by a batch are evaluated by the workbook engine and stored',
  'with their results; functions the engine lacks are left for Excel to compute on open (warning formulas_not_cached),',
  'and a formula the engine cannot parse is reported separately (warning formula_error) so a bad reference is not',
  'mistaken for a missing function. The engine also answers #VALUE! for a 3D reference (SUM(Sheet1:Sheet3!B2)) and for',
  'OFFSET with a negative height or width, #REF! for INDIRECT of a defined name and for a quoted reference to another',
  'workbook, and calculates dates in the 1900 system in a 1904 workbook. A formula the batch did not write keeps the result',
  'the file stores where the engine answers an error or meets one of these cases (warning stored_value_kept; warning',
  'stale_kept_value when the batch changed cells it reads); Excel recalculates on open and the GladOffice Sheets editor',
  'computes most of these itself (README, Formula engine limits).',
  '',
  ...GLADSHEET_NOTE,
]

function opSchemas(): Map<string, JsonSchema> {
  const json = z.toJSONSchema(workbookOperationSchema, {
    io: 'input',
    unrepresentable: 'any',
  }) as JsonSchema
  const out = new Map<string, JsonSchema>()
  for (const variant of json.oneOf ?? json.anyOf ?? []) {
    const name = variant.properties?.op?.const
    if (typeof name === 'string') out.set(name, cliSurface(variant))
  }
  return out
}

/** Fields the app's schema accepts but `sheet apply` rejects headless. */
const CLI_UNSUPPORTED_FIELDS: Record<string, readonly string[]> = {
  edit_chart: ['seriesData'],
}

/** The app addresses sheets by id; the CLI takes the name, defaulting to the active sheet. */
function cliSurface(schema: JsonSchema, nested = false): JsonSchema {
  const op = schema.properties?.op?.const
  const dropped = typeof op === 'string' ? (CLI_UNSUPPORTED_FIELDS[op] ?? []) : []
  const properties: Record<string, JsonSchema> = {}
  for (const [key, value] of Object.entries(schema.properties ?? {})) {
    if (dropped.includes(key)) continue
    if (key === 'sheetId') {
      properties.sheet = {
        type: 'string',
        description: nested ? 'worksheet name' : 'worksheet name; omitted = the active sheet',
      }
    } else if (key === 'sourceSheetId') {
      properties.sourceSheet = {
        type: 'string',
        description: 'worksheet of the source range; omitted = sheet',
      }
    } else if (key === 'targetSheetId') {
      properties.targetSheet = {
        type: 'string',
        description: 'worksheet that receives the output; omitted = sheet',
      }
    } else if (value.type === 'array' && value.items?.properties) {
      properties[key] = { ...value, items: cliSurface(value.items, true) }
    } else properties[key] = value
  }
  return {
    ...schema,
    properties,
    required: (schema.required ?? [])
      .filter((k) => k !== 'sheetId' && !dropped.includes(k))
      .map((k) =>
        k === 'sourceSheetId' ? 'sourceSheet' : k === 'targetSheetId' ? 'targetSheet' : k,
      ),
  }
}

let cached: OpCatalog | undefined

export function sheetCatalog(): OpCatalog {
  if (cached) return cached
  const schemas = opSchemas()
  const ops: OpEntry[] = []
  const groups = Object.entries(SHEET_OP_GROUPS).map(([name, names]) => {
    for (const op of names) {
      const schema = schemas.get(op)
      if (!schema) throw new Error(`sheet op catalog: ${op} has no schema`)
      ops.push({
        op,
        group: name,
        signature: signatureFromSchema(schema),
        ...(NOTES[op] ? { note: NOTES[op] } : {}),
        schema,
        ...(EXAMPLES[op] ? { examples: [...EXAMPLES[op]] } : {}),
      })
    }
    return { name, summary: GROUP_SUMMARIES[name], ops: [...names] }
  })
  const refused = Object.keys(REFUSED_DSL_OPS)
  for (const op of refused) {
    const schema = schemas.get(op)
    ops.push({
      op,
      group: 'editor-only',
      signature: schema ? signatureFromSchema(schema) : '{}',
      available: false,
      reason: REFUSED_DSL_OPS[op]!,
    })
  }
  // the file's Info, written by sheet apply itself (docs/spec/document-info.md, CLI and MCP)
  ops.push(docInfoEntry('data'))
  groups.find((g) => g.name === 'data')!.ops.push(DOC_INFO_OP)
  groups.push({ name: 'editor-only', summary: GROUP_SUMMARIES['editor-only'], ops: refused })
  cached = withFingerprint({ domain: 'sheets', groups, ops })
  return cached
}

export function sheetGuideText(group?: string): string {
  const catalog = sheetCatalog()
  const lines = [...HEADER, '', ...renderGroups(catalog, group)]
  if (group) lines.push(...groupExamples(catalog, group))
  if (!group) lines.push('', ...FOOTER)
  return lines.join('\n')
}

let rawSchemas: Map<string, JsonSchema> | undefined

/** The fields an object of this schema may have, or undefined when it is not a closed object. */
function knownFields(
  schema: JsonSchema,
  value: Record<string, unknown>,
): Map<string, JsonSchema> | undefined {
  const variants = schema.anyOf ?? schema.oneOf
  if (variants) {
    const objects = variants.filter((v) => v.properties)
    if (!objects.length || objects.length !== variants.filter((v) => v.type !== 'null').length) {
      return undefined
    }
    // a union of objects: the variant whose const fields match, else every variant's fields
    const exact = objects.filter((v) =>
      Object.entries(v.properties!).every(
        ([k, p]) => p.const === undefined || value[k] === undefined || value[k] === p.const,
      ),
    )
    const out = new Map<string, JsonSchema>()
    for (const v of exact.length === 1 ? exact : objects) {
      for (const [k, p] of Object.entries(v.properties!)) if (!out.has(k)) out.set(k, p)
    }
    return exact.length === 1 ? out : new Map([...out].map(([k]) => [k, {}]))
  }
  if (
    !schema.properties ||
    (schema.additionalProperties !== undefined && schema.additionalProperties !== false)
  ) {
    return undefined
  }
  return new Map(Object.entries(schema.properties))
}

function findUnknown(
  value: unknown,
  schema: JsonSchema,
  path: string,
): { path: string; field: string; known: string[] } | undefined {
  if (Array.isArray(value)) {
    if (!schema.items) return undefined
    for (const [i, item] of value.entries()) {
      const hit = findUnknown(item, schema.items, `${path}[${i}]`)
      if (hit) return hit
    }
    return undefined
  }
  if (!value || typeof value !== 'object') return undefined
  const fields = knownFields(schema, value as Record<string, unknown>)
  if (!fields) return undefined
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const sub = fields.get(key)
    if (!sub) return { path, field: key, known: [...fields.keys()] }
    const hit = findUnknown(child, sub, path ? `${path}.${key}` : key)
    if (hit) return hit
  }
  return undefined
}

/**
 * The first field of a sheet op its schema does not have (`colour` for `color`), with
 * where it sits and the fields that would be right there; undefined when every field is
 * known. Unknown fields were dropped without a word before (docs/spec/ai.md, Sheet ops).
 */
export function unknownOpField(
  op: Record<string, unknown>,
): { path: string; field: string; known: string[] } | undefined {
  if (!rawSchemas) {
    const json = z.toJSONSchema(workbookOperationSchema, {
      io: 'input',
      unrepresentable: 'any',
    }) as JsonSchema
    rawSchemas = new Map()
    for (const variant of json.oneOf ?? json.anyOf ?? []) {
      const name = variant.properties?.op?.const
      if (typeof name === 'string') rawSchemas.set(name, variant)
    }
  }
  const schema = typeof op.op === 'string' ? rawSchemas.get(op.op) : undefined
  return schema ? findUnknown(op, schema, '') : undefined
}
