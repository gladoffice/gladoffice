// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { convertDocument } from '@gladoffice/subtitles-core/document'
import { applySubtitleOps, describeSubtitles } from '@gladoffice/subtitles-core/ops'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { runApplyBatch } from '../batch'
import { checkResult } from '../check'
import {
  doubtWarnings,
  encodeSubtitles,
  lossWarnings,
  namedFormat,
  newSubtitles,
  readSubtitleFile,
  SUBTITLE_CHECKS,
  subtitleIssueDrafts,
} from '../formats/subtitles'
import { createsFile, readInput, resolveInput, resolveOutput, writeChecked } from '../fs'
import { inPlaceOutput } from '../in-place-output'
import { opSuggestion } from '../op-errors'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import { DEFAULT_COUNT } from './subtitles'

const VERBS = ['read', 'apply', 'check']

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  if (verb === 'read') return read(file, args, ctx)
  if (verb === 'apply') return apply(file, args, ctx)
  if (verb === 'check') return check(file, ctx)
  throw new CliError(
    EXIT.usage,
    'expected "subtitles read|apply|check <file>"',
    { supported: VERBS },
    {
      reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: 'run `gladoffice help subtitles`',
    },
  )
}

async function load(file: string | undefined, ctx: CommandContext) {
  const path = resolveInput(file, ctx)
  return { path, ...(await readSubtitleFile(readInput(path), path)) }
}

function wholeNumber(args: ParsedArgs, flag: string): number | undefined {
  const raw = flagString(args, flag)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (Number.isInteger(n) && n > 0) return n
  throw new CliError(EXIT.usage, `--${flag} must be a whole number of 1 or more`, undefined, {
    reason: 'invalid_argument',
  })
}

const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${(seconds - minutes * 60).toFixed(3).padStart(6, '0')}`
}

async function read(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, ...opened } = await load(file, ctx)
  const { doc, encoding } = opened
  const warnings = doubtWarnings(opened)
  const from = wholeNumber(args, 'from')
  const total = doc.cues.length
  if (from !== undefined && from > total)
    throw new CliError(
      EXIT.usage,
      `--from out of range (1-${total})`,
      { valid_range: [1, total] },
      { reason: 'out_of_range' },
    )
  const detail = describeSubtitles(doc, {
    ...(from === undefined ? {} : { from }),
    count: wholeNumber(args, 'count') ?? DEFAULT_COUNT,
  })
  const lines = detail.content.map(
    (cue) =>
      `${cue.id} ${clock(cue.start)}-${clock(cue.end)} ${(cue.plain ?? cue.text).replace(/\n/g, ' / ')}`,
  )
  return {
    summary: [
      `${basename(path)}: ${detail.format}, ${total} cue(s), ${detail.seconds} s, ${encoding}`,
      ...lines,
      ...(detail.more ? [`… more: --from ${detail.more.from}`] : []),
    ].join('\n'),
    detail: { encoding, ...detail },
    ...(warnings.length ? { warnings } : {}),
  }
}

async function check(file: string | undefined, ctx: CommandContext): Promise<CommandResult> {
  const { path, doc } = await load(file, ctx)
  return checkResult(path, subtitleIssueDrafts(doc), SUBTITLE_CHECKS)
}

async function apply(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source), 'subtitles')
  // a file that does not exist yet starts empty (docs/spec/agent-editors.md, New files)
  const path = createsFile(file, ctx, ops, 'addCue')
    ? resolveOutput(file, ctx, { fresh: 'required' })
    : undefined
  const opened = path ? { path, ...newSubtitles(path) } : await load(file, ctx)
  const { outcome, applied, done } = await runApplyBatch(
    args,
    ops,
    (some) => {
      const result = applySubtitleOps(opened.doc, some)
      return 'failure' in result ? { failure: result.failure } : { ok: result }
    },
    (failure) => opSuggestion(failure, 'subtitles'),
  )
  const out = flagString(args, 'out')
  const format = out === undefined ? opened.doc.format : namedFormat(out)
  const { doc, losses } = convertDocument(outcome.doc, format)
  const issues = subtitleIssueDrafts(doc)
  const { bytes, warnings: encoding } = await encodeSubtitles(
    doc,
    // another format is a new file: UTF-8, which WebVTT must be
    format === opened.doc.format ? opened : { encoding: 'utf-8', bom: false },
  )
  const warnings = [...doubtWarnings(opened), ...lossWarnings(format, losses), ...encoding]
  const result = {
    ...(warnings.length ? { warnings } : {}),
    detail: {
      ops: ops.length,
      ...aliasedDetail(aliased),
      records: outcome.records,
      cues: doc.cues.length,
      check: {
        errors: issues.filter((issue) => issue.level === 'error').length,
        warnings: issues.filter((issue) => issue.level === 'warning').length,
        ...(issues.length
          ? { first: issues.slice(0, 5).map((issue) => `${issue.path}: ${issue.message}`) }
          : {}),
      },
    },
  }
  if (flagBool(args, 'dry-run'))
    return done({ summary: `dry run: ${applied} op(s) validated, nothing written`, ...result })
  if (!opened.exact && out === undefined)
    throw new CliError(
      EXIT.file,
      `${basename(opened.path)}: the text does not read well as ${opened.encoding}, so the file is not written over`,
      undefined,
      {
        reason: 'invalid_file',
        suggestion: 'make the file UTF-8 first, or give --out another file',
      },
    )
  const output = path && out === undefined ? path : inPlaceOutput(args, ctx, opened.path)
  await writeChecked(output, bytes)
  return done({
    summary: `applied ${applied} op(s) to ${basename(output)} (${doc.cues.length} cues)${issues.length ? `; ${issues.length} check finding(s), see detail.check` : ''}`,
    outputPath: output,
    ...result,
  })
}
