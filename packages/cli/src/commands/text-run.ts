// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { textDiff } from '@gladoffice/code/agent/text-diff'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { applyTextOps, decodeText, encodeText } from '../formats/text'
import { readInput, resolveInput, writeChecked } from '../fs'
import { inPlaceOutput } from '../in-place-output'
import { opSuggestion } from '../op-errors'
import { runApplyBatch } from '../batch'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import { DEFAULT_MAX_LINES } from './text'

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  if (verb === 'read') return read(file, args, ctx)
  if (verb === 'apply') return apply(file, args, ctx)
  if (verb === 'diff') return diff(file, args, ctx)
  throw new CliError(
    EXIT.usage,
    'expected "text read|apply|diff <file>"',
    { supported: ['read', 'apply', 'diff'] },
    {
      reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: 'run `gladoffice help text`',
    },
  )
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
      (truncated
        ? `\n… ${to - last} more line(s): ${ctx.mcp ? '`range`' : '--range'} ${last + 1}-${to}`
        : ''),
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

/** The shared core's unified diff (docs/spec/editors/code-text.md, Compare). */
function diff(file: string | undefined, args: ParsedArgs, ctx: CommandContext): CommandResult {
  const from = flagString(args, 'from')
  if (!from)
    throw new CliError(EXIT.usage, 'text diff needs --from <older file>', undefined, {
      reason: 'missing_argument',
    })
  const [older, newer] = [resolveInput(from, ctx), resolveInput(file, ctx)]
  const lines = (path: string) => {
    const text = decodeText(readInput(path), path)
    return text.lines.join('\n') + (text.finalNewline ? '\n' : '')
  }
  const patch = textDiff(lines(older), lines(newer), {
    before: basename(older),
    after: basename(newer),
  })
  return {
    summary: patch || `${basename(older)} and ${basename(newer)} have the same lines`,
    ...(flagBool(args, 'json') ? { detail: { changed: patch !== '', diff: patch } } : {}),
  }
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const path = resolveInput(file, ctx)
  const text = decodeText(readInput(path), path, true)
  const { text: opsText, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(opsText, source, ctx.warn), 'text')
  const {
    outcome: result,
    applied,
    done,
  } = await runApplyBatch(
    args,
    ops,
    (some) => {
      const r = applyTextOps(text, some)
      return 'failure' in r ? { failure: r.failure } : { ok: r }
    },
    (f) => opSuggestion(f, 'text'),
  )
  const detail = {
    ops: ops.length,
    ...aliasedDetail(aliased),
    records: result.records,
    lines: result.file.lines.length,
  }
  if (flagBool(args, 'dry-run')) {
    return done({ summary: `dry run: ${applied} op(s) validated, nothing written`, detail })
  }
  const output = inPlaceOutput(args, ctx, path)
  await writeChecked(output, encodeText(result.file))
  return done({
    summary: `applied ${applied} op(s) to ${basename(output)} (${result.file.lines.length} lines)`,
    outputPath: output,
    detail,
  })
}
