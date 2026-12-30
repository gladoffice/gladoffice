// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { MERGE_FIELD as PLACEHOLDER } from '@gladoffice/platform/text'
import JSZip from 'jszip'
import { readDataText } from '../exports/data'
import { replaceInPart } from '@gladoffice/docx-engine'
import { randomBytes } from 'node:crypto'
import { basename } from 'node:path'
import { columnLabel } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { flagBool, flagString } from '../args'
import {
  applyDocOps,
  blockRangeHtml,
  closeDocument,
  describeDocument,
  openDocument,
  saveDocument,
  type OpenDocument,
} from '../formats/docx'
import {
  applyOps,
  describeDeck,
  openDeck,
  saveDeck,
  type ElementSummary,
  type SlideSummary,
} from '../formats/pptx'
import { readSheet, workbookSummary, writeWorkbook } from '../formats/xlsx'
import { runWorkbookDsl } from '../formats/xlsx-dsl'
import { assertOfficeOut } from '../in-place-output'
import { extension, readInput, resolveInput, resolveOutput, writeChecked } from '../fs'
import { readOpsStream } from '../ops-input'
import type { OpenedPptx } from '@gladoffice/pptx-engine'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { csvToValue } from '@gladoffice/code/convert'
import {
  arrayField,
  expandRows,
  joinDocx,
  namesArray,
  splitName,
  type Arrays,
} from './merge-records'

const FORMATS = ['docx', 'pptx', 'xlsx'] as const
type Format = (typeof FORMATS)[number]

type Scalar = string | number | boolean | null
type Values = Map<string, Scalar>
/** one record: its values and its array fields (repeating table rows, docs/spec/cli-merge.md) */
interface Record_ {
  values: Values
  arrays: Arrays
}

interface Hit {
  placeholder: string
  key: string
  location: Record<string, string | number | boolean>
  /** set while scanning when no fill path reaches the spot */
  cause?: 'unreachable_nested'
}

/** `cause`, not `reason`: a failure's word for its error code is `code` (agent-connector.md, Results and errors) */
interface Unresolved extends Omit<Hit, 'cause'> {
  cause: 'no_key' | 'split_placeholder' | 'unreachable_nested'
}

interface Merged {
  found: Hit[]
  /** text of every location holding a placeholder before the fill, and after it where a rescan is possible (docx, pptx) */
  before: Map<string, string>
  after?: Map<string, string>
  write(): Promise<void>
  /** the merged file (docx: joined into one document of a section per record) */
  bytes?: Uint8Array
  /** a table row repeated over an array field (docx) */
  rows?: Map<number, Map<string, number>>
}

export const run: CommandDef['run'] = async (args, ctx) => {
  const path = resolveInput(args.positionals[0], ctx, 'any')
  const format = extension(path)
  if (!(FORMATS as readonly string[]).includes(format)) {
    throw new CliError(
      EXIT.usage,
      `cannot merge .${format} templates`,
      { supported: [...FORMATS] },
      { reason: 'unsupported', suggestion: 'pass a .docx, .pptx or .xlsx template' },
    )
  }
  assertOfficeOut(args, format as Format, path)
  const onMissing = onMissingOf(args)
  const { records, list, ignored } = readData(flagString(args, 'data'), ctx)
  const split = flagBool(args, 'split')
  if (list || split)
    return runRecords(args, ctx, path, format as Format, records, split, ignored, onMissing)
  const record = records[0]!
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    force: flagBool(args, 'force'),
    fresh: true,
  })
  const merged = await MERGE[format as Format](path, record, output, ctx)
  const report = describe(merged, record)
  if (onMissing === 'error' && report.unresolved.length) throw missingError(report, path)
  await merged.write()
  const result: CommandResult = {
    summary: `${report.filled} placeholders filled, ${report.unresolved.length} unresolved`,
    outputPath: output,
    detail: {
      format,
      filled: report.filled,
      used_keys: report.used,
      unresolved_placeholders: report.unresolved,
      unused_keys: report.unused,
      ...(ignored.length ? { ignored_keys: ignored } : {}),
    },
  }
  const warning = unresolvedWarning(report.unresolved)
  if (warning) result.warnings = [warning]
  return result
}

type Report = ReturnType<typeof describe>

/** --on-missing: keep (write with the placeholders left in place) or error (write nothing) */
function onMissingOf(args: Parameters<CommandDef['run']>[0]): 'keep' | 'error' {
  const onMissing = flagString(args, 'on-missing') ?? 'keep'
  if (onMissing !== 'keep' && onMissing !== 'error')
    throw new CliError(EXIT.usage, `--on-missing is keep or error, not ${onMissing}`, undefined, {
      reason: 'invalid_argument',
    })
  return onMissing
}

function missingError(report: Report, path: string): CliError {
  return new CliError(
    EXIT.usage,
    `${report.unresolved.length} unresolved placeholders in ${basename(path)}, nothing written`,
    { unresolved_placeholders: report.unresolved, unused_keys: report.unused },
    {
      reason: 'unresolved_placeholder',
      suggestion:
        'add the keys listed in detail.unresolved_placeholders to --data, or pass --on-missing keep to write anyway',
    },
  )
}

function unresolvedWarning(unresolved: Unresolved[]) {
  if (!unresolved.length) return undefined
  const shown = unresolved.slice(0, 5).map((u) => `${u.placeholder} (${where(u)})`)
  const nested = unresolved.some((u) => u.cause === 'unreachable_nested')
  return {
    code: 'unresolved_placeholder',
    message: `${unresolved.length} placeholders were left in place: ${shown.join(', ')}${unresolved.length > shown.length ? ', …' : ''}`,
    suggestion: `add the missing keys to --data${nested ? ', ungroup the nested groups' : ''}, or pass --on-missing error to fail instead`,
  }
}

/**
 * Mail merge (docs/spec/cli-merge.md): every record merged on its own copy of the template,
 * then one Word document of a section per record, or with --split one file per record.
 */
async function runRecords(
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
  path: string,
  format: Format,
  records: Record_[],
  split: boolean,
  ignored: string[],
  onMissing: 'keep' | 'error',
): Promise<CommandResult> {
  if (!split && format !== 'docx')
    throw new CliError(
      EXIT.usage,
      `records merge into one document for .docx only; .${format} takes --split`,
      undefined,
      { reason: 'invalid_argument', suggestion: 'add --split to write one file per record' },
    )
  const force = flagBool(args, 'force')
  const pattern = flagString(args, 'out')
  if (!pattern)
    throw new CliError(EXIT.usage, 'missing --out <path>', undefined, {
      reason: 'missing_argument',
    })
  const outputs = split
    ? records.map((r, i) => {
        const name = splitName(pattern, i + 1, (key) => {
          const v = r.values.get(key)
          return v === undefined || v === null ? '' : String(v)
        })
        return resolveOutput(name, ctx, { force, fresh: true })
      })
    : [resolveOutput(pattern, ctx, { force, fresh: true })]
  if (new Set(outputs).size !== outputs.length)
    throw new CliError(
      EXIT.usage,
      'two records would write the same file',
      { outputs },
      {
        reason: 'invalid_argument',
        suggestion: 'name the files with {n} or a field that differs, e.g. --out "letter-{n}.docx"',
      },
    )
  const merged: Merged[] = []
  const reports: Report[] = []
  for (const [i, record] of records.entries()) {
    const m = await MERGE[format](path, record, outputs[split ? i : 0]!, ctx)
    merged.push(m)
    reports.push(describe(m, record))
  }
  const unresolved = reports.flatMap((r, i) =>
    r.unresolved.map((u) => ({ ...u, location: { record: i + 1, ...u.location } })),
  )
  if (onMissing === 'error' && unresolved.length)
    throw missingError(
      { ...reports[0]!, unresolved, unused: [...new Set(reports.flatMap((r) => r.unused))] },
      path,
    )
  if (split) for (const m of merged) await m.write()
  else await writeChecked(outputs[0]!, joinDocx(merged.map((m) => m.bytes!)))
  const filled = reports.reduce((n, r) => n + r.filled, 0)
  const result: CommandResult = {
    summary: `${records.length} records merged into ${split ? `${outputs.length} files` : 'one document'}: ${filled} placeholders filled, ${unresolved.length} unresolved`,
    outputPath: outputs[0]!,
    detail: {
      format,
      records: records.length,
      filled,
      ...(split ? { outputs } : {}),
      used_keys: [...new Set(reports.flatMap((r) => r.used))],
      unresolved_placeholders: unresolved,
      unused_keys: [...new Set(reports.flatMap((r) => r.unused))].filter(
        (k) => !reports.some((r) => r.used.includes(k)),
      ),
      ...(ignored.length ? { ignored_keys: ignored } : {}),
    },
  }
  const warning = unresolvedWarning(unresolved)
  if (warning) result.warnings = [warning]
  return result
}

function where(u: Unresolved): string {
  return Object.entries(u.location)
    .map(([k, v]) => (v === true ? k : `${k} ${v}`))
    .join(' ')
}

function readData(
  spec: string | undefined,
  ctx: CommandContext,
): { records: Record_[]; list: boolean; ignored: string[] } {
  if (!spec)
    throw new CliError(EXIT.usage, 'missing --data <json-file|inline-json|->', undefined, {
      reason: 'missing_argument',
    })
  const trimmed = spec.trim()
  const [text, source] =
    trimmed === '-'
      ? [readOpsStream(0, 'stdin'), 'stdin']
      : /^[[{]/.test(trimmed)
        ? [trimmed, '--data']
        : [readDataText(resolveInput(spec, ctx)), spec]
  const csv = source === spec ? /\.(csv|tsv)$/i.exec(spec)?.[1]?.toLowerCase() : undefined
  let parsed: unknown
  try {
    // every CSV value stays its text: a placeholder has no number format to convert for
    parsed = csv ? csvToValue(text, csv === 'tsv' ? '\t' : ',', false) : JSON.parse(text)
  } catch (err) {
    if (csv)
      throw new CliError(EXIT.usage, `${source}: ${(err as Error).message}`, undefined, {
        reason: 'invalid_file',
      })
    throw new CliError(
      EXIT.usage,
      `${source}: not valid JSON (${(err as Error).message})`,
      undefined,
      { reason: 'invalid_json' },
    )
  }
  const list = Array.isArray(parsed)
  const all = list ? (parsed as unknown[]) : [parsed]
  if (!all.length || !all.every(isRecord)) {
    throw new CliError(
      EXIT.usage,
      `${source}: expected a JSON object of values, or an array of them (one per record)`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'pass an object such as {"name": "Ada", "amount": 12}, or [{...}, {...}]',
      },
    )
  }
  if (all.length > MAX_RECORDS)
    throw new CliError(EXIT.usage, `${source}: at most ${MAX_RECORDS} records`, undefined, {
      reason: 'invalid_argument',
    })
  const ignored = new Set<string>()
  const records = all.map((obj) => {
    const record: Record_ = { values: new Map(), arrays: new Map() }
    const skipped: string[] = []
    flatten(obj as Record<string, unknown>, '', record, skipped)
    for (const key of skipped) ignored.add(key)
    return record
  })
  return { records, list, ignored: [...ignored] }
}

/** the most records one merge takes */
const MAX_RECORDS = 10000

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

function flatten(obj: Record<string, unknown>, prefix: string, out: Record_, ignored: string[]) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (isRecord(v)) flatten(v, key, out, ignored)
    else if (Array.isArray(v)) out.arrays.set(key, v)
    else if (v === null || ['string', 'number', 'boolean'].includes(typeof v))
      out.values.set(key, v as Scalar)
    else ignored.push(key)
  }
}

function textOf(v: Scalar): string {
  return v === null ? '' : String(v).replace(/\0/g, '')
}

function hits(text: string): Array<Pick<Hit, 'placeholder' | 'key'>> {
  return [...text.matchAll(PLACEHOLDER)].map((m) => ({ placeholder: m[0], key: m[1]! }))
}

/** every placeholder with a value swapped for it in one pass, the rest left as written */
function substitute(text: string, values: Values): string {
  return text.replace(PLACEHOLDER, (m, key: string) =>
    values.has(key) ? textOf(values.get(key)!) : m,
  )
}

const locKey = (location: Hit['location']): string => JSON.stringify(location)

const occurrences = (text: string, part: string): number => text.split(part).length - 1

/**
 * Every hit is classified from the pre-fill scan, so placeholder-shaped text
 * that arrived inside a value is output, not a leftover. The rescan only tells
 * which provided placeholders are still at their spot: where the text is not
 * the expected substitution, the occurrences beyond the expected text's own
 * are placeholders the replace could not match (split by an inline object).
 */
function describe(merged: Merged, { values, arrays }: Record_) {
  const leftover = new Map<string, number>()
  for (const [loc, before] of merged.before) {
    const actual = merged.after?.get(loc)
    const expected = substitute(before, values)
    if (actual === undefined || actual === expected) continue
    for (const h of hits(before)) {
      const k = `${loc}|${h.placeholder}`
      if (!leftover.has(k)) {
        leftover.set(
          k,
          Math.max(0, occurrences(actual, h.placeholder) - occurrences(expected, h.placeholder)),
        )
      }
    }
  }
  const unresolved: Unresolved[] = []
  const used: string[] = []
  let filled = 0
  for (const h of merged.found) {
    const row = merged.rows?.get(h.location.block as number)
    let cause: Unresolved['cause'] | undefined = h.cause
    if (!cause && !values.has(h.key)) {
      if (row && arrayField(h.key, arrays)) {
        const count = row.get(h.placeholder) ?? 0
        if (count) row.set(h.placeholder, count - 1)
        else cause = 'split_placeholder'
      } else cause = 'no_key'
    }
    if (cause) {
      unresolved.push({ ...h, cause })
      continue
    }
    const k = `${locKey(h.location)}|${h.placeholder}`
    const left = leftover.get(k) ?? 0
    if (left > 0) {
      leftover.set(k, left - 1)
      unresolved.push({ ...h, cause: 'split_placeholder' })
      continue
    }
    filled++
    if (!used.includes(h.key)) used.push(h.key)
  }
  return {
    filled,
    used,
    unused: [...values.keys()].filter((k) => !used.includes(k)),
    unresolved,
  }
}

type Merge = (path: string, record: Record_, output: string, ctx: CommandContext) => Promise<Merged>

const MERGE: Record<Format, Merge> = {
  docx: mergeDocx,
  pptx: mergePptx,
  xlsx: mergeXlsx,
}

/**
 * findReplace ops for the placeholders `provided` names, as one pass: each
 * placeholder first becomes a private-use sentinel, then every sentinel
 * becomes its value, so a value that reads like another placeholder is never
 * matched by a later op.
 */
type ReplaceOp = Record<string, unknown> & {
  op: 'findReplace'
  find: string
  replace: string
  matchCase: true
}

function sentinelOps(
  provided: Hit[],
  values: Values,
  target?: { blockIndexes: number[] },
): ReplaceOp[] {
  const keys = new Map(provided.map((h) => [h.placeholder, h.key]))
  const distinct = [...keys.keys()]
  // plain ASCII: the pptx engine drops private-use characters
  const tag = randomBytes(6).toString('hex')
  const sentinel = (i: number) => `[[goff-${tag}-${i}]]`
  const replace = (find: string, replace: string): ReplaceOp => ({
    op: 'findReplace',
    find,
    replace,
    matchCase: true,
    ...(target ? { target } : {}),
  })
  return [
    ...distinct.map((find, i) => replace(find, sentinel(i))),
    ...distinct.map((find, i) => replace(sentinel(i), textOf(values.get(keys.get(find)!)!))),
  ]
}

async function mergeParts(bytes: Uint8Array, found: Hit[], values: Values) {
  const zip = await JSZip.loadAsync(bytes)
  let changed = false
  for (const file of zip.file(
    /^(?:word\/(?:document|header|footer|footnotes|endnotes|comments)\d*|(?:xl|ppt)\/charts\/chart\d+|xl\/worksheets\/sheet\d+)\.xml$/,
  )) {
    const part = file.name
    const xml = await file.async('string')
    if (!xml.includes('{')) continue
    const record = (placeholder: string, key: string) =>
      found.push({ placeholder, key, location: { part } })
    const fill = (text: string, write = (value: string) => value) =>
      text.replace(PLACEHOLDER, (m, key: string) => {
        record(m, key)
        return values.has(key) ? escapeMarkup(write(textOf(values.get(key)!))) : m
      })
    let next: string
    if (part.startsWith('word/')) {
      next = replaceInPart(
        xml,
        (line, fallback) =>
          [...line.matchAll(PLACEHOLDER)].flatMap((m) => {
            const key = m[1]!
            if (!fallback) record(m[0], key)
            return values.has(key)
              ? [{ from: m.index, to: m.index + m[0].length, text: textOf(values.get(key)!) }]
              : []
          }),
        undefined,
        part === 'word/document.xml',
      ).xml
    } else if (part.includes('/charts/')) {
      next = xml.replace(/<c:title\b[^>]*>[^]*?<\/c:title>/g, (title) =>
        title.replace(/<a:t\b[^>]*>[^<]*/g, (text) => fill(text)),
      )
    } else {
      // "&" begins a code of a print header there (&D is the date), "&&" is the character
      next = xml.replace(/<(?:\w+:)?(?:odd|even|first)(?:Header|Footer)\b[^>]*>[^<]*/g, (text) =>
        fill(text, (value) => value.replaceAll('&', '&&')),
      )
    }
    if (next !== xml) {
      zip.file(part, next)
      changed = true
    }
  }
  return changed ? await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) : bytes
}

function scanDocx(doc: OpenDocument): {
  found: Hit[]
  tables: Set<number>
  texts: Map<string, string>
} {
  const found: Hit[] = []
  const tables = new Set<number>()
  const texts = new Map<string, string>()
  for (const b of describeDocument(doc, undefined, Infinity)) {
    const inBlock = hits(b.text)
    if (!inBlock.length) continue
    texts.set(locKey({ block: b.index }), b.text)
    if (b.type === 'table') tables.add(b.index)
    for (const h of inBlock) found.push({ ...h, location: { block: b.index } })
  }
  return { found, tables, texts }
}

/**
 * Word splits a placeholder over several runs whenever the formatting changes
 * inside it; findReplace matches across those runs, and what it still misses (a
 * placeholder broken by a field or another inline object) is rescanned and
 * reported as split_placeholder. findReplace reaches neither table cells
 * nor a line break (a hardBreak only comes in through HTML), so a table with a
 * provided placeholder and a paragraph whose value spans lines are round-tripped
 * through replace_blocks on their restricted HTML; the rest is one findReplace
 * pass.
 */
async function mergeDocx(
  path: string,
  { values, arrays }: Record_,
  output: string,
): Promise<Merged> {
  const source = readInput(path)
  const doc = await openDocument(source)
  try {
    const { found, tables, texts } = scanDocx(doc)
    const provided = found.filter((h) => values.has(h.key))
    // a table that names an array field repeats those rows (docs/spec/cli-merge.md)
    const rows = [...tables].filter((block) => namesArray(texts.get(locKey({ block }))!, arrays))
    const viaHtml = new Set([
      ...rows,
      ...provided
        .filter(
          (h) =>
            tables.has(h.location.block as number) || textOf(values.get(h.key)!).includes('\n'),
        )
        .map((h) => h.location.block as number),
    ])
    // the two routes never touch the same block: findReplace is confined to the plain
    // blocks and runs first, the HTML for the others is built from the untouched document
    const plain = provided.filter((h) => !viaHtml.has(h.location.block as number))
    const ops: Record<string, unknown>[] = plain.length
      ? sentinelOps(plain, values, {
          blockIndexes: [...new Set(plain.map((h) => h.location.block as number))],
        })
      : []
    const expanded = new Map<number, Map<string, number>>()
    const scalar = (m: string, key: string) =>
      values.has(key) ? escapeMarkup(textOf(values.get(key)!)).replace(/\n/g, '<br>') : m
    for (const block of [...viaHtml].sort((a, b) => b - a)) {
      const html = blockRangeHtml(doc, block, block)
      const counts = new Map<string, number>()
      if (rows.includes(block)) expanded.set(block, counts)
      ops.push({
        op: 'replace_blocks',
        startBlockIndex: block,
        endBlockIndex: block,
        html: expanded.has(block)
          ? expandRows(html, arrays, scalar, counts)
          : html.replace(PLACEHOLDER, scalar),
      })
    }
    if (ops.length) await applyDocOps(doc, ops, { mode: 'best-effort' })
    const after = ops.length ? scanDocx(doc).texts : texts
    const bytes = await mergeParts(ops.length ? await saveDocument(doc) : source, found, values)
    return {
      found,
      before: texts,
      after,
      bytes,
      rows: expanded,
      write: async () => await writeChecked(output, bytes),
    }
  } finally {
    closeDocument(doc)
  }
}

function scanDeck(opened: OpenedPptx): {
  found: Hit[]
  notes: SlideSummary[]
  texts: Map<string, string>
} {
  const found: Hit[] = []
  const notes: SlideSummary[] = []
  const texts = new Map<string, string>()
  const record = (location: Hit['location'], text: string, cause?: Hit['cause']) => {
    const inText = hits(text)
    if (!inText.length) return
    texts.set(locKey(location), text)
    for (const h of inText) found.push({ ...h, location, ...(cause ? { cause } : {}) })
  }
  // deck findReplace rewrites top-level elements and a group's direct text children only
  const walk = (slide: string, el: ElementSummary, depth: number) => {
    const reachable = depth === 0 || (depth === 1 && (el.type === 'text' || el.type === 'shape'))
    record(
      { slide, element: el.id ?? el.type },
      el.text ?? '',
      reachable ? undefined : 'unreachable_nested',
    )
    for (const child of el.children ?? []) walk(slide, child, depth + 1)
  }
  for (const page of describeDeck(opened, undefined, true).pages) {
    for (const el of page.elements) walk(page.id, el, 0)
    if (hits(page.notes ?? '').length) notes.push(page)
    record({ slide: page.id, notes: true }, page.notes ?? '')
  }
  return { found, notes, texts }
}

/** deck-wide findReplace covers text, shapes, tables and groups; notes are rewritten with setNotes */
async function mergePptx(path: string, { values }: Record_, output: string): Promise<Merged> {
  const source = readInput(path)
  const opened = await openDeck(source)
  const { found, notes, texts } = scanDeck(opened)
  const provided = found.filter((h) => values.has(h.key) && !h.location.notes && !h.cause)
  let changed = false
  for (const op of sentinelOps(provided, values)) {
    if (applyOps(opened, [op], { isolation: 'per_op' }).applied) changed = true
  }
  for (const page of notes) {
    const text = substitute(page.notes!, values)
    if (text === page.notes) continue
    const r = applyOps(opened, [{ op: 'setNotes', target: { slide: page.index }, text }], {
      isolation: 'per_op',
    })
    changed ||= r.applied
  }
  const after = changed ? scanDeck(opened).texts : texts
  const bytes = await mergeParts(changed ? await saveDeck(opened) : source, found, values)
  return { found, before: texts, after, write: async () => await writeChecked(output, bytes) }
}

/**
 * One typed setCell per placeholder cell: a cell that is exactly one
 * placeholder takes the value's own type (a number stays a number), every
 * other cell gets its substituted text, marked literal so a value starting
 * with "=" is not turned into a formula. Plain setCell ops are not subject
 * to the DSL's range-expansion cap, so any sheet size works.
 */
async function mergeXlsx(
  path: string,
  { values }: Record_,
  output: string,
  ctx: CommandContext,
): Promise<Merged> {
  const found: Hit[] = []
  const before = new Map<string, string>()
  const ops: Record<string, unknown>[] = []
  for (const sheet of (await workbookSummary(path)).sheets) {
    if (!sheet.rows || !sheet.columns) continue
    const range = `A1:${columnLabel(sheet.columns - 1)}${sheet.rows}`
    const read = await readSheet(path, { sheet: sheet.name, range })
    read.rows.forEach((row, r) =>
      row.forEach((value, c) => {
        const address = `${columnLabel(c)}${r + 1}`
        if (typeof value !== 'string' || read.formulas[address]) return
        const inCell = hits(value)
        if (!inCell.length) return
        const location = { sheet: sheet.name, cell: address }
        before.set(locKey(location), value)
        for (const h of inCell) found.push({ ...h, location })
        if (!inCell.some((h) => values.has(h.key))) return
        const whole = inCell.length === 1 && value.trim() === inCell[0]!.placeholder
        const typed = whole ? values.get(inCell[0]!.key)! : undefined
        ops.push(
          whole && typeof typed !== 'string'
            ? { op: 'setCell', sheet: sheet.name, address, value: typed }
            : {
                op: 'setCell',
                sheet: sheet.name,
                address,
                value: substitute(value, values),
                type: 'text',
              },
        )
      }),
    )
  }
  const source = Buffer.from(await mergeParts(readInput(path), found, values))
  return {
    found,
    before,
    write: async () => {
      if (!ops.length) return await writeChecked(output, source)
      const r = await runWorkbookDsl(source, ops, undefined, ctx, { sourcePath: path })
      await writeWorkbook(source, r.edits, output, {
        plan: r.sheetPlan,
        structuralOps: r.structuralOps,
        gateway: r.gateway,
      })
    },
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const MERGE_WARNING_CODES = ['unresolved_placeholder'] as const
