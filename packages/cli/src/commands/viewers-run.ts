// SPDX-License-Identifier: Apache-2.0
import { basename } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { extension, readInput, resolveInput } from '../fs'
import { openReader, READ_CAP, type ReadResult, type ViewerKind } from '../formats/viewers'
import type { CommandContext } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

/** what each viewer command opens, by extension */
const OPENS: Record<ViewerKind, readonly string[]> = {
  ebook: ['epub', 'fb2', 'fbz', 'mobi', 'azw3', 'azw'],
  email: ['eml', 'msg'],
  notebook: ['ipynb'],
  calendar: ['ics', 'vcf'],
  archive: ['zip', '7z', 'tar', 'gz', 'tgz'],
  font: ['ttf', 'otf', 'woff', 'woff2', 'ttc', 'otc'],
  paged: ['djvu', 'djv', 'xps', 'oxps'],
  cad: ['dxf'],
}

function count(args: ParsedArgs, name: string, fallback: number, min: number): number {
  const raw = flagString(args, name)
  if (raw === undefined) return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min)
    throw new CliError(EXIT.usage, `--${name} must be an integer of at least ${min}`, undefined, {
      reason: 'invalid_argument',
    })
  return n
}

export async function run(
  command: string,
  verb: string,
  args: ParsedArgs,
  ctx: CommandContext,
  aliases: readonly string[] = [],
): Promise<CommandResult> {
  const kind = command as ViewerKind
  const [given, file] = args.positionals
  if (given !== verb && !aliases.includes(given ?? ''))
    throw new CliError(EXIT.usage, `expected "${command} ${verb} <file>"`, undefined, {
      reason: given === undefined ? 'missing_argument' : 'invalid_argument',
      suggestion: `run \`gladoffice help ${command}\``,
    })
  const path = resolveInput(file, ctx)
  const ext = extension(path)
  if (!OPENS[kind].includes(ext))
    throw new CliError(
      EXIT.usage,
      `${command} ${verb} reads .${OPENS[kind].join(', .')}, not .${ext}`,
      undefined,
      {
        reason: 'unsupported',
        suggestion: 'run `gladoffice guide viewers` for the tool of each kind',
      },
    )
  const offset = count(args, 'offset', 0, 0)
  const limit = count(args, 'limit', READ_CAP, 1)
  const reader = await openReader(kind, ext, readInput(path), path)
  const out = flagString(args, 'out')
  if (out !== undefined && reader.save) {
    const detail = await reader.save(
      flagString(args, 'part'),
      out,
      path,
      ctx,
      flagBool(args, 'force'),
    )
    return {
      summary: `${basename(path)}: wrote ${String(detail.written)} file(s) to ${basename(String(detail.out))}`,
      outputPath: String(detail.out),
      detail,
    }
  }
  const part = flagString(args, 'part') ?? reader.defaultPart
  const { summary, ...info }: Record<string, unknown> =
    flagString(args, 'part') === undefined ? await reader.info() : {}
  const read: ReadResult = part ? await reader.read(part, offset, limit) : {}
  const detail: Record<string, unknown> = { ...info, ...(part ? { part, offset } : {}), ...read }
  if (read.next !== undefined)
    detail.truncated = `cut at ${limit} characters: pass offset ${read.next} for the rest`
  return {
    summary: `${basename(path)}: ${String(summary ?? part)}${read.next !== undefined ? ` (more from offset ${read.next})` : ''}`,
    detail,
  }
}
