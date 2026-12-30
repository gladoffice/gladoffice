// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The workbook DSL as an AgentSkill tool set: read-only context/reader tools
 * and one propose tool. Mirrors the docx skill's read-before-write discipline
 * (get_document_context / read_blocks / replace_blocks), but the mutating
 * tool never touches the workbook directly — it only computes a ChangePlan
 * and hands it to the SAME plan/apply path the manual flow uses, which now
 * auto-applies immediately (undo via ⌘Z / inline button covers everything;
 * the preview card only remains as a manual fallback when apply fails).
 * The tool definitions, context types and formatters live in ai/tools/.
 */
import { z } from 'zod'
import type { AgentToolCall } from '@gladoffice/agent-core'
import { sheetOpDiagnostic } from '@gladoffice/sheets-core/op-catalog'
import {
  workbookOperationSchema,
  describeOperationErrors,
  type WorkbookOperation,
  copyTargetBounds,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import {
  parseRange,
  rangeCellCount,
  columnLabel,
  formatAddress,
  parseAddress,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { CellScalar } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { t } from '../i18n/locale'
import { formatRangeAggregate } from './aggregate'
import { readGuide } from '@gladoffice/platform/op-catalog'
import { GUIDE_TOPICS } from './guides'
import type {
  SheetsSkillDeps,
  FindCellsOptions,
  FindCellsOutcome,
  SelectRangeOutcome,
  TracePrecedentsOutcome,
  TraceDependentsOutcome,
} from './tools/types'
import {
  MAX_READ_RANGE_CELLS,
  MAX_AGGREGATE_CELLS,
  MAX_AGGREGATE_TOP_VALUES,
  DEFAULT_AGGREGATE_TOP_VALUES,
  MAX_READ_FORMAT_CELLS,
  MAX_READ_ADDRESSES,
  MAX_FIND_RESULTS,
  DEFAULT_FIND_RESULTS,
  FORMULA_RECALC_DELAY_MS,
  MAX_READBACK_FORMULAS,
} from './tools/definitions'
import {
  type ToolExecution,
  buildWorkbookContext,
  fail,
  parseReadSheetId,
  escapeCellText,
  formatCellScalar,
  describeFormatState,
  clampToExtent,
  RANGE_NOT_LOADED,
  parseAuditAddress,
  formatPlanSummary,
} from './tools/format'
import { sheetOperationsForEngine } from './op-aliases'

export function executeWorkbookTool(
  call: AgentToolCall,
  deps: SheetsSkillDeps,
): ToolExecution | Promise<ToolExecution> {
  switch (call.name) {
    case 'get_workbook_context':
      return {
        output: buildWorkbookContext(deps),
        mutated: false,
        summary: t('aiToolWorkbookContext'),
      }

    case 'read_range': {
      const raw = call.input.range
      if (typeof raw !== 'string' || !raw.trim())
        return fail(t('aiToolReadRange'), 'range must be a non-empty string')
      let bounds
      try {
        bounds = parseRange(raw.trim().toUpperCase())
      } catch {
        return fail(t('aiToolReadRange'), `Cannot parse range: ${raw}`)
      }
      if (rangeCellCount(bounds) > MAX_READ_RANGE_CELLS) {
        return fail(
          t('aiToolReadRange'),
          `The range contains more than ${MAX_READ_RANGE_CELLS} cells; read it in multiple calls`,
        )
      }
      const info = deps.getActiveSheetInfo()
      const parsedSheet = parseReadSheetId(call.input, info, t('aiToolReadRange'))
      if ('fail' in parsedSheet) return parsedSheet.fail
      const sheetId = parsedSheet.sheetId
      const target = info.sheets.find((sheet) => sheet.id === (sheetId ?? info.sheetId))
      // Cells past the data extent are empty: an empty answer, not an error.
      let clipped = ''
      if (target?.rows !== undefined && target.columns !== undefined) {
        const requested = raw.trim().toUpperCase()
        const empty = (output: string): ToolExecution => ({
          output,
          mutated: false,
          summary: t('aiToolReadRangeOf', { range: requested }),
        })
        if (target.rows === 0 || target.columns === 0)
          return empty(`The worksheet has no data: every cell of ${requested} is empty.`)
        const extent = `A1:${columnLabel(target.columns - 1)}${target.rows}`
        if (bounds.startRow >= target.rows || bounds.startColumn >= target.columns)
          return empty(
            `${requested} is outside the worksheet data extent ${extent}: every cell there is empty.`,
          )
        if (bounds.endRow >= target.rows || bounds.endColumn >= target.columns) {
          bounds = {
            ...bounds,
            endRow: Math.min(bounds.endRow, target.rows - 1),
            endColumn: Math.min(bounds.endColumn, target.columns - 1),
          }
          clipped = `The part of ${requested} outside the worksheet data extent ${extent} is empty and left out.`
        }
      }
      const readBounds = bounds
      const executeRead = (): ToolExecution => {
        const bounds = readBounds
        const normalizedRange = `${formatAddress(bounds.startRow, bounds.startColumn)}:${formatAddress(bounds.endRow, bounds.endColumn)}`
        const metadata =
          target?.rows && target.columns
            ? `Read metadata: requested range ${normalizedRange}; authoritative worksheet data extent A1:${columnLabel(target.columns - 1)}${target.rows} (${target.rows} worksheet rows including any header). Do not infer total rows or records from the requested range.`
            : `Read metadata: requested range ${normalizedRange}; worksheet data extent is unknown. Do not infer total rows or records from the requested range.`
        const addresses: string[] = []
        for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
          for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
            addresses.push(formatAddress(row, column))
          }
        }
        const cells = deps.readCells(addresses, sheetId)
        const header = [
          '',
          ...Array.from({ length: bounds.endColumn - bounds.startColumn + 1 }, (_, offset) =>
            columnLabel(bounds.startColumn + offset),
          ),
        ].join('\t')
        const rows: string[] = [clipped ? `${metadata} ${clipped}` : metadata, header]
        for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
          const columns: string[] = [String(row + 1)]
          for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
            const cell = cells[formatAddress(row, column)]
            columns.push(
              cell
                ? cell.value === null
                  ? escapeCellText(cell.formula ?? '')
                  : formatCellScalar(cell)
                : '',
            )
          }
          rows.push(columns.join('\t'))
        }
        return {
          output: rows.join('\n'),
          mutated: false,
          summary: t('aiToolReadRangeOf', { range: raw.trim().toUpperCase() }),
        }
      }
      const loading = deps.ensureRangeLoaded?.(bounds, sheetId)
      if (loading instanceof Promise) {
        return loading.then((loaded) =>
          loaded
            ? executeRead()
            : fail(
                t('aiToolReadRange'),
                'The requested range could not be fully loaded; retry after workbook indexing completes.',
              ),
        )
      }
      if (loading === false) {
        return fail(
          t('aiToolReadRange'),
          'The requested range could not be fully loaded; retry after workbook indexing completes.',
        )
      }
      return executeRead()
    }

    case 'aggregate_range': {
      const raw = call.input.range
      if (typeof raw !== 'string' || !raw.trim())
        return fail(t('aiToolAggregate'), 'range must be a non-empty string')
      const rangeLabel = raw.trim().toUpperCase()
      let bounds
      try {
        bounds = parseRange(rangeLabel)
      } catch {
        return fail(t('aiToolAggregate'), `Cannot parse range: ${raw}`)
      }
      if (rangeCellCount(bounds) > MAX_AGGREGATE_CELLS) {
        return fail(
          t('aiToolAggregate'),
          `The range contains more than ${MAX_AGGREGATE_CELLS.toLocaleString('en-US')} cells; aggregate one column (or a smaller block) at a time.`,
        )
      }
      if (!deps.aggregateRange) {
        return fail(t('aiToolAggregate'), 'aggregate_range is not available in this context.')
      }
      const parsedSheet = parseReadSheetId(
        call.input,
        deps.getActiveSheetInfo(),
        t('aiToolAggregate'),
      )
      if ('fail' in parsedSheet) return parsedSheet.fail
      const sheetId = parsedSheet.sheetId
      let where: { column: number; equals: CellScalar } | undefined
      const rawWhere = call.input.where as { column?: unknown; equals?: unknown } | undefined
      if (rawWhere !== undefined) {
        const column =
          typeof rawWhere?.column === 'string' && /^[A-Za-z]{1,3}$/.test(rawWhere.column.trim())
            ? parseAddress(`${rawWhere.column.trim().toUpperCase()}1`).column
            : undefined
        const equals = rawWhere?.equals
        if (
          column === undefined ||
          !['string', 'number', 'boolean'].includes(typeof equals) ||
          bounds.startColumn !== bounds.endColumn
        )
          return fail(
            t('aiToolAggregate'),
            'where needs {column: a column letter, equals: a text, number or boolean}, and range must be one column.',
          )
        where = { column, equals: equals as CellScalar }
      }
      const topRaw = call.input.topValues
      const topValues =
        typeof topRaw === 'number' && Number.isFinite(topRaw)
          ? Math.min(Math.max(Math.floor(topRaw), 0), MAX_AGGREGATE_TOP_VALUES)
          : DEFAULT_AGGREGATE_TOP_VALUES
      const label = where
        ? `${rangeLabel} where column ${columnLabel(where.column)} = ${JSON.stringify(where.equals)}`
        : rangeLabel
      return deps.aggregateRange(sheetId, bounds, where).then((outcome) =>
        outcome.ok
          ? {
              output: formatRangeAggregate(label, outcome.aggregate, topValues),
              mutated: false,
              summary: t('aiToolAggregateOf', { range: rangeLabel }),
            }
          : fail(t('aiToolAggregate'), outcome.error),
      )
    }

    case 'guide': {
      const outcome = readGuide(GUIDE_TOPICS, call.input)
      if (outcome.isError) return fail(t('aiToolLoadGuide'), outcome.output)
      return {
        output: outcome.output,
        mutated: false,
        summary: t('aiToolLoadGuideOf', { names: String(call.input.topic) }),
      }
    }

    case 'read_formats': {
      const raw = call.input.range
      if (typeof raw !== 'string' || !raw.trim())
        return fail(t('aiToolReadFormats'), 'range must be a non-empty string')
      let bounds
      try {
        bounds = parseRange(raw.trim().toUpperCase())
      } catch {
        return fail(t('aiToolReadFormats'), `Cannot parse range: ${raw}`)
      }
      if (rangeCellCount(bounds) > MAX_READ_FORMAT_CELLS) {
        return fail(
          t('aiToolReadFormats'),
          `The range contains more than ${MAX_READ_FORMAT_CELLS} cells; read it in multiple calls`,
        )
      }
      const info = deps.getActiveSheetInfo()
      const parsedSheet = parseReadSheetId(call.input, info, t('aiToolReadFormats'))
      if ('fail' in parsedSheet) return parsedSheet.fail
      const sheetId = parsedSheet.sheetId
      const executeRead = (): ToolExecution => {
        const addresses: string[] = []
        for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
          for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
            addresses.push(formatAddress(row, column))
          }
        }
        const formats = deps.readFormats(addresses, sheetId)
        const lines = Object.entries(formats).map(
          ([address, format]) => `${address}: ${describeFormatState(format)}`,
        )
        return {
          output: lines.length > 0 ? lines.join('\n') : 'No explicit formats in this range.',
          mutated: false,
          summary: t('aiToolReadFormatsOf', { range: raw.trim().toUpperCase() }),
        }
      }
      const target = info.sheets.find((sheet) => sheet.id === (sheetId ?? info.sheetId))
      const ensureBounds = clampToExtent(bounds, target)
      const loading = ensureBounds ? deps.ensureRangeLoaded?.(ensureBounds, sheetId) : true
      if (loading instanceof Promise) {
        return loading.then((loaded) =>
          loaded ? executeRead() : fail(t('aiToolReadFormats'), RANGE_NOT_LOADED),
        )
      }
      if (loading === false) return fail(t('aiToolReadFormats'), RANGE_NOT_LOADED)
      return executeRead()
    }

    case 'read_sheet_features': {
      const info = deps.getActiveSheetInfo()
      const parsedSheet = parseReadSheetId(call.input, info, t('aiToolSheetFeatures'))
      if ('fail' in parsedSheet) return parsedSheet.fail
      const sheetId = parsedSheet.sheetId
      const executeRead = (): ToolExecution => ({
        output: deps.readSheetFeatures(sheetId),
        mutated: false,
        summary: t('aiToolSheetFeatures'),
      })
      // Filter/CF/validation/freeze models install on a sheet's first
      // stream-in; reading a never-loaded sheet would report false "none"s.
      const loading = deps.ensureRangeLoaded?.(
        { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 },
        sheetId,
      )
      if (loading instanceof Promise) {
        return loading.then((loaded) =>
          loaded ? executeRead() : fail(t('aiToolSheetFeatures'), RANGE_NOT_LOADED),
        )
      }
      if (loading === false) return fail(t('aiToolSheetFeatures'), RANGE_NOT_LOADED)
      return executeRead()
    }

    case 'read_cells': {
      const raw = call.input.addresses
      if (!Array.isArray(raw) || raw.length === 0)
        return fail(t('aiToolReadCells'), 'addresses must be a non-empty array')
      const info = deps.getActiveSheetInfo()
      const parsedSheet = parseReadSheetId(call.input, info, t('aiToolReadCells'))
      if ('fail' in parsedSheet) return parsedSheet.fail
      const sheetId = parsedSheet.sheetId
      const addresses = raw.slice(0, MAX_READ_ADDRESSES).map(String)
      const executeRead = (): ToolExecution => {
        const cells = deps.readCells(addresses, sheetId)
        const lines = addresses.map((addr) => {
          const cell = cells[addr]
          return `${addr}: ${cell ? formatCellScalar(cell) : '(unknown)'}`
        })
        return {
          output: lines.join('\n'),
          mutated: false,
          summary: t('aiToolReadCellsCount', { count: addresses.length }),
        }
      }
      const ensure = deps.ensureRangeLoaded
      if (!ensure) return executeRead()
      // Unstreamed cells read as empty, so the covering box of the addresses
      // is loaded first. Per-address fallback loads are NOT an option: the
      // loaded-range bookkeeping is a single rectangle per sheet, so each
      // load would evict the previous one and just-read cells would drop out
      // of the editable region again.
      let box: RangeBounds | null = null
      for (const addr of addresses) {
        let cell: RangeBounds
        try {
          cell = parseRange(addr.trim().toUpperCase())
        } catch {
          continue
        }
        box =
          box === null
            ? cell
            : {
                startRow: Math.min(box.startRow, cell.startRow),
                endRow: Math.max(box.endRow, cell.endRow),
                startColumn: Math.min(box.startColumn, cell.startColumn),
                endColumn: Math.max(box.endColumn, cell.endColumn),
              }
      }
      const target = info.sheets.find((sheet) => sheet.id === (sheetId ?? info.sheetId))
      const boundsBox = box === null ? null : clampToExtent(box, target)
      if (boundsBox === null) return executeRead()
      // Whether the box needs streaming at all (demo workbook, fully preloaded
      // import, session-added sheet) is the callback's call — it also rejects
      // boxes too large to stream as one block.
      return (async (): Promise<ToolExecution> => {
        if (!(await ensure(boundsBox, sheetId))) {
          return fail(
            t('aiToolReadCells'),
            'The requested cells could not be fully loaded — retry after workbook indexing completes; ' +
              `on streamed workbooks a scatter spanning more than ${MAX_READ_RANGE_CELLS} cells must be split into closer-together read_cells calls.`,
          )
        }
        return executeRead()
      })()
    }

    case 'find_cells': {
      const errorsOnly = call.input.errors_only === true
      const query = typeof call.input.query === 'string' ? call.input.query.trim() : ''
      if (!errorsOnly && !query) {
        return fail(
          t('aiToolFindCells'),
          'query must be a non-empty string (or set errors_only=true)',
        )
      }
      const lookInRaw = call.input.look_in
      const maxRaw = Number(call.input.max_results)
      const sheetIdRaw = call.input.sheetId
      const options: FindCellsOptions = {
        query,
        regex: call.input.regex === true,
        lookIn: lookInRaw === 'values' || lookInRaw === 'formulas' ? lookInRaw : 'both',
        errorsOnly,
        sheetId:
          typeof sheetIdRaw === 'string' && sheetIdRaw.trim() ? sheetIdRaw.trim() : undefined,
        maxResults:
          Number.isFinite(maxRaw) && maxRaw >= 1
            ? Math.min(Math.floor(maxRaw), MAX_FIND_RESULTS)
            : DEFAULT_FIND_RESULTS,
      }
      const finish = (result: FindCellsOutcome): ToolExecution => {
        if (result.error) return fail(t('aiToolFindCells'), result.error)
        const lines = result.matches.map(
          (match) => `${match.sheetName}!${match.address}: ${formatCellScalar(match)}`,
        )
        const header =
          result.matches.length === 0
            ? result.truncated
              ? 'No matching cells found in the scanned region, but the search stopped at the scan budget before covering the whole workbook — do NOT conclude there are no matches; narrow the query or scope with sheetId and retry.'
              : 'No matching cells found.'
            : `${result.matches.length} matching cell(s)` +
              (result.truncated
                ? ' (search stopped at the cap — more may exist; narrow the query or scope with sheetId):'
                : ':')
        if (result.incompleteSheets.length > 0) {
          lines.push(
            `Note: background indexing has not finished on ${result.incompleteSheets.join(', ')} — matches there may be missing; retry later if something expected is absent.`,
          )
        }
        return {
          output: [header, ...lines].join('\n'),
          mutated: false,
          summary: errorsOnly
            ? t('aiToolFindErrors', { count: result.matches.length })
            : t('aiToolFindCellsOf', { query, count: result.matches.length }),
        }
      }
      const outcome = deps.findCells(options)
      return outcome instanceof Promise ? outcome.then(finish) : finish(outcome)
    }

    case 'select_range': {
      const raw = call.input.range
      if (typeof raw !== 'string' || !raw.trim())
        return fail(t('aiToolSelectRange'), 'range must be a non-empty string')
      let bounds: RangeBounds
      try {
        bounds = parseRange(raw.trim().toUpperCase().replace(/\$/g, ''))
      } catch {
        return fail(t('aiToolSelectRange'), `Cannot parse range: ${raw}`)
      }
      const sheetIdRaw = call.input.sheetId
      const sheetId =
        typeof sheetIdRaw === 'string' && sheetIdRaw.trim() ? sheetIdRaw.trim() : undefined
      const normalized =
        bounds.startRow === bounds.endRow && bounds.startColumn === bounds.endColumn
          ? formatAddress(bounds.startRow, bounds.startColumn)
          : `${formatAddress(bounds.startRow, bounds.startColumn)}:${formatAddress(bounds.endRow, bounds.endColumn)}`
      const finish = (result: SelectRangeOutcome): ToolExecution => {
        if (!result.ok) return fail(t('aiToolSelectRange'), result.error ?? 'Selection failed')
        const label = `${result.sheetName ?? ''}!${normalized}`
        return {
          output: `Selected ${label} and scrolled it into view.`,
          mutated: false,
          summary: t('aiToolSelectRangeOf', { range: label }),
        }
      }
      const outcome = deps.selectRange(sheetId, bounds)
      return outcome instanceof Promise ? outcome.then(finish) : finish(outcome)
    }

    case 'trace_precedents': {
      const parsed = parseAuditAddress(call.input, t('aiToolTracePrecedents'))
      if ('fail' in parsed) return parsed.fail
      const finish = (result: TracePrecedentsOutcome): ToolExecution => {
        if (result.error) return fail(t('aiToolTracePrecedents'), result.error)
        const summary = t('aiToolTracePrecedentsOf', { address: parsed.address })
        if (!result.formula) {
          return {
            output: `${parsed.address} is not a formula cell; value: ${formatCellScalar({ value: result.value ?? null })}. Nothing to trace upstream — use trace_dependents to see what reads it.`,
            mutated: false,
            summary,
          }
        }
        const lines = [
          `${parsed.address} = ${formatCellScalar({ value: result.value ?? null, formula: result.formula })}`,
          `Reads ${result.refs.length}${result.truncatedRefs ? '+' : ''} reference(s):`,
        ]
        for (const ref of result.refs) {
          if (ref.external) {
            lines.push(
              `- ${ref.label}: external/unresolved reference (another workbook or unknown sheet)`,
            )
            continue
          }
          const shown = ref.samples
            .map((sample) => `${sample.address}=${formatCellScalar(sample)}`)
            .join('; ')
          const rest = ref.cellCount - ref.samples.length
          lines.push(
            `- ${ref.label} (${ref.cellCount} cell(s))${ref.hasError ? ' ⚠️ contains error values' : ''}: ${shown}${rest > 0 ? `; …${rest} more` : ''}`,
          )
        }
        if (result.truncatedRefs) {
          lines.push('Note: the formula has more references than shown here.')
        }
        if (result.usesNames) {
          lines.push(
            'Note: the formula also uses defined names — list them with read_sheet_features and trace their ranges directly.',
          )
        }
        return { output: lines.join('\n'), mutated: false, summary }
      }
      const outcome = deps.tracePrecedents(parsed.sheetId, parsed.address)
      return outcome instanceof Promise ? outcome.then(finish) : finish(outcome)
    }

    case 'trace_dependents': {
      const parsed = parseAuditAddress(call.input, t('aiToolTraceDependents'))
      if ('fail' in parsed) return parsed.fail
      const finish = (result: TraceDependentsOutcome): ToolExecution => {
        if (result.error) return fail(t('aiToolTraceDependents'), result.error)
        const summary = t('aiToolTraceDependentsOf', {
          address: parsed.address,
          count: result.dependents.length,
        })
        const lines =
          result.dependents.length === 0
            ? [
                `No formulas read ${parsed.address}. (Dependents that reach it only through a defined name are not detected.)`,
              ]
            : [
                `${result.dependents.length}${result.truncated ? '+' : ''} formula cell(s) read ${parsed.address}:`,
                ...result.dependents.map(
                  (dep) =>
                    `- ${dep.sheetName}!${dep.address} = ${formatCellScalar({ value: dep.value, formula: dep.formula })}`,
                ),
              ]
        if (result.truncated) {
          lines.push('Note: stopped at the result cap — more dependents exist.')
        }
        if (result.incompleteSheets.length > 0) {
          lines.push(
            `Note: background indexing has not finished on ${result.incompleteSheets.join(', ')} — dependents there may be missing.`,
          )
        }
        return { output: lines.join('\n'), mutated: false, summary }
      }
      const outcome = deps.traceDependents(parsed.sheetId, parsed.address)
      return outcome instanceof Promise ? outcome.then(finish) : finish(outcome)
    }

    case 'propose_operations': {
      let rawOps: unknown
      try {
        const info = deps.getActiveSheetInfo()
        rawOps = sheetOperationsForEngine(call.input.operations, info.sheets, info.visuals)
      } catch (error) {
        return fail(t('aiToolPropose'), (error as Error).message)
      }
      const summaryInput = call.input.summary
      if (!Array.isArray(rawOps) || rawOps.length === 0) {
        return fail(t('aiToolPropose'), 'operations must be a non-empty array')
      }
      if (typeof summaryInput !== 'string' || !summaryInput.trim()) {
        return fail(t('aiToolPropose'), 'summary must not be empty')
      }
      const parsedOps = z.array(workbookOperationSchema).safeParse(rawOps)
      if (!parsedOps.success) {
        return fail(
          t('aiToolPropose'),
          sheetOpDiagnostic(describeOperationErrors(rawOps, parsedOps.error)),
        )
      }
      const operations: WorkbookOperation[] = parsedOps.data
      const outcome = deps.proposeOperations(operations, summaryInput.trim())
      if (!outcome.ok) {
        return fail(
          t('aiToolPropose'),
          `Rejected — none of the ${operations.length} operation(s) were applied (a batch is all-or-nothing): ${sheetOpDiagnostic(outcome.error)}`,
        )
      }
      const summary = summaryInput.trim()
      const finish = (
        appliedNotices: readonly string[] = [],
      ): ToolExecution | Promise<ToolExecution> => {
        const notes = [...outcome.plan.warnings, ...appliedNotices]
        const warnings =
          notes.length > 0 ? `\nNote: ${notes.map(sheetOpDiagnostic).join('; ')}` : ''
        const opCount =
          outcome.plan.cellChanges.length +
          outcome.plan.formatChanges.length +
          outcome.plan.sheetRenames.length +
          outcome.plan.structuralChanges.length
        const base = `Auto-applied ${opCount} change(s) (undo via the side panel [Undo] button or ⌘Z): ${formatPlanSummary(outcome.plan)}${warnings}`
        // Read-back after write (write → verify): formula cells fetch their
        // computed values after the async recalc, so the AI sees real results and
        // errors like #REF!/#DIV/0! instead of just what it wrote.
        const formulaCells: { sheetId: string; address: string }[] = outcome.plan.cellChanges
          .filter((c) => c.after.formula)
          .map((c) => ({ sheetId: c.sheetId, address: c.address }))
        // fillRange / copyRange / moveRange apply as range-level bulk writes (no
        // per-cell plan entries), so read back each target's corners to
        // confirm the write actually landed and its shifted formulas compute.
        for (const op of operations) {
          if (op.op !== 'fill_range' && op.op !== 'copy_range' && op.op !== 'move_range') continue
          const bounds = op.op === 'fill_range' ? parseRange(op.target) : copyTargetBounds(op)
          const first = formatAddress(bounds.startRow, bounds.startColumn)
          formulaCells.push({ sheetId: op.sheetId, address: first })
          // A filtered copy's real extent is smaller than the worst-case
          // bounds (and it writes no formulas) — read back only the anchor.
          if (op.op === 'copy_range' && op.filterColumn !== undefined) continue
          const last = formatAddress(bounds.endRow, bounds.endColumn)
          if (last !== first) formulaCells.push({ sheetId: op.sheetId, address: last })
        }
        if (formulaCells.length === 0) {
          return { output: base, mutated: true, summary }
        }
        return (async (): Promise<ToolExecution> => {
          await new Promise((resolve) => setTimeout(resolve, FORMULA_RECALC_DELAY_MS))
          const shown = formulaCells.slice(0, MAX_READBACK_FORMULAS)
          // Cells are read per target sheet (operations may span sheets);
          // addresses are prefixed with the sheet name only when they do.
          const bySheet = new Map<string, string[]>()
          for (const cell of shown) {
            bySheet.set(cell.sheetId, [...(bySheet.get(cell.sheetId) ?? []), cell.address])
          }
          const sheetNames = new Map(
            deps.getActiveSheetInfo().sheets.map((sheet) => [sheet.id, sheet.name]),
          )
          const lines: string[] = []
          for (const [cellSheetId, addresses] of bySheet) {
            const cells = deps.readCells(addresses, cellSheetId)
            const prefix = bySheet.size > 1 ? `${sheetNames.get(cellSheetId) ?? cellSheetId}!` : ''
            for (const addr of addresses) {
              const v = cells[addr]?.value
              lines.push(
                `${prefix}${addr} = ${v === null || v === undefined ? '(still computing; verify with read_cells)' : String(v)}`,
              )
            }
          }
          const rest = formulaCells.length - shown.length
          const hasError = lines.some((l) =>
            /#(REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!)/.test(l),
          )
          return {
            output:
              `${base}\nFormula results: ${lines.join('; ')}${rest > 0 ? `; …${rest} more formula cells` : ''}` +
              (hasError
                ? '\n⚠️ Formula error values present — check references/divisors and fix them.'
                : ''),
            mutated: true,
            summary,
          }
        })()
      }
      if (!outcome.applied) return finish()
      return outcome.applied.then((applied) => {
        if (applied.ok) return finish(applied.notices)
        const reason = sheetOpDiagnostic(applied.reason ?? 'unknown reason')
        return fail(
          t('aiToolPropose'),
          applied.partiallyApplied
            ? `Apply failed MID-BATCH — operations before the failing one were already committed: ${reason}. ` +
                'Read the affected ranges to see the current state before continuing; ' +
                (applied.undoDropped
                  ? 'the committed part is too large for the undo history — ⌘Z will NOT revert it.'
                  : 'the whole partial batch is one undo step (⌘Z / [Undo]).')
            : `Apply failed — the workbook is UNCHANGED: ${reason}. ` +
                'Do not tell the user the changes were made; adjust the operations and retry, or explain the failure.',
        )
      })
    }

    default:
      return fail(call.name, `Unknown tool: ${call.name}`)
  }
}

export type {
  FrozenSelection,
  ActiveSheetInfo,
  FindCellsOptions,
  FindCellsMatch,
  FindCellsOutcome,
  SelectRangeOutcome,
  TraceCellSample,
  TraceRefInfo,
  TracePrecedentsOutcome,
  TraceDependentInfo,
  TraceDependentsOutcome,
  SheetsSkillDeps,
} from './tools/types'
export { MAX_READ_RANGE_CELLS, WORKBOOK_TOOLS } from './tools/definitions'
export { buildWorkbookContext } from './tools/format'
export type { ToolExecution } from './tools/format'
