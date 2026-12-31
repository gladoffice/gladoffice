// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` (docs/spec/office-hidden-data.md, CLI and MCP).
import { readAt, type ZipSource } from '@gladoffice/platform/file-zip'
import { isEncryptedPackage } from '@gladoffice/platform/magic'
import { PACKAGE_LIMITS } from '../limits'
import { noteInput } from '../open-files'
import { noteRead } from '../read-files'
import { basename, extname } from 'node:path'
import { officeKind } from '@gladoffice/ooxml-repair'
import {
  HIDDEN_DATA_CATEGORIES,
  HIDDEN_DATA_DEFAULTS,
  inspectHiddenParts,
  isHiddenCategory,
  itemText,
  removeHiddenData,
  type HiddenCategory,
} from '@gladoffice/ooxml-repair/hidden-data'
import { assertOfficeInput, isEncryptedAt, withOpen } from '../sniff'
import { officePackage, type OfficePackage } from '../formats/docx-password'
import { flagString } from '../args'
import { readInput, realizedPath, resolveInput, resolveInputPath, writeChecked } from '../fs'
import { assertOfficeOut, inPlaceOutput } from '../in-place-output'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

type Args = Parameters<CommandDef['run']>[0]
type Ctx = Parameters<CommandDef['run']>[1]

const isPdf = (path: string) => extname(path).toLowerCase() === '.pdf'

async function opened(args: Args, ctx: Ctx, clean = false) {
  const path = resolveInputPath(args.positionals[0], ctx)
  const kind = officeKind(path)
  if (!kind)
    throw new CliError(
      EXIT.usage,
      `not a Word, Excel or PowerPoint file: ${basename(path)}`,
      undefined,
      {
        reason: 'unsupported',
        suggestion: 'pass a .docx, .xlsx or .pptx file (or a macro or template variant)',
      },
    )
  const parts: Record<string, Buffer> = Object.create(null)
  const read = (source: ZipSource, size: number) =>
    assertOfficeInput(path, extname(path).slice(1).toLowerCase(), kind, { source, size, parts })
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
    if (bytes) noteRead(path, bytes)
    if (bytes ? isEncryptedPackage(bytes) : isEncryptedAt(fd, size)) return 'encrypted'
    read(bytes ?? fd, size)
    return { plain: bytes ?? new Uint8Array() }
  })
  if (!result)
    throw new CliError(EXIT.file, `${path} is not a regular file`, undefined, {
      reason: 'invalid_file',
    })
  let input: OfficePackage
  if (result === 'encrypted') {
    input = await officePackage(path, flagString(args, 'password'), kind)
    read(input.plain, input.plain.length)
  } else input = result
  noteInput(realizedPath(path))
  // a note in a part spelled otherwise than its relationship is hidden data too
  const bytes =
    kind === 'xlsx'
      ? await (await import('../formats/xlsx-package')).respelled(input.plain, parts)
      : input.plain
  return { path, kind, parts, bytes, encrypt: input.encrypt }
}

async function pdfData(args: Args, ctx: Ctx, write: boolean) {
  if (write && flagString(args, 'remove') !== 'all')
    throw new CliError(
      EXIT.usage,
      'A PDF is written anew as a whole. Use --remove all only.',
      undefined,
      { reason: 'invalid_argument' },
    )
  const out = flagString(args, 'out')
  if (write && out && !isPdf(out))
    throw new CliError(EXIT.usage, '--out must end in .pdf', undefined, {
      reason: 'invalid_argument',
    })
  const path = resolveInput(args.positionals[0], ctx)
  const { loadPdfium, configurePdfFonts, pdfLoadCliError, engineLoadError } =
    await import('../formats/pdf')
  await loadPdfium()
  await configurePdfFonts()
  const { cleanPdf } = await import('@gladoffice/pdf/headless')
  const { bytes, found } = await cleanPdf(readInput(path)).catch((error) => {
    throw pdfLoadCliError(engineLoadError(error), undefined)
  })
  const note =
    'The pages stay as they are drawn, also what does not show: invisible text such as OCR, anything outside the page or under something else, cropped parts of pictures, font names, and data inside image pixels, JPEG 2000 comments, font programs or colour profiles. Comments go with what they draw, such as text boxes, stamps and ink.'
  if (!write)
    return {
      summary: found.length
        ? `${basename(path)}: ${found.map((f) => `${f.id} (${f.count})`).join(', ')}`
        : `${basename(path)}: nothing to remove`,
      detail: {
        path,
        categories: found,
        note,
        ...(found.length
          ? { next: `gladoffice clean ${basename(path)} --remove all [--out <path>]` }
          : {}),
      },
    }
  const output = inPlaceOutput(args, ctx, path)
  await writeChecked(output, bytes)
  const removed = found.map((f) => f.id)
  return {
    summary: `Rewrote ${basename(output)}${removed.length ? ' and removed ' + removed.join(', ') : ''}`,
    outputPath: output,
    detail: { removed, note },
  }
}

export const inspect: CommandDef['run'] = async (args, ctx) => {
  if (isPdf(args.positionals[0] ?? '')) return pdfData(args, ctx, false)
  const { path, kind, parts } = await opened(args, ctx)
  const found = inspectHiddenParts(parts, kind)
  const categories = found.map((f) => ({
    id: f.category,
    count: f.count,
    items: f.items.map(itemText),
    default: HIDDEN_DATA_DEFAULTS.includes(f.category),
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
  if (isPdf(args.positionals[0] ?? '')) return pdfData(args, ctx, true)
  const categories = chosen(flagString(args, 'remove'))
  const { path, kind, bytes, parts, encrypt } = await opened(args, ctx, true)
  assertOfficeOut(args, kind, path)
  const output = inPlaceOutput(args, ctx, path)
  const present = new Set(inspectHiddenParts(parts, kind).map((f) => f.category))
  const removed = categories.filter((c) => present.has(c))
  const notFound = categories.filter((c) => !present.has(c))
  const missing: string[] = []
  const pivots: string[] = []
  const cleaned = await removeHiddenData(bytes, kind, removed, parts, missing, pivots)
  let warning = missing.length ? ' — no saved value; cleared formulas in ' + missing.join(', ') : ''
  if (pivots.length)
    warning +=
      ' — PivotTable caches may still contain cleared values. Check before sharing: ' +
      pivots.join(', ')
  if (cleaned !== bytes || output !== path) await writeChecked(output, cleaned, { encrypt })
  return {
    summary: removed.length
      ? `removed ${removed.join(', ')} from ${basename(output)}${warning}${removed.includes('hidden-sheets') ? '; a formula that read a removed sheet now gives #REF!' : ''}`
      : `nothing to remove from ${basename(path)}`,
    outputPath: output,
    detail: { removed, not_found: notFound },
  }
}
