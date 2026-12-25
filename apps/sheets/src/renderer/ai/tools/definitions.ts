// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The workbook tool definitions the model sees, and their read limits (ai/tools.ts). */
import type { AgentToolDef } from '@gladoffice/agent-core'
import { guideTool } from '@gladoffice/platform/op-catalog'
import { GUIDE_TOPICS } from '../guides'

export const MAX_READ_ADDRESSES = 100
/** Max cells per streamed block; the App's ensureRangeLoaded enforces it too. */
export const MAX_READ_RANGE_CELLS = 2000
export const MAX_AGGREGATE_CELLS = 1_000_000
export const MAX_AGGREGATE_TOP_VALUES = 50
export const DEFAULT_AGGREGATE_TOP_VALUES = 10
/** Read-back after write: max number of formula cells whose results are read back */
export const MAX_READBACK_FORMULAS = 10
/** Read-back after write: wait time (ms) for Univer's async formula recalc */
export const FORMULA_RECALC_DELAY_MS = 300
export const MAX_READ_FORMAT_CELLS = 200
export const MAX_FIND_RESULTS = 200
export const DEFAULT_FIND_RESULTS = 50

export const WORKBOOK_TOOLS: AgentToolDef[] = [
  {
    name: 'get_workbook_context',
    description:
      'Get a workbook overview: all sheets (id/name/data-extent rows-columns), active sheet, current selection, known non-empty cell addresses. ' +
      'For data-size questions (how many rows / how much data), answer from the data extent here instead of reading block by block; use read_range or read_cells when concrete values are needed.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_range',
    description:
      'Read current values/formulas by rectangular range, returning a grid with row numbers and column letters. ' +
      'The requested range is not the worksheet data extent: never infer total row or record count from its ending row; use get_workbook_context. ' +
      'This is the preferred way to read data; max 2000 cells — read larger regions in multiple calls. ' +
      "A leading ' marks a number stored as text ('210): SUM and SUMIF skip it; the ' is not part of the text.",
    inputSchema: {
      type: 'object',
      properties: {
        range: {
          type: 'string',
          description: 'Range like "A1:D20"; a single cell like "B2" is also accepted',
        },
        sheetId: {
          type: 'string',
          description:
            'Sheet to read from (id from get_workbook_context); reads the active sheet when omitted',
        },
      },
      required: ['range'],
    },
  },
  {
    name: 'aggregate_range',
    description:
      'Compute statistics for a range without reading or modifying it cell by cell: non-empty count, distinct-value count, ' +
      'numeric sum/average/min/max, and the most frequent values. Handles very large ranges (up to 1,000,000 cells) efficiently. ' +
      'ALWAYS use this for questions like "how many distinct suppliers/customers", value distributions, or column totals on large sheets — ' +
      'never loop read_range over big data and never write COUNTIF/SUMPRODUCT distinct-count formulas (they are rejected as too expensive). ' +
      'Aggregate one column at a time for meaningful distinct counts. ' +
      'For a conditional total (SUMIF/COUNTIF/AVERAGEIF) pass where: only rows whose cell in where.column equals where.equals count — never copy or extract rows to compute it.',
    inputSchema: {
      type: 'object',
      properties: {
        where: {
          type: 'object',
          description:
            'Criteria: {column: "D", equals: "North"} (text compared case-insensitively); range must then be one column',
          properties: {
            column: { type: 'string' },
            equals: { type: ['string', 'number', 'boolean'] },
          },
          required: ['column', 'equals'],
        },
        range: {
          type: 'string',
          description: 'Range like "D2:D88588" (typically one column, excluding the header)',
        },
        sheetId: {
          type: 'string',
          description: 'Target sheet id; the active sheet when omitted',
        },
        topValues: {
          type: 'number',
          description: 'How many most-frequent values to return (0-50, default 10)',
        },
      },
      required: ['range'],
    },
  },
  guideTool(GUIDE_TOPICS),
  {
    name: 'read_formats',
    description:
      'Read explicit cell formats in a range (bold/italic/underline/colors/number format/alignment/borders); only formatted cells are returned. ' +
      'Use when you need to "reuse the format from somewhere" or inspect current formatting; max 200 cells.',
    inputSchema: {
      type: 'object',
      properties: {
        range: { type: 'string', description: 'Range like "A1:D20"' },
        sheetId: {
          type: 'string',
          description:
            'Sheet to read from (id from get_workbook_context); reads the active sheet when omitted',
        },
      },
      required: ['range'],
    },
  },
  {
    name: 'read_sheet_features',
    description:
      "Read a worksheet's feature state: AutoFilter (range and column criteria), conditional formatting rules, data validation rules, defined names, " +
      'freeze panes, hidden/protected status, Excel tables (name, range, columns), shapes and images, and page setup pending save this session. ' +
      'Read the current state before modifying or clearing any of these existing settings — never change them blindly.',
    inputSchema: {
      type: 'object',
      properties: {
        sheetId: {
          type: 'string',
          description: 'Target sheet id; reads the active sheet when omitted',
        },
      },
      required: [],
    },
  },
  {
    name: 'read_cells',
    description:
      'Read current values/formulas of specific scattered cells (use read_range for contiguous regions). Always read the affected cells before writing — never assume their contents. ' +
      "A leading ' marks a number stored as text, as in read_range.",
    inputSchema: {
      type: 'object',
      properties: {
        addresses: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of cell addresses, e.g. ["A1","B2"], max 100',
        },
        sheetId: {
          type: 'string',
          description:
            'Sheet to read from (id from get_workbook_context); reads the active sheet when omitted',
        },
      },
      required: ['addresses'],
    },
  },
  {
    name: 'find_cells',
    description:
      'Search the whole workbook (or one sheet) for cells whose value or formula matches a query; returns Sheet!Address with the cell content. ' +
      'Plain text matches as a case-insensitive substring; regex=true treats the query as a case-insensitive JavaScript regex; ' +
      'errors_only=true finds formula error cells (#REF!, #DIV/0!, #VALUE!, #NAME?, #N/A, #NUM!, #NULL!) and query may then be omitted. ' +
      'For formula cells the matched value is the last calculated value. Prefer this over paging read_range when locating data or auditing errors.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Text or regex to find; may be omitted only when errors_only=true',
        },
        regex: {
          type: 'boolean',
          description: 'Treat query as a JavaScript regex (default false)',
        },
        look_in: {
          type: 'string',
          enum: ['values', 'formulas', 'both'],
          description: 'What to match against (default both)',
        },
        sheetId: {
          type: 'string',
          description: 'Restrict the search to one sheet; searches every sheet when omitted',
        },
        errors_only: {
          type: 'boolean',
          description: 'Find cells whose calculated value is a formula error (default false)',
        },
        max_results: {
          type: 'integer',
          description: `Maximum matches returned, default ${DEFAULT_FIND_RESULTS}, max ${MAX_FIND_RESULTS}`,
        },
      },
      required: [],
    },
  },
  {
    name: 'select_range',
    description:
      "Select a range in the grid and scroll the user's view to it, activating its sheet. " +
      'Pure view navigation — changes no data, but it does replace whatever the user had selected. ' +
      'Use it only when they asked to be moved ("take me there", "select those rows"); to merely point at a ' +
      'location, cite it as [C42](sheetnav://C42) in your reply and let them click.',
    inputSchema: {
      type: 'object',
      properties: {
        range: {
          type: 'string',
          description: 'Range like "A1:D20"; a single cell is also accepted',
        },
        sheetId: { type: 'string', description: 'Target sheet id; defaults to the active sheet' },
      },
      required: ['range'],
    },
  },
  {
    name: 'trace_precedents',
    description:
      'List the cells/ranges a formula reads (its precedents) with their current values, flagging any precedent that itself holds an error value — ' +
      'the first step when diagnosing a broken formula ("why is C10 #DIV/0!?"). Depth 1; call again on a suspect precedent to walk further up the chain. ' +
      'Defined names are not expanded — resolve them via read_sheet_features and trace their ranges directly.',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Formula cell to audit, e.g. "C10"' },
        sheetId: {
          type: 'string',
          description: 'Sheet the cell lives on; defaults to the active sheet',
        },
      },
      required: ['address'],
    },
  },
  {
    name: 'trace_dependents',
    description:
      'Find every formula in the workbook (all sheets) that reads a given cell — its dependents. ' +
      'Use before changing or deleting a cell to see what would break, or to follow how an error value propagates downstream. ' +
      'Dependents that reach the cell only through a defined name are not detected.',
    inputSchema: {
      type: 'object',
      properties: {
        address: { type: 'string', description: 'Target cell, e.g. "B2"' },
        sheetId: {
          type: 'string',
          description: 'Sheet the cell lives on; defaults to the active sheet',
        },
      },
      required: ['address'],
    },
  },
  {
    name: 'propose_operations',
    description:
      'Submit a batch of change operations, applied to the workbook immediately (the user can roll back with the [Undo] button or ⌘Z). Basic operations: ' +
      '{op:"setCell",sheetId,address,value} | {op:"setFormula",sheetId,address,formula(starts with =)} | ' +
      '{op:"clearCell",sheetId,address} | {op:"renameSheet",sheetId,name}. ' +
      'Field definitions for the remaining operations live in the guides — read guide <topic> before using them: ' +
      'writing(setRange/fillRange/copyRange/moveRange/convertToValues/clearRange/findReplace) | formatting(formatRange/applyCellStyle/setTheme) | ' +
      'layout(sortRange/mergeCells/unmergeCells/setRowHeight/setColWidth/autofitRowHeight/autofitColWidth/setRowsHidden/setColsHidden/groupRows/groupCols/setFreeze/setPageSetup) | ' +
      'structure(insertRows/deleteRows/insertCols/deleteCols/insertCells/deleteCells/addSheet/deleteSheet/' +
      'duplicateSheet/setSheetHidden/moveSheet/protectSheet/protectWorkbook/setAllowEditRanges/setTabColor) | ' +
      'charts(addChart/editChart/deleteVisual/addSparkline/addShape/editShape/addImage) | ' +
      'pivot(addPivot/editPivot/refreshPivot) | ' +
      'table(addTable/addTableRow/addTableColumn/deleteTableRow/deleteTableColumn/deleteTable) | ' +
      'data(setHyperlink/setFilter/clearFilter/reapplyFilter/setFilterCriteria/addConditionalFormat/' +
      'clearConditionalFormats/setDataValidation/setNote/addDefinedName/deleteDefinedName/removeDuplicates/textToColumns/subtotal/goalSeek/setCalculationMode/calculate/setDocumentInfo, the last alone in its batch). ' +
      'Limits: structural operations (row/column/cell insert-delete, subtotal, sheet add/delete/duplicate/move/hide) cannot share a batch with other classes; at most 2000 expanded cell changes — ' +
      'except the range-level bulk ops fillRange / copyRange / moveRange / convertToValues / clearRange / findReplace / sortRange / formatRange, which take up to 200,000 cells each ' +
      '(use fillRange to fill a formula or pattern down a whole column instead of huge setRange batches, ' +
      'copyRange to duplicate a large block once (its paste/transpose fields are Paste Special), convertToValues to freeze formulas into their computed values); ' +
      'sheetId must be an id returned by get_workbook_context.',
    inputSchema: {
      type: 'object',
      properties: {
        operations: {
          type: 'array',
          items: { type: 'object' },
          description: 'Array of operations in the workbook DSL discriminated-union format',
        },
        summary: { type: 'string', description: 'One-sentence summary of this batch of changes' },
      },
      required: ['operations', 'summary'],
    },
  },
]
