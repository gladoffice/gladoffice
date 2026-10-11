// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { applyTextOps, decodeText, encodeText } from '../formats/text'
import { readInput, resolveInput, resolveOutput, writeOutput } from '../fs'
import { opSuggestion } from '../op-errors'
import { parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const DEFAULT_MAX_LINES = 2000

export const textCommand: CommandDef = {
  name: 'text',
  summary:
    'Read a plain text file with line numbers, or edit it with ops: replace a line range, insert lines, replace exact text, apply a unified diff.',
  usage:
    'text read <file> [--range a-b] [--max-lines n] | text apply <file> --ops <file|-> [--dry-run] [--out <path>] [--force]',
  options: [
    { name: 'range', value: 'a-b', description: 'read: 1-based line range (default: from line 1)' },
    {
      name: 'max-lines',
      value: 'n',
      description: `read: at most this many lines (default ${DEFAULT_MAX_LINES})`,
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'dry-run', description: 'apply: validate the ops without writing' },
    { name: 'out', value: 'path', description: 'apply: write here instead of in place' },
    { name: 'force', description: 'overwrite an existing --out file' },
  ],
  async run(args, ctx) {
    const [verb, file] = args.positionals
    if (verb === 'read') return read(file, args, ctx)
    if (verb === 'apply') return apply(file, args, ctx)
    throw new CliError(
      EXIT.usage,
      'expected "text read|apply <file>"',
      { supported: ['read', 'apply'] },
      {
        reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
        suggestion: 'run `gladoffice help text`',
      },
    )
  },
}

function positiveInt(raw: string, flag: string): number {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) {
    throw new CliError(EXIT.usage, `--${flag} must be a whole number of 1 or more`, undefined, {
      reason: 'invalid_argument',
    })
  }
  return n
}

function read(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const path = resolveInput(file, ctx)
  const text = decodeText(readInput(path), path)
  const total = text.lines.length
  const max = positiveInt(flagString(args, 'max-lines') ?? String(DEFAULT_MAX_LINES), 'max-lines')
  let from = 1
  let to = total
  const range = flagString(args, 'range')
  if (range !== undefined) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(range)
    if (!m) {
      throw new CliError(EXIT.usage, '--range must be a or a-b (1-based lines)', undefined, {
        reason: 'invalid_argument',
      })
    }
    from = Number(m[1])
    to = m[2] ? Number(m[2]) : from
    if (from < 1 || to < from || from > Math.max(total, 1)) {
      throw new CliError(
        EXIT.usage,
        `--range out of range (1-${total})`,
        { valid_range: [1, total] },
        { reason: 'out_of_range' },
      )
    }
    to = Math.min(to, total)
  }
  const last = Math.min(to, from + max - 1)
  const shown = text.lines.slice(from - 1, last)
  const width = String(last).length
  const numbered = shown.map((l, i) => `${String(from + i).padStart(width)}│${l}`).join('\n')
  const truncated = last < to
  return {
    summary:
      `${basename(path)}: ${total} line(s), ${text.eol === '\r\n' ? 'CRLF' : 'LF'}` +
      `${text.bom ? ', BOM' : ''}${text.finalNewline ? '' : ', no final newline'}` +
      (shown.length ? `\n${numbered}` : '') +
      (truncated ? `\n… ${to - last} more line(s): --range ${last + 1}-${to}` : ''),
    // the numbered lines are the human output; --json carries them as content[]
    ...(flagBool(args, 'json')
      ? {
          detail: {
            lines: total,
            eol: text.eol === '\r\n' ? 'crlf' : 'lf',
            bom: text.bom,
            finalNewline: text.finalNewline,
            range: shown.length ? [from, last] : null,
            truncated,
            content: shown.map((t, i) => ({ line: from + i, text: t })),
          },
        }
      : {}),
  }
}

function apply(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const path = resolveInput(file, ctx)
  const text = decodeText(readInput(path), path)
  const { text: opsText, source } = readOpsInput(args, ctx)
  const ops = parseOpsArray(opsText, source)
  const result = applyTextOps(text, ops)
  if ('failure' in result) {
    const f = result.failure
    throw new CliError(
      EXIT.usage,
      `op ${f.index} (${f.op}) rejected: ${f.error}`,
      {
        failures: [f],
        batch: { total: ops.length, applied: 0, failed: 1, skipped: ops.length - f.index - 1 },
      },
      { reason: f.reason, suggestion: opSuggestion(f, 'text') },
    )
  }
  const detail = { ops: ops.length, records: result.records, lines: result.file.lines.length }
  if (flagBool(args, 'dry-run')) {
    return { summary: `dry run: ${ops.length} op(s) validated, nothing written`, detail }
  }
  const out = flagString(args, 'out')
  const output = resolveOutput(out, ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: out !== undefined,
  })
  writeOutput(output, encodeText(result.file, text))
  return {
    summary: `applied ${ops.length} op(s) to ${basename(output)} (${result.file.lines.length} lines)`,
    outputPath: output,
    detail,
  }
}
