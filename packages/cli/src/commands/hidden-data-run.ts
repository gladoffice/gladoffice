// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` (docs/spec/office-hidden-data.md, CLI and MCP; inspect of a PDF:
// docs/spec/pdf-agent.md, Command line and MCP: Hidden data).
import { readAt } from '@gladoffice/platform/file-zip'
import { PACKAGE_LIMITS } from '../limits'
import { noteInput } from '../open-files'
import { basename, extname } from 'node:path'
import { officeKind } from '@gladoffice/ooxml-repair'
import {
  HIDDEN_DATA_CATEGORIES,
  HIDDEN_DATA_DEFAULTS,
  inspectHiddenParts,
  isHiddenCategory,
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

const isPdf = (path: string) => extname(path).toLowerCase() === '.pdf'

function opened(args: Args, ctx: Ctx, clean = false) {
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
  noteInput(realizedPath(path))
  return result
}

export const inspect: CommandDef['run'] = async (args, ctx) => {
  const path = resolveInputPath(args.positionals[0], ctx)
  let found: { category: string; count: number; items: string[] }[]
  let defaults: readonly string[] = HIDDEN_DATA_DEFAULTS
  if (isPdf(path)) {
    const { inspectPdf } = await import('./hidden-data-pdf')
    found = await inspectPdf(path, flagString(args, 'password'))
    // clean does not take a PDF yet: no category is a default to remove
    defaults = []
    noteInput(realizedPath(path))
  } else {
    const { kind, parts } = opened(args, ctx)
    found = inspectHiddenParts(parts, kind)
  }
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
      ...(found.length && !isPdf(path)
        ? { next: `gladoffice clean ${basename(path)} --remove <ids> [--out <path>]` }
        : {}),
    },
  }
}

/** The ids `--remove` names; an unknown one, or none, is a usage error listing the valid ones. */
function chosen(value: string | undefined): HiddenCategory[] {
  if (!value)
    throw new CliError(EXIT.usage, 'missing --remove <ids|defaults|all>', undefined, {
      reason: 'missing_argument',
      suggestion: 'run `gladoffice inspect <file>` and pass the ids to remove',
    })
  const ids = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const valid = [...HIDDEN_DATA_CATEGORIES, 'defaults', 'all']
  if (!ids.length)
    throw new CliError(
      EXIT.usage,
      `--remove names no category: ${value}`,
      { valid },
      {
        reason: 'invalid_argument',
        suggestion: `use one of: ${HIDDEN_DATA_CATEGORIES.join(', ')}, defaults, all`,
      },
    )
  const out = new Set<HiddenCategory>()
  for (const id of ids) {
    if (id === 'all') HIDDEN_DATA_CATEGORIES.forEach((c) => out.add(c))
    else if (id === 'defaults') HIDDEN_DATA_DEFAULTS.forEach((c) => out.add(c))
    else if (isHiddenCategory(id)) out.add(id)
    else
      throw new CliError(
        EXIT.usage,
        `unknown category: ${id}`,
        { valid },
        {
          reason: 'invalid_argument',
          suggestion: `use one of: ${HIDDEN_DATA_CATEGORIES.join(', ')}, defaults, all`,
        },
      )
  }
  return HIDDEN_DATA_CATEGORIES.filter((c) => out.has(c))
}

export const clean: CommandDef['run'] = async (args, ctx) => {
  // refused before anything is read or any folder made (docs/spec/pdf-agent.md, Hidden data)
  if (isPdf(resolveInputPath(args.positionals[0], ctx)))
    throw new CliError(
      EXIT.usage,
      'clean is not yet available for PDF: complete removal of its hidden data is not yet proven. `gladoffice inspect` lists it; remove it in the PDF editor',
      undefined,
      { reason: 'unsupported', suggestion: 'run `gladoffice inspect <file.pdf>`' },
    )
  const categories = chosen(flagString(args, 'remove'))
  const { path, kind, bytes, parts } = opened(args, ctx, true)
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: flagString(args, 'out') !== undefined,
  })
  const present = new Set(inspectHiddenParts(parts, kind).map((f) => f.category))
  const removed = categories.filter((c) => present.has(c))
  const notFound = categories.filter((c) => !present.has(c))
  const cleaned = await removeHiddenData(bytes, kind, removed, parts)
  if (cleaned !== bytes || output !== path) await writeChecked(output, cleaned)
  return {
    summary: removed.length
      ? `removed ${removed.join(', ')} from ${basename(output)}`
      : `nothing to remove from ${basename(path)}`,
    outputPath: output,
    detail: { removed, not_found: notFound },
  }
}
