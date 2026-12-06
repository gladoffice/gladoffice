// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` (docs/spec/office-hidden-data.md, CLI and MCP; a PDF:
// docs/spec/pdf-agent.md, Command line and MCP).
import { readAt } from '@gladoffice/platform/file-zip'
import { PACKAGE_LIMITS } from '../limits'
import { noteInput } from '../open-files'
import { basename, extname } from 'node:path'
import { officeKind } from '@gladoffice/ooxml-repair'
import {
  HIDDEN_DATA_CATEGORIES,
  HIDDEN_DATA_DEFAULTS,
  inspectHiddenParts,
  removeHiddenData,
  type HiddenCategory,
} from '@gladoffice/ooxml-repair/hidden-data'
import { assertOfficeInput, withOpen } from '../sniff'
import { flagBool, flagString } from '../args'
import { realizedPath, resolveInputPath, resolveOutput, writeChecked } from '../fs'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

type Args = Parameters<CommandDef['run']>[0]
type Ctx = Parameters<CommandDef['run']>[1]

/** A file's hidden data by category, and how to remove the categories picked. */
export interface HiddenSource {
  path: string
  found: { category: string; count: number; items: string[] }[]
  all: readonly string[]
  /** The categories clean removes, when fewer than inspect lists, and why (a PDF). */
  cleanable?: { ids: readonly string[]; why: string }
  defaults: readonly string[]
  /** The file as read (empty for an Office file only inspected). */
  bytes: Uint8Array
  /**
   * The file without the categories asked for: an Office file loses those inspect found; a
   * PDF is always rewritten and loses its properties, whatever inspect found.
   */
  clean(asked: string[]): Promise<Uint8Array>
}

function opened(args: Args, ctx: Ctx, clean: boolean) {
  const path = resolveInputPath(args.positionals[0], ctx)
  const kind = officeKind(path)
  if (!kind)
    throw new CliError(
      EXIT.usage,
      `not a Word, Excel, PowerPoint or PDF file: ${basename(path)}`,
      undefined,
      {
        reason: 'unsupported',
        suggestion: 'pass a .docx, .xlsx, .pptx (or a macro or template variant) or .pdf file',
      },
    )
  const parts: Record<string, Buffer> = Object.create(null)
  const result = withOpen(path, (fd, size) => {
    const limit = PACKAGE_LIMITS[kind].maxTotalBytes
    if (clean && size > limit)
      throw new CliError(
        EXIT.file,
        `package size ${size} exceeds the ${limit}-byte snapshot limit`,
        { bytes: size, limit },
        { reason: 'resource_limit', suggestion: 'reduce the file size before cleaning it' },
      )
    const bytes = clean ? readAt(fd, 0, size) : undefined
    assertOfficeInput(path, extname(path).slice(1).toLowerCase(), kind, {
      source: bytes ?? fd,
      size,
      parts,
    })
    return { path, kind, parts, bytes: bytes ?? new Uint8Array() }
  })
  if (!result)
    throw new CliError(EXIT.file, `${path} is not a regular file`, undefined, {
      reason: 'invalid_file',
    })
  return result
}

async function source(args: Args, ctx: Ctx, cleaning = false): Promise<HiddenSource> {
  const path = resolveInputPath(args.positionals[0], ctx)
  let found: HiddenSource
  if (extname(path).toLowerCase() === '.pdf') {
    const { pdfHiddenSource } = await import('./hidden-data-pdf')
    found = await pdfHiddenSource(path, flagString(args, 'password'))
  } else {
    const { kind, parts, bytes } = opened(args, ctx, cleaning)
    const office = inspectHiddenParts(parts, kind)
    const present = new Set<string>(office.map((f) => f.category))
    found = {
      path,
      found: office,
      all: HIDDEN_DATA_CATEGORIES,
      defaults: HIDDEN_DATA_DEFAULTS,
      bytes,
      clean: (asked) =>
        removeHiddenData(
          bytes,
          kind,
          asked.filter((c) => present.has(c)) as HiddenCategory[],
          parts,
        ),
    }
  }
  noteInput(realizedPath(path))
  return found
}

export const inspect: CommandDef['run'] = async (args, ctx) => {
  const { path, found, defaults } = await source(args, ctx)
  const categories = found.map((f) => ({
    id: f.category,
    count: f.count,
    items: f.items,
    default: defaults.includes(f.category),
  }))
  return {
    summary: found.length
      ? `${basename(path)}: ${found.map((f) => `${f.category} (${f.count})`).join(', ')}`
      : `${basename(path)}: no hidden data found`,
    detail: {
      path,
      categories,
      ...(found.length
        ? { next: `gladoffice clean ${basename(path)} --remove <ids> [--out <path>]` }
        : {}),
    },
  }
}

/**
 * The ids `--remove` names (`all` is `everything`); an unknown one is a usage error listing
 * the valid ones.
 */
function chosen(
  value: string,
  all: readonly string[],
  everything: readonly string[],
  defaults: readonly string[],
): string[] {
  const ids = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const out = new Set<string>()
  for (const id of ids) {
    if (id === 'all') everything.forEach((c) => out.add(c))
    else if (id === 'defaults') defaults.forEach((c) => out.add(c))
    else if (all.includes(id)) out.add(id)
    else
      throw new CliError(
        EXIT.usage,
        `unknown category: ${id}`,
        { valid: [...all, 'defaults', 'all'] },
        {
          reason: 'invalid_argument',
          suggestion: `use one of: ${all.join(', ')}, defaults, all`,
        },
      )
  }
  return all.filter((c) => out.has(c))
}

export const clean: CommandDef['run'] = async (args, ctx) => {
  const remove = flagString(args, 'remove')
  if (!remove)
    throw new CliError(EXIT.usage, 'missing --remove <ids|defaults|all>', undefined, {
      reason: 'missing_argument',
      suggestion: 'run `gladoffice inspect <file>` and pass the ids to remove',
    })
  const file = await source(args, ctx, true)
  const { path } = file
  const { ids: cleanable, why } = file.cleanable ?? { ids: file.all, why: '' }
  // `all` is all that clean removes; a category it only inspects is refused, saying why
  const categories = chosen(remove, file.all, cleanable, file.defaults)
  const refused = categories.filter((c) => !cleanable.includes(c))
  if (refused.length)
    throw new CliError(
      EXIT.usage,
      `cannot remove ${refused.join(', ')}: ${why}`,
      {
        removable: [...cleanable],
      },
      { reason: 'unsupported', suggestion: `pass --remove ${cleanable.join(',')}` },
    )
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: flagString(args, 'out') !== undefined,
  })
  const present = new Set(file.found.map((f) => f.category))
  const removed = categories.filter((c) => present.has(c))
  const notFound = categories.filter((c) => !present.has(c))
  // a PDF is always rewritten (and a signed one refused), even when nothing is found
  const cleaned = await file.clean(categories)
  if (cleaned !== file.bytes || output !== path) await writeChecked(output, cleaned)
  return {
    summary: removed.length
      ? `removed ${removed.join(', ')} from ${basename(output)}`
      : `nothing to remove from ${basename(path)}`,
    outputPath: output,
    detail: { removed, not_found: notFound },
  }
}
