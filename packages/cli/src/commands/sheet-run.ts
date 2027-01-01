// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { assertPackageWithinLimits } from '../limits'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { flagBool, flagString } from '../args'
import {
  cellEditsFromInputs,
  FORMAT_ONLY_STYLE,
  readSheet,
  workbookSummary,
  writeWorkbook,
  type CellInput,
} from '../formats/xlsx'
import { readWorkbookTexts, workbookTextsOutcome } from '../formats/office-texts'
import { workbookPackage, type WorkbookPackage } from '../formats/xlsx-package'
import { checkSheetAccessibility } from '../formats/xlsx-accessibility'
import { checkWorkbook, SHEET_CHECKS } from '../formats/xlsx-check'
import { csvChoiceFlags } from '../formats/csv'
import { computeFormulaCells } from '../formats/xlsx-formulas'
import { patchToStyleEdit, runWorkbookDsl, type DslOutcome } from '../formats/xlsx-dsl'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { CellFormatPatch } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { hasGatewayPayloads, type GatewayPayloads } from '../formats/xlsx-gateway-ops'
import { readInput, resolveInput, resolveOutput } from '../fs'
import { assertOfficeOut } from '../in-place-output'
import {
  docInfoFailures,
  docInfoPatch,
  isDocInfoOp,
  patchedInfo,
  warnInfoNotKept,
  withInfoPatch,
} from '../formats/doc-info'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import {
  gladsheetInfo,
  isGladsheetPath,
  readGladsheet,
  withSheetFile,
  withTempDir,
  writeGladsheet,
  type GladsheetSource,
} from '../formats/gladsheet'
import { outputForm, withUnreadNames } from '../package-folder'
import { checkGladsheet, type GladsheetIssue } from '@gladoffice/gladsheet'
import { join } from 'node:path'
import type { CommandContext, CommandDef } from '../registry'
import { checkResult, type IssueDraft } from '../check'
import { CliError, EXIT, type CommandResult, type Warning } from '../result'
import { didYouMean, sheetNotFoundHints } from '../suggest'
import { READ_WHERE, type ReadWhere } from './sheet'
import {
  batchCounts,
  batchMode,
  batchResult,
  failedBatch,
  pinnedFailure,
  type BatchMode,
} from '../batch'
import { RESEND, type OpFailure } from '../op-errors'
import { aliasedDetail, canonicalOps, parseOpsJson } from '../ops-input'

const FORMULAS_NOT_CACHED = (message: string): Warning => ({ code: 'formulas_not_cached', message })
const FORMULA_ERRORS = (message: string): Warning => ({ code: 'formula_error', message })

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  if ((verb === 'read' || verb === 'check') && flagString(args, 'out') !== undefined)
    throw new CliError(
      EXIT.usage,
      `--out works with sheet apply, not sheet ${verb}, which writes no file`,
      undefined,
      { reason: 'invalid_argument', suggestion: 'use --json and redirect the output to a file' },
    )
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'check':
      return check(file, flagString(args, 'password'), ctx)
    default:
      throw new CliError(
        EXIT.usage,
        'expected "sheet read <file>", "sheet apply <file>" or "sheet check <file>"',
        undefined,
        {
          reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
          suggestion: 'run `gladoffice help sheet`',
        },
      )
  }
}

type Args = Parameters<CommandDef['run']>[0]

/** A `.gladsheet`'s package issue as a finding: review issues (a git merge) are warnings. */
function packageIssue(i: GladsheetIssue): IssueDraft {
  const at = i.path ? `${i.path}${i.line ? `:${i.line}` : ''}` : (i.cells ?? []).join(', ')
  return {
    code: `gladsheet_${i.code}`,
    level: i.severity === 'error' ? 'error' : 'warning',
    path: at,
    message: i.severity === 'review' ? `review: ${i.message}` : i.message,
    ...(i.sheet ? { sheet: i.sheet } : {}),
    ...(i.cells?.length ? { context: i.cells.join(', ') } : {}),
  }
}

/** Findings never fail the command: the exit code is 0 and the agent decides what to fix. */
async function check(
  file: string | undefined,
  password: string | undefined,
  ctx: CommandContext,
): Promise<CommandResult> {
  const path = resolveInput(file, ctx, 'xlsx')
  // a .gladsheet is checked as a package first (a merge left a conflict marker or moved rows
  // on both branches): its errors come alone, as its workbook cannot be decoded until they
  // are fixed; its other issues come before the workbook's
  const gladsheet = await readGladsheet(path)
  // the same check as `gladsheet check`, a folder's stray files included (MCP has no gladsheet tool)
  const files =
    gladsheet?.form === 'folder' ? withUnreadNames(path, gladsheet.files) : gladsheet?.files
  const own = files ? checkGladsheet(files).map(packageIssue) : []
  if (own.some((i) => i.level === 'error')) return checkResult(path, own, SHEET_CHECKS)
  const issues = await withSheetFile(
    path,
    async (xlsx) => {
      const bytes = readInput(xlsx)
      const { issues, styled } = await checkWorkbook(bytes, (cells) =>
        computeFormulaCells(xlsx, cells),
      )
      // a part that cannot be read is the finding; the engine would only refuse the file for it
      if (issues.some((i) => i.code === 'broken_xml')) return issues
      return [...issues, ...(await checkSheetAccessibility(xlsx, bytes, styled))]
    },
    { password },
  )
  return checkResult(
    path,
    [...own, ...issues],
    SHEET_CHECKS,
    'cached values are read from the file; formulas without one are calculated by the local engine; number_overflow widths are approximate (Calibri metrics)',
  )
}

async function read(
  file: string | undefined,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const password = flagString(args, 'password')
  const path = resolveInput(file, ctx, 'xlsx')
  if (flagBool(args, 'texts')) {
    const detail = await withSheetFile(
      path,
      (xlsx) => readWorkbookTexts(workbookPackage(workbookBuffer(xlsx)), flagString(args, 'sheet')),
      { password },
    )
    return { summary: `${basename(path)}: ${detail.texts.length} texts`, detail }
  }
  const where = readWhere(flagString(args, 'where'))
  const stats = flagBool(args, 'stats')
  const options = {
    sheet: flagString(args, 'sheet'),
    range: flagString(args, 'range'),
    formats: flagBool(args, 'formats'),
    cols: flagString(args, 'cols'),
    maxRows: positiveInt(flagString(args, 'max-rows'), '--max-rows'),
    where,
    stats,
    // a .csv's delimiter and decimal (spreadsheet.md, CSV delimiter)
    csv: csvChoiceFlags(args),
  }
  // a .gladsheet stores no cached values: the engine calculates them for the read
  const { rows, formulas, info, warnings, ...data } = await withSheetFile(
    path,
    async (xlsx, gladsheet) => ({
      ...(await readSheet(xlsx, options)),
      // the file's Info (docs/spec/document-info.md, CLI and MCP), an xlsx's within the
      // package limits; a .gladsheet's in full
      info: sheetInfo({ path, xlsx, gladsheet }),
    }),
    { computed: true, password },
  )
  for (const warning of warnings ?? []) ctx.warn(warning)
  const filled = rows.filter((r) => r.some((v) => v !== null)).length
  const head = `${basename(path)} · ${data.sheet}!${data.range}`
  // a count says when it is not the whole sheet's (--stats counts past --max-rows)
  const wider = data.columnsTotal !== undefined
  const unread = [
    ...(wider ? [`${data.columnsShown} of ${data.columnsTotal} columns`] : []),
    ...(data.rowsShown < data.rowsTotal && !(stats && options.maxRows)
      ? [`${data.rowsShown} of ${data.rowsTotal} rows`]
      : []),
  ]
  const scope = unread.length ? ` in ${unread.join(' and ')}` : ''
  const summary = data.stats
    ? `${head}: ${data.stats.nonEmpty} non-empty cells, ${data.stats.formulas} formulas, ${data.stats.errors} errors${scope}`
    : where
      ? `${head}: ${data.matches} ${where} cells${scope}`
      : `${head}: ${filled} non-empty rows`
  const detail: Record<string, unknown> = {
    ...(where || data.stats ? {} : { rows, formulas }),
    ...data,
    info,
    units:
      'rows are 0-based row order within the range; formulas and formats keyed by A1 address; features describe the sheet (merges and hyperlinks: the range)',
  }
  const notes: string[] = []
  if (where && data.matches! > data.cells!.length)
    notes.push(
      `${data.cells!.length} of ${data.matches} matching cells listed; narrow --range or --cols`,
    )
  if (data.rowsShown < data.rowsTotal) {
    const [, col, row] = /^([A-Z]+)(\d+):/.exec(data.range)!
    const [, endCol] = /:([A-Z]+)\d+$/.exec(data.range)!
    const next = `${col}${Number(row) + data.rowsShown}:${endCol}${Number(row) + data.rowsTotal - 1}`
    notes.push(`${data.rowsShown} of ${data.rowsTotal} rows shown; continue with --range ${next}`)
  }
  if (wider) {
    const next = `${columnLabel(data.columnsShown!)}1:${columnLabel(data.columnsTotal! - 1)}${data.rowsTotal}`
    notes.push(
      `${data.columnsShown} of ${data.columnsTotal} columns shown; continue with --range ${next}`,
    )
  }
  if (notes.length) detail.note = notes.join('; ')
  return { summary, detail }
}

function readWhere(value: string | undefined): ReadWhere | undefined {
  if (value === undefined) return undefined
  if ((READ_WHERE as readonly string[]).includes(value)) return value as ReadWhere
  const guess = didYouMean(value, READ_WHERE)
  throw new CliError(
    EXIT.usage,
    `--where must be one of ${READ_WHERE.join(', ')} (got ${value})`,
    { supported: READ_WHERE },
    {
      reason: 'invalid_argument',
      ...(guess ? { suggestion: `did you mean --where ${guess}` } : {}),
    },
  )
}

function positiveInt(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1)
    throw new CliError(EXIT.usage, `${flag} must be a positive integer (got ${value})`, undefined, {
      reason: 'invalid_argument',
    })
  return n
}

async function apply(
  file: string | undefined,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const password = flagString(args, 'password')
  const path = resolveInput(file, ctx, 'xlsx')
  assertOfficeOut(args, 'xlsx', path, 'gladsheet')
  const cellsSpec = flagString(args, 'cells')
  const opsSpec = flagString(args, 'ops')
  if (!cellsSpec && !opsSpec)
    throw new CliError(EXIT.usage, 'missing --cells <file|-> or --ops <file|->', undefined, {
      reason: 'missing_argument',
    })
  if (cellsSpec && opsSpec)
    throw new CliError(EXIT.usage, 'give exactly one of --cells or --ops', undefined, {
      reason: 'invalid_argument',
      suggestion: 'apply them one after the other, or write the cells with setCell ops',
    })
  // a .gladsheet is edited as its decoded workbook and written back (writeSheet)
  return withSheetFile(
    path,
    (xlsx, gladsheet) => {
      const input = { path, xlsx, gladsheet }
      return opsSpec
        ? applyOps(input, opsSpec, args, ctx)
        : applyCells(input, cellsSpec!, args, ctx)
    },
    { password },
  )
}

/** The input of `apply`: its path, the xlsx the engine reads, and the `.gladsheet` it was. */
interface SheetInput {
  path: string
  xlsx: string
  gladsheet?: GladsheetSource
}

/**
 * The Info of an input (docs/spec/document-info.md): a `.gladsheet`'s with the roles, license
 * and every language it keeps (docs/spec/gladsheet.md, Info), else the xlsx's.
 */
function sheetInfo(input: SheetInput): DocInfo {
  if (input.gladsheet) return gladsheetInfo(input.gladsheet, input.path)
  // the xlsx's parts are read only within the package limits
  const bytes = readInput(input.xlsx)
  assertPackageWithinLimits(bytes, 'xlsx')
  return readDocInfo(bytes)
}

/**
 * Write the edited workbook at `output` with `write` (writeWorkbook): an .xlsx as it is; a
 * `.gladsheet` (the input written back in its form, or an --out that names one) through a
 * temporary xlsx, carrying the ids of the files the input held and writing layout marks, and
 * `info` (a setDocumentInfo's) with what Excel cannot hold.
 */
async function writeSheet<W>(
  input: SheetInput,
  output: string,
  out: string | undefined,
  write: (xlsx: string, opts: { converted: boolean; fill: boolean }) => Promise<W>,
  info?: DocInfo,
): Promise<{ written: W; gladsheet?: Record<string, unknown> }> {
  const form =
    out === undefined
      ? input.gladsheet?.form
      : isGladsheetPath(out)
        ? outputForm(out, output)
        : undefined
  // a .gladsheet's values (its cache sidecar) are not Excel's: every xlsx written from one
  // keeps none, whatever the ops (spreadsheet.md, Conversions), and gets the engine's
  const converted = input.gladsheet !== undefined
  if (!form) return { written: await write(output, { converted, fill: converted }) }
  return withTempDir(async (dir) => {
    const xlsx = join(dir, 'workbook.xlsx')
    const written = await write(xlsx, { converted, fill: false })
    const gladsheet = await writeGladsheet(output, readInput(xlsx), {
      form,
      previous: input.gladsheet?.files,
      info,
    })
    return { written, gladsheet }
  })
}

/** `readInput` as the Buffer the workbook writer takes, not copied. */
function workbookBuffer(xlsx: string): Buffer {
  const { buffer, byteOffset, byteLength } = readInput(xlsx)
  return Buffer.from(buffer, byteOffset, byteLength)
}

function readJsonList(spec: string, flag: string, ctx: CommandContext): unknown[] {
  const text =
    spec === '-' ? readFileSync(0, 'utf-8') : readFileSync(resolveInput(spec, ctx), 'utf-8')
  const list = parseOpsJson(text, flag, ctx.warn)
  if (!list?.length)
    throw new CliError(EXIT.usage, `${flag}: expected a non-empty JSON array`, undefined, {
      reason: 'invalid_argument',
    })
  return list
}

async function applyOps(
  input: SheetInput,
  spec: string,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path } = input
  const given: unknown[] =
    args.opsText === undefined ? readJsonList(spec, '--ops', ctx) : JSON.parse(args.opsText)
  const { ops, aliased } = await canonicalOps(given, 'sheets')
  const source = workbookBuffer(input.xlsx)
  const pkg = workbookPackage(source)
  const mode = batchMode(args)
  const { outcome: r, failures, applied } = await runBatch(pkg, ops, mode, args, ctx, input.xlsx)
  const info = docInfoPatch(ops)
  if (info) assertPackageWithinLimits(source, 'xlsx')
  const rich = info && patchedInfo(sheetInfo(input), info)
  const counts = batchCounts(ops.length, applied, failures.length, r.noops.length)
  const detail: Record<string, unknown> = {
    ...aliasedDetail(aliased),
    plan: r.plan,
    cells: r.edits.length,
    structural: r.structuralOps.reduce((n, s) => n + s.ops.length, 0),
    ...(hasGatewayPayloads(r.gateway) ? { features: featureCounts(r.gateway) } : {}),
    sheets_changed: r.sheetPlan
      ? r.sheetPlan.additions.length + r.sheetPlan.removals.length + r.sheetPlan.renames.length
      : 0,
  }
  for (const message of r.warnings) ctx.warn({ code: 'op_warning', message })
  for (const n of r.noops)
    ctx.warn({ code: 'op_no_change', message: `op ${n.index} (${n.op}): ${n.output}` })
  if (flagBool(args, 'dry-run')) {
    return batchResult(
      { summary: `dry run: ${applied} of ${ops.length} ops validated, nothing written`, detail },
      counts,
      failures,
      true,
    )
  }
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    // in-place edits overwrite by design; --out onto another existing file needs --force
    fresh: flagString(args, 'out') !== undefined,
  })
  const { written: w, gladsheet } = await writeSheet(
    input,
    output,
    flagString(args, 'out'),
    (target, opts) =>
      writeWorkbook(pkg, r.edits, target, {
        plan: r.sheetPlan,
        structuralOps: r.structuralOps,
        gateway: r.gateway,
        ...opts,
        // setDocumentInfo: its fields over the Info the file had (doc-info.ts), in the same
        // single write as the cells (spreadsheet.md, Conversions)
        ...(info ? { finish: (bytes) => withInfoPatch(bytes, 'xlsx', info, source) } : {}),
      }),
    rich,
  )
  // an xlsx reports the Info it holds, and what of the op it does not keep
  const held = info && !gladsheet ? readDocInfo(readInput(output)) : rich
  if (info && rich && held && !gladsheet) warnInfoNotKept(ctx.warn, 'xlsx', info, rich, held)
  return batchResult(
    {
      summary: `applied ${applied} of ${ops.length} ops to ${basename(output)}`,
      outputPath: output,
      detail: {
        ...detail,
        formulas: w.formulas,
        cached_values: w.cachedValues,
        ...w.counts,
        ...(gladsheet ? { gladsheet } : {}),
        ...(held ? { info: held } : {}),
      },
      ...writeWarnings(w),
    },
    counts,
    failures,
  )
}

/**
 * The DSL plans the whole list against one in-memory workbook and rejects on
 * the first bad op. A run drops that op and plans the rest again from the file, so
 * an op that only worked because of a rejected one fails too instead of half-applying.
 * Rejections the DSL cannot pin to one op (a forbidden mix of ops) stay fatal. A strict
 * run drops ops as best-effort does, so every rejection is reported at once, and then
 * writes nothing.
 */
/** the DSL's own hint, then how the batch goes on (docs/spec/agent-editors.md, Op batches) */
function withResend(suggestion: string | undefined): string {
  if (!suggestion) return `fix the ops in detail.failures, ${RESEND}`
  return suggestion.includes(RESEND) ? suggestion : `${suggestion}, ${RESEND}`
}

async function runBatch(
  source: WorkbookPackage,
  ops: unknown[],
  mode: BatchMode,
  args: Args,
  ctx: CommandContext,
  sourcePath: string,
): Promise<{ outcome: DslOutcome; failures: OpFailure[]; applied: number }> {
  const failures: OpFailure[] = []
  // the DSL's own error per dropped op: its detail (sheets, supported, …) and hints are the contract
  const dropped: CliError[] = []
  // setDocumentInfo is not the DSL's: checked here, applied as the file is written (doc-info.ts)
  let pending = ops.flatMap((op, index) => (isDocInfoOp(op) ? [] : [{ op, index }]))
  const infoFailures = docInfoFailures(ops)
  for (const f of infoFailures) {
    failures.push(f)
    dropped.push(new CliError(EXIT.usage, f.message, { failures: [f] }, { reason: f.code }))
  }
  const infoApplied = ops.length - pending.length - infoFailures.length
  const manyRejected = () => `${failures.length} ops rejected, nothing written; `
  // the DSL's own error for the lowest index dropped, with every failure and the counts
  const refusal = (prefix: string) => {
    // gateway rejections surface after planning, so the first one found is not always the lowest index
    const first = [...dropped].sort(
      (a, b) =>
        (a.detail!.failures as OpFailure[])[0]!.index -
        (b.detail!.failures as OpFailure[])[0]!.index,
    )[0]!
    failures.sort((a, b) => a.index - b.index)
    return new CliError(
      first.exitCode,
      `${prefix}${first.message}`,
      { ...first.detail, failures, batch: batchCounts(ops.length, 0, failures.length) },
      { reason: first.reason, suggestion: withResend(first.suggestion) },
    )
  }
  for (;;) {
    let outcome: DslOutcome
    try {
      const list = pending.map((p) => p.op)
      outcome =
        (await workbookTextsOutcome(source, list)) ??
        (await runWorkbookDsl(source, list, flagString(args, 'sheet'), ctx, { sourcePath }))
    } catch (err) {
      const f = pinnedFailure(err)
      if (!f || !pending[f.index] || !(err instanceof CliError)) {
        throw mode === 'strict' && err instanceof CliError ? failedBatch(err, ops.length) : err
      }
      const index = pending[f.index]!.index
      failures.push({ ...f, index })
      dropped.push(
        new CliError(
          err.exitCode,
          err.message.replace(/^ops\[\d+\]/, `ops[${index}]`),
          { ...err.detail, failures: [{ ...f, index }] },
          { reason: err.reason, suggestion: err.suggestion },
        ),
      )
      pending = pending.filter((_, i) => i !== f.index)
      if (!pending.length && !infoApplied)
        throw refusal(
          mode === 'strict' && failures.length > 1 ? manyRejected() : 'no ops were applied: ',
        )
      continue
    }
    // strict ran on as best-effort so every rejection is found; it writes nothing
    if (mode === 'strict' && failures.length)
      throw refusal(failures.length > 1 ? manyRejected() : '')
    const noops = outcome.noops.map((n) => ({ ...n, index: pending[n.index]!.index }))
    const applied = pending.length - noops.length + infoApplied
    if (!applied && failures.length) throw refusal('no ops were applied: ')
    failures.sort((a, b) => a.index - b.index)
    return { outcome: { ...outcome, noops }, failures, applied }
  }
}

/** What the batch writes beyond cells, for the plan report. */
function featureCounts(g: GatewayPayloads): Record<string, number> {
  const counts: Record<string, number> = {
    charts: g.visualAdditions.filter((v) => v.chart).length + g.chartEdits.length,
    images: g.visualAdditions.filter((v) => v.image).length + g.cellImageAdditions.length,
    shapes: g.visualAdditions.filter((v) => v.shape).length,
    tables: g.tableAdditions.length,
    hyperlinks: g.hyperlinkEdits.reduce((n, s) => n + s.edits.length, 0),
    notes: g.noteStates.length,
    filters: g.filterStates.length,
    conditional_formats: g.cfStates.reduce((n, s) => n + s.rules.length, 0),
    data_validations: g.dvStates.reduce((n, s) => n + s.rules.length, 0),
    page_setup: g.pageSetupStates.length,
    hidden_ranges: g.hiddenOps.reduce((n, s) => n + s.ops.length, 0),
    sheet_tabs: g.tabs.moves.length + g.tabs.hidden.length + g.tabs.duplicates.length,
    protections: g.sheetProtections.length,
    defined_names: g.definedNamesState?.names.length ?? 0,
    pivots: g.pivotAdditions.length + g.pivotRemovals.length,
    sparklines: g.sparklineAdditions.reduce((n, s) => n + s.cells.length, 0),
  }
  return Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0))
}

/** A cells style may use formatRange's alignment and border names: they become the style delta's. */
function formatStyle(input: CellInput): CellInput {
  const style = input?.style as Record<string, unknown> | undefined
  if (!style || typeof style !== 'object') return input
  const named = FORMAT_ONLY_STYLE.filter((k) => style[k] !== undefined)
  if (!named.length) return input
  const rest = { ...style }
  for (const k of named) delete rest[k]
  const patch = Object.fromEntries(named.map((k) => [k, style[k]])) as CellFormatPatch
  return { ...input, style: { ...rest, ...patchToStyleEdit(patch) } as CellInput['style'] }
}

async function applyCells(
  input: SheetInput,
  spec: string,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path } = input
  const inputs = (readJsonList(spec, '--cells', ctx) as CellInput[]).map(formatStyle)
  // addresses are checked before the workbook engine is even started
  cellEditsFromInputs(inputs, '')
  const summary = await workbookSummary(input.xlsx)
  const defaultSheet = flagString(args, 'sheet') ?? summary.activeSheet ?? summary.sheets[0]?.name
  if (!defaultSheet) throw new CliError(EXIT.conversion, 'workbook has no sheets')
  const known = new Set(summary.sheets.map((s) => s.name))
  const edits = cellEditsFromInputs(inputs, defaultSheet)
  const unknown = edits.find((e) => !known.has(e.sheetName))
  if (unknown) {
    throw new CliError(
      EXIT.usage,
      `sheet not found: ${unknown.sheetName}`,
      { sheets: [...known] },
      sheetNotFoundHints(unknown.sheetName, [...known]),
    )
  }
  if (flagBool(args, 'dry-run'))
    return {
      summary: `dry run: ${edits.length} cells validated, nothing written`,
      detail: { dry_run: true, cells: edits.length },
    }
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    // in-place edits overwrite by design; --out onto another existing file needs --force
    fresh: flagString(args, 'out') !== undefined,
  })
  const source = workbookBuffer(input.xlsx)
  const { written: r, gladsheet } = await writeSheet(
    input,
    output,
    flagString(args, 'out'),
    (target, opts) => writeWorkbook(source, edits, target, opts),
  )
  return {
    summary: `wrote ${r.cells} cells to ${basename(output)}`,
    outputPath: output,
    detail: {
      cells: r.cells,
      formulas: r.formulas,
      cached_values: r.cachedValues,
      ...r.counts,
      ...(gladsheet ? { gladsheet } : {}),
    },
    ...writeWarnings(r),
  }
}

function writeWarnings(w: { warning?: string; formulaError?: string; notes?: Warning[] }): {
  warnings?: Warning[]
} {
  const warnings = [
    ...(w.warning ? [FORMULAS_NOT_CACHED(w.warning)] : []),
    ...(w.formulaError ? [FORMULA_ERRORS(w.formulaError)] : []),
    ...(w.notes ?? []),
  ]
  return warnings.length ? { warnings } : {}
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const SHEET_WARNING_CODES = [
  'formula_error',
  'formulas_not_cached',
  'op_warning',
  'op_no_change',
  // a read or CSV export of a workbook with array formulas (xlsx-formulas.ts)
  'array_formulas_not_recomputed',
  // the same of a workbook the engine cannot load
  'formula_not_evaluated',
] as const
