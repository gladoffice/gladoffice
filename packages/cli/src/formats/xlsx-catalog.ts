// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { workbookOperationSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { sheetOpEntries, sheetOpName } from '@gladoffice/sheets-core/op-catalog'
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
import { TEXTS_OP, writeTextsEntry } from './office-texts'

/** Presentation order of the guide; a test asserts every supported op sits in exactly one group. */
export const SHEET_OP_GROUPS: Record<string, readonly string[]> = {
  content: [
    'setCell',
    'setFormula',
    'setRange',
    'clearCell',
    'clearRange',
    'fillRange',
    'copyRange',
    'moveRange',
    'findReplace',
    'sortRange',
    'convertToValues',
    'removeDuplicates',
    'textToColumns',
  ],
  format: [
    'formatRange',
    'applyCellStyle',
    'addConditionalFormat',
    'clearConditionalFormats',
    'setDataValidation',
  ],
  layout: [
    'mergeCells',
    'unmergeCells',
    'setRowHeight',
    'setColWidth',
    'setRowsHidden',
    'setColsHidden',
    'groupRows',
    'groupCols',
    'setFreeze',
    'setFilter',
    'setFilterCriteria',
    'clearFilter',
    'reapplyFilter',
    'setPageSetup',
    'protectSheet',
    'protectWorkbook',
    'setTabColor',
  ],
  data: [
    'setHyperlink',
    'setNote',
    'addDefinedName',
    'deleteDefinedName',
    'addTable',
    'addTableRow',
    'addTableColumn',
    'deleteTableRow',
    'deleteTableColumn',
    'deleteTable',
    'addPivot',
    'deletePivot',
    'subtotal',
  ],
  visuals: [
    'addChart',
    'editChart',
    'addImage',
    'addShape',
    'editShape',
    'deleteVisual',
    'setAltText',
    'addSparkline',
  ],
  structure: [
    'insertRows',
    'deleteRows',
    'insertCols',
    'deleteCols',
    'addSheet',
    'deleteSheet',
    'renameSheet',
    'duplicateSheet',
    'moveSheet',
    'setSheetHidden',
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
  setCell:
    'a string value starting with "=" is written as a formula; type: "text" keeps such a string as literal cell text',
  setRange: 'start is the top-left cell; range, when given instead, must match the values grid',
  formatRange:
    'null clears a property; colors are #RRGGBB or theme slots ("accent1", "accent1+40%", "dk2-25%", {theme, tint}) that follow the workbook theme; fill = {pattern, fg, bg?} or {gradient: {angle?, stops}}; border type outline draws only the outer edges of the range (Thick Box Border = outline + style medium), none removes all borders; underlineStyle single or double sets the underline in that style; justifyLastLine only with horizontalAlign distributed; locked / hidden act once the sheet is protected',
  applyCellStyle: 'a Cell Styles gallery style, as formatRange patches',
  addConditionalFormat:
    'adds to the rules the sheet already has (clearConditionalFormats first to start over); format = {fillColor?, fontColor?, bold?, italic?}; thresholds (colorScale min/mid/max, dataBar min/max, iconSet thresholds) = {type, value?}: min and max take no value, percent and percentile 0-100, formula "=…"; iconSet thresholds: one per icon above the lowest, ascending, default an even percent split',
  clearConditionalFormats:
    'removes every rule of the sheet; later addConditionalFormat ops in the batch rebuild from scratch. With range: deletes every rule touching it, each with all its ranges',
  setDataValidation:
    "adds to the rules the sheet already has; on a range that has one it replaces it, null removes it; number, date and textLength take an operator, value2 only and always with between / notBetween; every kind takes ignoreBlank, inputTitle, inputMessage, errorStyle, errorTitle and errorMessage (the dialog's Input Message and Error Alert)",
  setFreeze: '0/0 unfreezes',
  setTabColor: 'null removes the color',
  protectSheet:
    "allow: what stays permitted; what it leaves out is as Excel's dialog starts (cells can be selected, the rest is locked), without allow a sheet keeps the permissions it has. No password: a sheet protected with one is refused",
  protectWorkbook: 'locks the sheet structure; no password',
  setFilterCriteria:
    'needs a filter; other columns keep their criteria; tableName picks a table where several filters have the column (also in clearFilter and reapplyFilter); values (null clears the column) or conditions, Advanced Filter: "> 100" = {filters: [{operator: greaterThan, value: "100"}]}, two joined by and (default: or)',
  setPageSetup:
    'paperSize 9 = A4, 1 = Letter; scale and fitToWidth/fitToHeight are exclusive; margins normal|wide|narrow; printArea/printTitles/header/footer null clears; rowBreaks/colBreaks replace the manual breaks',
  addPivot:
    'sourceRange first row = field names; the output is written as cells at targetCell (must be empty) plus a native pivot Excel can refresh; targetSheet must already exist in the file; not in a batch with sheet or row/column ops',
  deletePivot:
    'by cell or name; its cells are cleared with it (clearRange over a pivot is refused) and its charts stay as ordinary charts',
  addSparkline:
    'one sparkline per row of dataRange (at most 200 rows per op), in the column right of it unless targetCell; type line|column|stacked',
  convertToValues:
    'replaces the formulas in range with the values the workbook engine computes; cells that evaluate to an error keep their formula',
  setColWidth: 'px',
  setRowHeight: 'pt',
  addDefinedName: 'ref like "Sheet1!$A$2:$A$9"; not in a batch with sheet or row/column ops',
  deleteDefinedName: 'not in a batch with sheet or row/column ops',
  addTable:
    'first row = unique, non-empty column names; not in a batch with row/column, merge or size ops on the same sheet',
  addChart:
    'header row and a leading category column are detected; columns ["A","D"] charts only those of dataRange instead, the labels first, then a series each; the chart lands two columns right of the data unless anchorCell',
  editChart:
    'chartPath: a chart id from sheet read (features.charts, v1-2) or its part (xl/charts/chart1.xml); seriesData [{index, name?, valuesRange?, categoriesRange?, sheet?, remove?}] renames or repoints series index, remove: true drops it, an index past the last adds one (needs valuesRange), following the previous plot and axis in a bar and line combo; switchRowColumn: true swaps series and categories (1–24) in a separate edit using current values without range links; valueAxis {min?, max?, majorUnit?} sets the value axis, null resets one to automatic; seriesAxis {"1": "secondary"|"primary"}, trendlines {"0": "linear"|{type: "linear"|"exponential"|"logarithmic"|"power"|"polynomial"|"movingAverage", order? (polynomial, 2–6), period? (movingAverage), showEquation?, showRSquared?}|"none"} and errorBars {"0": {type: "standardError"|"standardDeviation"|"percentage"|"fixedValue", value?, direction?: "both"|"plus"|"minus"}|"none"} are keyed by series index',
  addImage:
    'path is a local file (absolute or relative) or an https URL, or a picture the workbook had before the batch: visual:<id> (features.visuals), cell:<address> of the same sheet (features.cellPictures); placement inCell makes the picture the content of anchorCell; to move one, follow with deleteVisual or clearCell',
  addShape: 'shapeType "textbox" for a text box',
  editShape:
    'visualId: a shape id from sheet read (features.visuals); text replaces its text (a line per paragraph), fillColor its fill, anchorCell moves it keeping its size',
  setAltText:
    'visualId: as in deleteVisual; text is what a screen reader says of it, decorative: true that it says nothing; give one of them',
  deleteVisual:
    'visualId: a picture or shape id from sheet read (features.visuals), or a chart id or part (features.charts)',
  addTableRow:
    'tableName from sheet read (features.tables); inserts whole sheet rows before data row `row` (1-based under the header), after the last data row when omitted; later ops address the shifted grid',
  addTableColumn:
    'inserts whole sheet columns before table column `column`, after the last when omitted; columnName goes into the header (Name2, Name3… for more); after rows or columns added past a table end, no other row/column op of that sheet in the batch',
  deleteTableRow: 'deletes whole sheet rows; the table keeps at least one data row',
  deleteTableColumn: 'deletes whole sheet columns; the table keeps at least one column',
  deleteTable:
    'turns the table back into a plain range (cells and formats stay); refused while a formula, defined name or pivot reads it by name',
  sortRange:
    'The first key (byColumn and order) is primary. Later keys in thenBy break ties. Exact ties keep their original order. Entire rows in the selected range move together, with their formats, notes and links; validations and conditional formats stay where they are. hasHeader keeps the first row in place; formulas that stay in their own row (a row total =SUM(B2:D2)) move with their rows, one that refers to another row of the block is refused. Texts follow the language of this computer\'s region, "item 2" before "item 10"',
  removeDuplicates: 'keeps each first row (columns: which decide); kept rows move up as values',
  textToColumns:
    'splits one column at the delimiter into the cells to its right (overwritten); numeric fields become numbers',
  subtotal:
    'range starts with its header row; inserts a "<value> Total" row after each group and a Grand Total row, so later ops address the shifted grid',
  groupRows:
    'group/ungroup move the outline level by one (0-7); hide_detail/show_detail hide or show the span and mark the next row as its summary',
  copyRange:
    'paste values|formulas|formats and transpose are Paste Special; formats need the app; refused over cells of an array formula or a data table, except paste values',
  moveRange:
    'cuts source and pastes at target, which may overlap it; references follow the cells, and moved formulas keep what they read; sourceSheet for another sheet',
  duplicateSheet: 'the copy is cloned from the file; cell edits of the same batch are not in it',
}

/**
 * One op each (JSON), shown under its group in the guide; every group has one, and each passes
 * a dry run on a book made from a table (tests/guide-completeness.test.ts).
 */
const EXAMPLES: Record<string, readonly string[]> = {
  sortRange: [
    '{"op":"sortRange","range":"A1:C7","hasHeader":true,"byColumn":"B","order":"asc","thenBy":[{"column":"C","order":"desc"}]}',
  ],
  setFormula: ['{"op":"setFormula","address":"D2","formula":"=B2*C2"}'],
  setRange: ['{"op":"setRange","start":"A5","values":[["Fig",4,1.2]]}'],
  formatRange: [
    '{"op":"formatRange","range":"A1:C1","format":{"bold":true,"fillColor":"accent1+40%"}}',
  ],
  addConditionalFormat: [
    '{"op":"addConditionalFormat","range":"B2:B4","rule":{"kind":"number","operator":"greaterThan","value":3,"format":{"fillColor":"#FFF2CC"}}}',
  ],
  setFreeze: ['{"op":"setFreeze","rows":1,"columns":0}'],
  setColWidth: ['{"op":"setColWidth","column":"A","widthPx":120}'],
  setPageSetup: [
    '{"op":"setPageSetup","orientation":"landscape","paperSize":9,"fitToWidth":1,"fitToHeight":0}',
  ],
  protectSheet: [
    '{"op":"protectSheet","protected":true,"allow":{"sort":true,"autoFilter":true,"formatCells":true}}',
  ],
  setNote: ['{"op":"setNote","address":"C1","text":"Unit price in EUR"}'],
  addTable: ['{"op":"addTable","range":"A1:C4","name":"Fruit"}'],
  addChart: ['{"op":"addChart","chartType":"column","dataRange":"A1:B4","title":"Quantity"}'],
  insertRows: ['{"op":"insertRows","row":2,"count":1}'],
  addSheet: ['{"op":"addSheet","name":"Summary"}'],
}

const HEADER = [
  'Excel ops (`gladoffice sheet apply --ops`): a JSON array; every entry has "op". Address a worksheet with',
  '"sheet": "<name>" (omitted = the active sheet; `gladoffice sheet read` lists names). Ranges are A1:D9,',
  'rows are 1-based, columns are letters. Strings starting with "=" are formulas.',
  'A date written as text stays text. A date is its day number with a number format: 2026-01-15 is 46037',
  '(1462 less in a workbook with the 1904 date system), and formatRange gives the cell',
  'format.numberFormat "yyyy-mm-dd".',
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
  'or row/column ops. No formula result is written: a batch that changes values, formulas, rows, columns, sheets,',
  'names, tables, pivots, filters or links leaves every formula without its stored result and sets fullCalcOnLoad;',
  'styles or metadata alone keep them. sheet read computes them. Formulas a batch writes are checked by the engine:',
  'functions it lacks are named (warning formulas_not_cached), one it cannot parse apart (warning formula_error);',
  'a manually calculated workbook gets manual_calculation (README, Formula engine limits). A formula over a whole',
  'range such as =B2:B5*2 spills in Excel. Use =@B2:B5*2 for one value.',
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
    if (typeof name === 'string') out.set(sheetOpName(name), cliSurface(variant))
  }
  return out
}

/** The app addresses sheets by id; the CLI takes the name, defaulting to the active sheet. */
function cliSurface(schema: JsonSchema, nested = false): JsonSchema {
  const engineOp = schema.properties?.op?.const
  const op = typeof engineOp === 'string' ? sheetOpName(engineOp) : undefined
  const properties: Record<string, JsonSchema> = {}
  for (const [key, value] of Object.entries(schema.properties ?? {})) {
    if (key === 'op' && op) {
      properties.op = { ...value, const: op }
    } else if (key === 'sheetId') {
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
      .filter((k) => k !== 'sheetId')
      .map((k) =>
        k === 'sourceSheetId' ? 'sourceSheet' : k === 'targetSheetId' ? 'targetSheet' : k,
      ),
  }
}

let cached: OpCatalog | undefined

export function sheetCatalog(): OpCatalog {
  if (cached) return cached
  const schemas = opSchemas()
  const names = new Map<string, (typeof sheetOpEntries)[number]>(
    sheetOpEntries.map((entry) => [entry.op, entry]),
  )
  const ops: OpEntry[] = []
  const groups = Object.entries(SHEET_OP_GROUPS).map(([name, groupOps]) => {
    for (const op of groupOps) {
      const schema = schemas.get(op)
      if (!schema) throw new Error(`sheet op catalog: ${op} has no schema`)
      ops.push({
        op,
        ...names.get(op),
        group: name,
        signature: signatureFromSchema(schema),
        ...(NOTES[op] ? { note: NOTES[op] } : {}),
        schema,
        ...(EXAMPLES[op] ? { examples: [...EXAMPLES[op]] } : {}),
      })
    }
    return { name, summary: GROUP_SUMMARIES[name], ops: [...groupOps] }
  })
  const refused = Object.keys(REFUSED_DSL_OPS)
  for (const op of refused) {
    const schema = schemas.get(op)
    ops.push({
      op,
      ...names.get(op),
      group: 'editor-only',
      signature: schema ? signatureFromSchema(schema) : '{}',
      available: false,
      reason: REFUSED_DSL_OPS[op]!,
    })
  }
  // written by sheet apply itself: the file's Info (docs/spec/document-info.md, CLI and MCP) and a
  // translation of its texts (docs/spec/translate-document.md, Outside agents)
  ops.push(docInfoEntry('data'), writeTextsEntry('data'))
  groups.find((g) => g.name === 'data')!.ops.push(DOC_INFO_OP, TEXTS_OP)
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
      if (typeof name === 'string') rawSchemas.set(sheetOpName(name), variant)
    }
  }
  const schema = typeof op.op === 'string' ? rawSchemas.get(op.op) : undefined
  return schema ? findUnknown(op, schema, '') : undefined
}
