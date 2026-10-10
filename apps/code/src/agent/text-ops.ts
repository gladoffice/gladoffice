// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import {
  didYouMean,
  OpError,
  signatureOf,
  type JsonSchema,
  type OpCatalogBody,
  type OpFailure,
} from '@gladoffice/platform/op-catalog'

/**
 * The text op catalog (docs/spec/ai.md, Operation catalogs): line-numbered edits
 * shared by the CLI and MCP server (`gladoffice text apply`) and the Code & Text agent.
 * No DOM and no Node APIs. A file keeps its byte-order mark, its line ending (LF or
 * CRLF) and whether it ends with a newline; op text written with \n takes the
 * file's ending.
 */

export interface TextFile {
  lines: string[]
  eol: '\n' | '\r\n'
  bom: boolean
  finalNewline: boolean
}

/** Op text as lines: \r\n and \n both split; a trailing newline does not add an empty line. */
function linesOf(text: string): string[] {
  if (text === '') return []
  return text.replace(/\r?\n$/, '').split(/\r?\n/)
}

// ── ops ────────────────────────────────────────────────────────────────

const line = z.number().int().min(1).describe('1-based line number')

const OP_SCHEMAS = {
  replaceLines: z
    .object({
      op: z.literal('replaceLines'),
      from: line,
      to: line.describe('last line replaced (inclusive)'),
      text: z.string().describe('the new lines ("" deletes the range)'),
    })
    .describe('Replace lines from..to (inclusive) with text'),
  insert: z
    .object({
      op: z.literal('insert'),
      line: z.number().int().min(1).describe('insert before this line; line count + 1 appends'),
      text: z.string(),
    })
    .describe('Insert lines before a line'),
  replaceText: z
    .object({
      op: z.literal('replaceText'),
      find: z.string().min(1).describe('exact text to find (may span lines with \\n)'),
      replace: z.string(),
      all: z
        .boolean()
        .optional()
        .describe('replace every occurrence (default: exactly one must exist)'),
    })
    .describe('Replace exact text; without all, the text must occur exactly once'),
  applyDiff: z
    .object({
      op: z.literal('applyDiff'),
      diff: z.string().describe('a unified diff of this one file (---/+++ headers optional)'),
    })
    .describe('Apply a unified diff; every hunk must match the current text'),
} as const

export type TextOpName = keyof typeof OP_SCHEMAS
const OP_NAMES = Object.keys(OP_SCHEMAS) as TextOpName[]
type Op = { [K in TextOpName]: z.infer<(typeof OP_SCHEMAS)[K]> }[TextOpName]

let cached: OpCatalogBody | undefined

/** The text catalog without the CLI's fingerprint: one entry per op with its JSON schema. */
export function textOpCatalogBody(): OpCatalogBody {
  cached ??= {
    domain: 'text',
    groups: [
      { name: 'edit', summary: 'line ranges, exact text, unified diffs', ops: [...OP_NAMES] },
    ],
    ops: OP_NAMES.map((op) => {
      const schema = z.toJSONSchema(OP_SCHEMAS[op], { io: 'input' }) as JsonSchema
      return {
        op,
        group: 'edit',
        signature: signatureOf(schema),
        note: OP_SCHEMAS[op].description,
        schema,
      }
    }),
  }
  return cached
}

/** The introduction of `guide text`, before the op list. */
export const TEXT_GUIDE_INTRO = [
  'Text ops (gladoffice text apply --ops): a JSON array; every entry has "op".',
  'Line numbers are 1-based and refer to the text as the previous ops left it; `gladoffice text read` numbers the lines.',
  'The batch is atomic: one rejected op writes nothing. The file keeps its line ending and byte-order mark.',
]

function parseOp(raw: unknown): Op {
  const name = (raw as { op?: unknown } | null)?.op
  if (typeof name !== 'string' || !(name in OP_SCHEMAS)) {
    const guess = typeof name === 'string' ? didYouMean(name, OP_NAMES) : undefined
    throw new OpError(
      `unknown op "${String(name)}". Supported ops: [${OP_NAMES.join(', ')}]`,
      'unknown_op',
      {
        supported: [...OP_NAMES],
        ...(guess ? { did_you_mean: guess } : {}),
      },
    )
  }
  const parsed = OP_SCHEMAS[name as TextOpName].safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!
    const schema = z.toJSONSchema(OP_SCHEMAS[name as TextOpName], { io: 'input' }) as JsonSchema
    throw new OpError(`${issue.path.join('.') || name}: ${issue.message}`, 'op_rejected', {
      usage: `Usage: ${name} ${signatureOf(schema)}`,
    })
  }
  return parsed.data as Op
}

function checkLine(n: number, max: number, what: string): void {
  if (n > max)
    throw new OpError(`${what} ${n} out of range (1-${max})`, 'out_of_range', {
      valid_range: [1, max],
    })
}

interface Hunk {
  oldStart: number
  lines: { kind: ' ' | '-' | '+'; text: string }[]
}

export function parseUnifiedDiff(diff: string): Hunk[] {
  const hunks: Hunk[] = []
  let current: Hunk | null = null
  const rows = diff.replace(/\r\n/g, '\n').split('\n')
  if (rows.at(-1) === '') rows.pop()
  for (const raw of rows) {
    const head = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(raw)
    if (head) {
      current = { oldStart: Number(head[1]), lines: [] }
      hunks.push(current)
      continue
    }
    if (!current) continue // headers (diff, index, ---, +++) before the first hunk
    if (raw.startsWith('\\')) continue // "\ No newline at end of file"
    const kind = raw[0]
    if (kind === ' ' || kind === '-' || kind === '+')
      current.lines.push({ kind, text: raw.slice(1) })
    else if (raw === '') current.lines.push({ kind: ' ', text: '' })
    else throw new OpError(`unexpected diff line: ${JSON.stringify(raw.slice(0, 60))}`)
  }
  if (!hunks.length) throw new OpError('no hunks (@@ -a,b +c,d @@) in the diff')
  return hunks
}

function applyHunks(lines: string[], hunks: Hunk[]): string[] {
  const out = [...lines]
  let shift = 0
  for (const [i, h] of hunks.entries()) {
    const old = h.lines.filter((l) => l.kind !== '+').map((l) => l.text)
    const next = h.lines.filter((l) => l.kind !== '-').map((l) => l.text)
    // a pure insertion (@@ -n,0 …) goes after line n; any other hunk starts at line n
    const base = old.length === 0 ? h.oldStart : h.oldStart - 1
    const expected = Math.max(0, base + shift)
    const matches = (at: number) => old.every((t, k) => out[at + k] === t)
    let at = -1
    if (old.length === 0) at = Math.min(expected, out.length)
    else if (matches(expected)) at = expected
    else {
      // the hunk moved: take the nearest exact match of its old lines
      for (let d = 1; d <= out.length && at < 0; d++) {
        if (expected - d >= 0 && matches(expected - d)) at = expected - d
        else if (expected + d + old.length <= out.length && matches(expected + d)) at = expected + d
      }
    }
    if (at < 0) {
      throw new OpError(
        `hunk ${i + 1} (@@ -${h.oldStart}) does not match the text: its context and removed lines were not found`,
        'target_not_found',
      )
    }
    out.splice(at, old.length, ...next)
    shift = at - base + next.length - old.length
  }
  return out
}

export interface TextOpRecord {
  op: TextOpName
  lines: number
  changed: number
}

function applyOne(file: TextFile, op: Op): TextOpRecord {
  const lines = file.lines
  switch (op.op) {
    case 'replaceLines': {
      if (op.to < op.from) throw new OpError(`to (${op.to}) is before from (${op.from})`)
      checkLine(op.to, lines.length, 'line')
      const next = linesOf(op.text)
      lines.splice(op.from - 1, op.to - op.from + 1, ...next)
      return { op: op.op, lines: lines.length, changed: Math.max(next.length, op.to - op.from + 1) }
    }
    case 'insert': {
      checkLine(op.line, lines.length + 1, 'line')
      const next = linesOf(op.text)
      lines.splice(op.line - 1, 0, ...next)
      return { op: op.op, lines: lines.length, changed: next.length }
    }
    case 'replaceText': {
      const text = lines.join('\n')
      const find = op.find.replace(/\r\n/g, '\n')
      const count = text.split(find).length - 1
      if (count === 0)
        throw new OpError(
          `text not found: ${JSON.stringify(find.slice(0, 80))}`,
          'target_not_found',
        )
      if (count > 1 && !op.all) {
        throw new OpError(
          `text occurs ${count} times; add more context to find, or set "all": true`,
          'op_rejected',
        )
      }
      const replaced = text.split(find).join(op.replace.replace(/\r\n/g, '\n'))
      file.lines = replaced === '' ? [] : replaced.split('\n')
      return { op: op.op, lines: file.lines.length, changed: count }
    }
    case 'applyDiff': {
      const hunks = parseUnifiedDiff(op.diff)
      file.lines = applyHunks(lines, hunks)
      return { op: op.op, lines: file.lines.length, changed: hunks.length }
    }
  }
}

/**
 * Runs a batch on a copy of `file`. Atomic: the first rejected op stops the batch
 * and comes back as a failure with its index; the input is untouched.
 */
export function applyTextOps(
  file: TextFile,
  rawOps: unknown[],
): { file: TextFile; records: TextOpRecord[] } | { failure: OpFailure } {
  const copy: TextFile = { ...file, lines: [...file.lines] }
  const records: TextOpRecord[] = []
  for (let index = 0; index < rawOps.length; index++) {
    const name = String((rawOps[index] as { op?: unknown } | null)?.op ?? '?')
    try {
      records.push(applyOne(copy, parseOp(rawOps[index])))
    } catch (err) {
      if (!(err instanceof OpError)) throw err
      return { failure: { index, op: name, error: err.message, reason: err.reason, ...err.extra } }
    }
  }
  if (copy.lines.length && !file.lines.length && !file.finalNewline) copy.finalNewline = true
  return { file: copy, records }
}
