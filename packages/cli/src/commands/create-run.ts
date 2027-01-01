// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readDataText } from '../exports/data'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { flagBool, flagString } from '../args'
import { absolutePath, isAllowed, resolveInput, resolveOutput, writeChecked } from '../fs'
import {
  applyOps,
  blankDeck,
  inlineLocalFiles,
  openDeck,
  parseOps,
  saveDeck,
} from '../formats/pptx'
import {
  auditDeckBytes,
  buildDeckFromDir,
  buildDeckFromSpec,
  deckAuditDetail,
  stageContext,
} from '../formats/slide-spec'
import {
  additionPlan,
  blankWorkbook,
  cellEditsFromTable,
  csvTable,
  typedTable,
  writeWorkbook,
  type TableInput,
} from '../formats/xlsx'
import {
  blankDocument,
  closeDocument,
  fillFromHtml,
  importDesignMdDocx,
  openDocument,
  saveDocument,
} from '../formats/docx'
import { designMdError, designMdSlidesTheme, readDesignMd } from '../formats/design-md'
import { embedFontsFlag } from '../embed-fonts'
import { embedFontsInto } from '../formats/font-embed'
import { markdownToDocx } from '../formats/markdown'
import { runWorkbookDsl } from '../formats/xlsx-dsl'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { csvChoiceFlags, csvToXlsx, sheetNameFromStem } from '../formats/csv'
import { aliasedDetail, canonicalOps, readOpsInput, warnUnknownFields } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import { RESEND_ALL } from '../op-errors'
import { runEach, slidesFieldErrors, txnFailure, txnDetail } from './txn'
import { TYPES } from './create'

export const run: CommandDef['run'] = async (args, ctx) => {
  const type = flagString(args, 'type')?.toLowerCase()
  if (!type)
    throw new CliError(EXIT.usage, 'missing --type <type>', undefined, {
      reason: 'missing_argument',
    })
  if (!(TYPES as readonly string[]).includes(type)) {
    throw new CliError(
      EXIT.usage,
      `cannot create .${type} yet`,
      { supported: [...TYPES] },
      { reason: 'unsupported', suggestion: 'pick a type from detail.supported' },
    )
  }
  if (type !== 'pptx' && flagBool(args, 'audit')) {
    throw new CliError(
      EXIT.usage,
      '--audit checks a built deck; it goes with --type pptx',
      undefined,
      { reason: 'invalid_argument' },
    )
  }
  const out = flagString(args, 'out')
  if (out && extname(out).toLowerCase() !== `.${type}`)
    throw new CliError(
      EXIT.usage,
      `--out ${basename(out)}: this command writes a .${type} file`,
      undefined,
      { reason: 'invalid_argument', suggestion: `name the output .${type}` },
    )
  if (type === 'pptx' && flagString(args, 'spec') !== undefined && args.flags.ops !== undefined)
    throw new CliError(
      EXIT.usage,
      'give --ops or --spec, not both: a deck is built from one of them',
      undefined,
      { reason: 'invalid_argument' },
    )
  // a project's DESIGN.md as the theme (docs/spec/stylepick.md 8.1), read before anything is written
  const designMd = readDesignMd(args, ctx)
  if (designMd !== undefined && type === 'xlsx')
    throw new CliError(EXIT.usage, '--design-md goes with --type pptx or docx', undefined, {
      reason: 'invalid_argument',
    })
  const output = resolveOutput(out, ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  if (type === 'docx') {
    const r = await createDocx(args, ctx)
    if (designMd !== undefined) r.bytes = await themeDocx(r.bytes, designMd)
    const embedded = await withFonts(r.bytes, 'docx', args, ctx)
    await writeChecked(output, embedded.bytes)
    return {
      summary: `created ${basename(output)}`,
      outputPath: output,
      detail: { ...r.detail, ...embedded.detail },
    }
  }
  if (type === 'xlsx') {
    const r = await createXlsx(args, ctx, output)
    return {
      summary: `created ${basename(output)} (${r.sheets} sheets)`,
      outputPath: output,
      detail: r,
    }
  }
  const result =
    flagString(args, 'spec') !== undefined
      ? await createPptxFromSpec(args, ctx)
      : await createPptx(args, ctx)
  if (designMd !== undefined) result.bytes = await themeDeck(result.bytes, designMd)
  const embedded = await withFonts(result.bytes, 'pptx', args, ctx)
  await writeChecked(output, embedded.bytes)
  const detail: Record<string, unknown> = { ...result.detail, ...embedded.detail }
  // The deck is already on disk: an audit failure must not turn the
  // command into an error that hides outputPath.
  if (flagBool(args, 'audit')) {
    try {
      detail.audit = deckAuditDetail(await auditDeckBytes(result.bytes))
    } catch (err) {
      ctx.warn({
        code: 'audit_failed',
        message: `deck written; audit failed: ${errorMessage(err)}`,
      })
    }
  }
  return {
    summary: `created ${basename(output)} (${result.slides} slides)`,
    outputPath: output,
    detail,
  }
}

/** --embed-fonts: the chosen fonts go into the new file (docs/spec/font-embedding.md, 6) */
async function withFonts(
  bytes: Uint8Array,
  target: 'docx' | 'pptx',
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<{ bytes: Uint8Array; detail?: Record<string, unknown> }> {
  const setting = embedFontsFlag(args)
  if (!setting) return { bytes }
  const made = await embedFontsInto(bytes, target, setting, ctx)
  return { bytes: made.bytes, detail: { fonts: { embedded: made.embedded, kept: made.kept } } }
}

async function createPptx(
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<{ bytes: Uint8Array; slides: number; detail: CommandResult['detail'] }> {
  const { text, source } = readOpsInput(args, ctx)
  const { ops: parsed, aliased } = await canonicalOps(parseOps(text, source, ctx.warn), 'slides')
  const { ops, errors: fieldErrors } = await inlineLocalFiles(
    parsed,
    ctx,
    await slidesFieldErrors(parsed),
  )
  const opened = await blankDeck()
  // one transaction per op (runEach); nothing is written unless every op applies, and
  // every rejected op comes back at once
  const { records, failures } = runEach(opened, ops, fieldErrors, { isolation: 'atomic' })
  // create has no modes: the suggestion names no --mode
  if (failures.length) throw txnFailure({ applied: false, failures }, 0, RESEND_ALL)
  return {
    bytes: await saveDeck(opened),
    slides: opened.deck.slides.length,
    detail: { ...aliasedDetail(aliased), ...txnDetail({ applied: true, records }) },
  }
}

async function createPptxFromSpec(
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<{ bytes: Uint8Array; slides: number; detail: CommandResult['detail'] }> {
  const spec = flagString(args, 'spec')!
  const next =
    '`gladoffice slides audit <file>` for the geometry audit; `gladoffice render <file> --out <dir>` for PNGs; `gladoffice slides replace <file> --slide <n> --spec <page.json>` to rebuild one page'
  const outlinePath = flagString(args, 'outline')
  const dir = spec === '-' ? null : specDirectory(spec, ctx)
  if (dir) {
    const stage = stageContext(dir, ctx, outlinePath ? resolveInput(outlinePath, ctx) : undefined)
    const built = await buildDeckFromDir(dir, ctx, stage)
    return {
      bytes: built.bytes,
      slides: built.pages,
      detail: {
        via: 'deck spec directory',
        files: built.files.map((f) => basename(f)),
        issues: built.issues,
        imageFailures: built.imageFailures,
        outline: stage.outline
          ? { file: stage.outline.file, findings: built.outlineFindings }
          : null,
        style: stage.style ? { file: stage.style.file, offPalette: built.offPalette } : null,
        notes: stage.notes,
        next,
      },
    }
  }
  if (outlinePath)
    throw new CliError(EXIT.usage, '--outline goes with --spec <directory>', undefined, {
      reason: 'invalid_argument',
    })
  const source = spec === '-' ? 'stdin' : resolveInput(spec, ctx)
  const text = spec === '-' ? readDataText(source, readFileSync(0)) : readDataText(source)
  const built = await buildDeckFromSpec(
    text,
    source,
    ctx,
    spec === '-' ? undefined : dirname(source),
  )
  return {
    bytes: built.bytes,
    slides: built.pages,
    detail: { via: 'deck spec', issues: built.issues, imageFailures: built.imageFailures, next },
  }
}

function specDirectory(spec: string, ctx: CommandContext): string | null {
  const abs = absolutePath(spec, ctx)
  // outside the roots it is not probed: the spec is then read as a file, which is refused
  if (!isAllowed(abs, ctx.env) || !existsSync(abs) || !statSync(abs).isDirectory()) return null
  return abs
}

async function createXlsx(
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
  output: string,
): Promise<Record<string, unknown>> {
  const from = flagString(args, 'from')
  if (!from)
    throw new CliError(EXIT.usage, 'xlsx needs --from <data.csv|table.json>', undefined, {
      reason: 'missing_argument',
    })
  const source = resolveInput(from, ctx)
  // convert's --decimal auto|point|comma, read by the engine as convert reads it
  const choice = csvChoiceFlags(args)
  const sheetName = sheetNameFromStem(basename(source, extname(source)))
  // a CSV starts as the workbook Sheets opens it as; the table holds what create adds
  const csv =
    extname(source).toLowerCase() === '.csv'
      ? csvTable(readFileSync(source), sheetName, choice)
      : undefined
  const tables = csv ? [csv] : readTables(source, sheetName, ctx.warn)
  const [first, ...rest] = tables
  if (!first)
    throw new CliError(EXIT.usage, `${from}: no sheets`, undefined, { reason: 'invalid_argument' })
  const edits = tables.flatMap((t) => cellEditsFromTable(t.name, t.rows, t.formats))
  const base = csv
    ? Buffer.from(await csvToXlsx(readFileSync(source), sheetName, ctx.warn, choice))
    : await blankWorkbook(first.name)
  const plan = additionPlan(
    first.name,
    rest.map((t) => t.name),
  )
  const header = flagBool(args, 'header')
  let r: Awaited<ReturnType<typeof writeWorkbook>>
  const notes: { code: string; message: string }[] = []
  if (!header) {
    r = await writeWorkbook(base, edits, output, { plan, fill: true })
    notes.push(...(r.notes ?? []))
  } else {
    // the header pass reads the table's workbook from a temporary copy, so the output is
    // written once, with both passes in it (spreadsheet.md, Conversions)
    const { withTempDir } = await import('../formats/gladsheet')
    r = await withTempDir(async (dir) => {
      const table = join(dir, basename(output).replace(/\.[^.]*$/, '') + '.xlsx')
      const made = await writeWorkbook(base, edits, table, { plan })
      const ops = tables.flatMap((t) => headerOps(t))
      const dsl = await runWorkbookDsl(readFileSync(table), ops, first.name, ctx, {
        sourcePath: table,
      })
      const w = await writeWorkbook(readFileSync(table), dsl.edits, output, {
        plan: dsl.sheetPlan,
        structuralOps: dsl.structuralOps,
        gateway: dsl.gateway,
        fill: true,
      })
      // a note both passes give is not repeated
      notes.push(...(made.notes ?? []))
      notes.push(
        ...(w.notes ?? []).filter(
          (n) => !notes.some((m) => m.code === n.code && m.message === n.message),
        ),
      )
      return {
        ...made,
        ...(w.counts ? { counts: w.counts } : {}),
        warning: made.warning ?? w.warning,
        formulaError: made.formulaError ?? w.formulaError,
      }
    })
  }
  for (const note of notes) ctx.warn(note)

  if (r.warning) ctx.warn({ code: 'formulas_not_cached', message: r.warning })
  if (r.formulaError) ctx.warn({ code: 'formula_error', message: r.formulaError })
  return {
    sheets: tables.length,
    cells: csv?.cells ?? r.cells,
    formulas: r.formulas,
    cached_values: r.cachedValues,
    ...r.counts,
  }
}

/** Freeze row 1 and filter the used range: what Excel's own import wizard does for a header row. */
function headerOps(table: TableInput): Record<string, unknown>[] {
  const width = table.rows.reduce((max, row) => Math.max(max, row.length), 0)
  if (table.rows.length < 1 || width < 1) return []
  const range = `A1:${columnLabel(width - 1)}${Math.max(table.rows.length, 2)}`
  return [
    { op: 'setFreeze', sheet: table.name, rows: 1, columns: 0 },
    { op: 'setFilter', sheet: table.name, range },
  ]
}

/** a JSON table: a 2-D array (one sheet named `sheetName`) or `{ sheets: [{ name, rows }] }` */
function readTables(source: string, sheetName: string, warn: CommandContext['warn']): TableInput[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(readDataText(source))
  } catch (err) {
    throw new CliError(
      EXIT.usage,
      `${source}: not valid JSON (${(err as Error).message})`,
      undefined,
      { reason: 'invalid_json' },
    )
  }
  if (Array.isArray(parsed)) return [typedTable(sheetName, parsed, warn)]
  const sheets = (parsed as { sheets?: unknown })?.sheets
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new CliError(
      EXIT.usage,
      `${source}: expected a 2-D array or { "sheets": [{ "name", "rows" }] }`,
      undefined,
      { reason: 'invalid_argument' },
    )
  }
  warnUnknownFields(warn, parsed as object, ['sheets'])
  return sheets.map((s, i) => {
    const t = s as Partial<TableInput>
    if (typeof t.name !== 'string' || !Array.isArray(t.rows)) {
      throw new CliError(EXIT.usage, `${source}: sheets[${i}] needs "name" and "rows"`)
    }
    const widths = 'use sheet_apply with setColWidth (column, widthPx)'
    warnUnknownFields(warn, t, ['name', 'rows'], `sheets[${i}]`, {
      colWidths: widths,
      columnWidths: widths,
    })
    return typedTable(t.name, t.rows, warn)
  })
}

async function createDocx(
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<{ bytes: Uint8Array; detail: Record<string, unknown> }> {
  const from = flagString(args, 'from')
  if (!from)
    throw new CliError(EXIT.usage, 'docx needs --from <content.md|fragment.html>', undefined, {
      reason: 'missing_argument',
    })
  const source = resolveInput(from, ctx)
  const text = readDataText(source)
  const ext = extname(source).toLowerCase()
  if (ext === '.md' || ext === '.markdown') {
    return {
      bytes: await markdownToDocx(text, { file: source, ctx }, ctx.warn),
      detail: { source: 'markdown' },
    }
  }
  if (ext === '.html' || ext === '.htm') {
    const doc = await blankDocument()
    try {
      const blocks = fillFromHtml(doc, text, ctx.warn)
      return { bytes: await saveDocument(doc), detail: { source: 'html', blocks } }
    } finally {
      closeDocument(doc)
    }
  }
  throw new CliError(
    EXIT.usage,
    `docx --from needs a .md or .html file, got ${ext || 'no extension'}`,
    undefined,
    { reason: 'unsupported' },
  )
}

/** a new deck in a DESIGN.md's theme: the applyTheme op it stands for */
async function themeDeck(bytes: Uint8Array, markdown: string): Promise<Uint8Array> {
  let op
  try {
    op = designMdSlidesTheme(markdown)
  } catch (err) {
    throw new CliError(EXIT.usage, `--design-md: ${designMdError(err)}`, undefined, {
      reason: 'invalid_argument',
    })
  }
  const opened = await openDeck(bytes)
  const r = applyOps(opened, [op as never], { isolation: 'atomic' })
  if (!r.applied) throw txnFailure(r, 0, RESEND_ALL)
  return saveDeck(opened)
}

/** a new document in a DESIGN.md's theme */
async function themeDocx(bytes: Uint8Array, markdown: string): Promise<Uint8Array> {
  const doc = await openDocument(bytes)
  try {
    const r = importDesignMdDocx(doc, markdown)
    if (r.error)
      throw new CliError(EXIT.usage, `--design-md: ${r.error}`, undefined, {
        reason: 'invalid_argument',
      })
    return await saveDocument(doc)
  } finally {
    closeDocument(doc)
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const CREATE_WARNING_CODES = [
  'audit_failed',
  'formula_error',
  'formulas_as_text',
  'formulas_not_cached',
] as const
