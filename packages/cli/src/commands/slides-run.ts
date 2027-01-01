// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { checkResult } from '../check'
import {
  describeDeck,
  PREVIEW_CHARS,
  inlineLocalFiles,
  openDeck,
  parseOps,
  saveDeck,
} from '../formats/pptx'
import { previewChars } from '../preview'
import { reviewDetail } from '../review'
import { assertOfficeOut } from '../in-place-output'
import { assertAllowed, resolveInput, resolveInputPath, resolveOutput, writeChecked } from '../fs'
import { officePackage } from '../formats/docx-password'
import {
  auditDeckBytes,
  checkPageSpec,
  deckAuditDetail,
  findStageFiles,
  listPageFiles,
  pageIndexOf,
  replaceSlideFromSpec,
  stageContext,
} from '../formats/slide-spec'
import { parseOutline } from '@gladoffice/pipelines/slides'
import { aliasedDetail, canonicalOps, readOpsInput } from '../ops-input'
import { slideDurableId, type TxnResult } from '@gladoffice/pptx-ops'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'
import { classifiedFailures, runEach, slidesFieldErrors, txnDetail, txnFailure } from './txn'
import { batchCounts, batchMode, batchResult, failedBatch, rejectedBatch } from '../batch'
import { opSuggestion, type OpFailure } from '../op-errors'
import { emuPer, isReadUnit, READ_UNITS, type ReadUnit } from '../length-units'
import { embedFontsFlag } from '../embed-fonts'
import { embedFontsInto, fontsField } from '../formats/font-embed'
import {
  GLAD_DECK_HINT,
  docInfoPatch,
  patchedInfo,
  warnInfoNotKept,
  withInfoPatch,
} from '../formats/doc-info'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { TEXTS_OP, readTexts, writtenTexts } from '../formats/office-texts'

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'audit':
      return audit(file, args, ctx)
    case 'check':
      return check(file, args, ctx)
    case 'replace':
      return replace(file, args, ctx)
    default:
      throw new CliError(
        EXIT.usage,
        'expected "slides read|apply|audit|replace <file.pptx>" or "slides check <file.pptx|outline.json|page.json|folder>"',
        undefined,
        {
          reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
          suggestion: 'run `gladoffice help slides`',
        },
      )
  }
}

/** The deck at `file`, decrypted with --password when it is encrypted. */
async function deckInput(
  file: string | undefined,
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
) {
  const password = flagString(args, 'password')
  const path = resolveInput(file, ctx, 'pptx')
  const { plain, encrypt } = await officePackage(path, password, 'pptx')
  return { path, bytes: plain, encrypt }
}

function slideFlag(args: Parameters<CommandDef['run']>[0], count: number): number | undefined {
  const index = slideFlagValue(args)
  if (index === undefined) return undefined
  if (index >= count) {
    throw new CliError(
      EXIT.usage,
      `--slide out of range (0-${count - 1})`,
      { valid_range: [0, count - 1] },
      { reason: 'out_of_range', suggestion: `use a 0-based index between 0 and ${count - 1}` },
    )
  }
  return index
}

/**
 * `--slide` as a 0-based index, before any file is opened: a malformed value
 * (a shell loop that pasted "2 03") is reported as such, not as a missing file
 * or an out-of-range slide.
 */
function slideFlagValue(args: Parameters<CommandDef['run']>[0]): number | undefined {
  const only = flagString(args, 'slide')
  if (only === undefined) return undefined
  const index = Number(only)
  if (!/^\d+$/.test(only.trim()) || !Number.isInteger(index) || index < 0) {
    throw new CliError(
      EXIT.usage,
      `--slide must be one 0-based slide index (e.g. --slide 2), got "${only}"`,
      undefined,
      { reason: 'invalid_argument' },
    )
  }
  return index
}

async function read(
  file: string | undefined,
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<CommandResult> {
  const unit = unitsFlag(args)
  const { path, bytes } = await deckInput(file, args, ctx)
  const opened = await openDeck(bytes)
  const index = slideFlag(args, opened.deck.slides.length)
  if (flagBool(args, 'texts')) {
    const detail = await readTexts(bytes, 'pptx', index)
    return { summary: `${basename(path)}: ${detail.texts.length} texts`, detail }
  }
  const deck = describeDeck(
    opened,
    index,
    flagBool(args, 'full'),
    previewChars(args, PREVIEW_CHARS),
    flagBool(args, 'layouts'),
    unit,
  )
  return {
    summary: `${basename(path)}: ${deck.slides} slides${deck.layouts ? `, ${deck.layouts.length} layouts` : ''}`,
    detail: {
      ...deck,
      // each family with its embedding status, and the stored setting (font-embedding.md, 6)
      fonts: await fontsField(bytes, 'pptx'),
      // the file's Info (docs/spec/document-info.md, CLI and MCP)
      info: readDocInfo(bytes),
      units: `${unitsNote(unit)}; slide ids s_<n> and element ids e_* are durable op targets; layouts[].name/index feed addSlideWithLayout; layouts[].path and masters[].path are target.part for element ops on a layout or master`,
    },
  }
}

function unitsFlag(args: Parameters<CommandDef['run']>[0]): ReadUnit {
  const value = flagString(args, 'units')
  if (value === undefined) return 'emu'
  if (!isReadUnit(value)) {
    throw new CliError(
      EXIT.usage,
      `--units must be one of ${READ_UNITS.join(', ')}, got "${value}"`,
      { valid_values: READ_UNITS },
      { reason: 'invalid_argument' },
    )
  }
  return value
}

function unitsNote(unit: ReadUnit): string {
  if (unit === 'emu') return 'EMU (914400 per inch)'
  const dpi = unit === 'px' ? ' at 96 dpi' : ''
  return `${unit}${dpi} (${emuPer(unit)} EMU each; box and size carry unit: "${unit}"); ops take the same lengths as strings such as "1.5${unit}"`
}

async function apply(
  file: string | undefined,
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, bytes, encrypt } = await deckInput(file, args, ctx)
  // the deck is saved as PowerPoint: a .glad is the design editor's (document-info.md, Agents)
  if (/\.glad$/i.test(flagString(args, 'out') ?? ''))
    throw new CliError(EXIT.usage, 'slides apply writes PowerPoint (.pptx), not .glad', undefined, {
      reason: 'invalid_argument',
      suggestion: GLAD_DECK_HINT,
    })
  assertOfficeOut(args, 'pptx', path)
  const mode = batchMode(args)
  const { text, source } = readOpsInput(args, ctx)
  const { ops: parsed, aliased } = await canonicalOps(parseOps(text, source, ctx.warn), 'slides')
  // unknown fields are refused, not dropped: checked on the ops as written
  const { ops, errors: fieldErrors } = await inlineLocalFiles(
    parsed,
    ctx,
    await slidesFieldErrors(parsed),
  )
  let translated: Uint8Array | undefined
  for (const [i, op] of (ops as ({ op: string } & Record<string, unknown>)[]).entries()) {
    if (op.op !== TEXTS_OP || fieldErrors[i]) continue
    const result = await writtenTexts(bytes, 'pptx', op, ops)
    if ('error' in result) fieldErrors[i] = result.error
    else translated = result.bytes
  }
  const opened = await openDeck(bytes)
  const dryRun = flagBool(args, 'dry-run')
  // One transaction per op (runEach), in the executor's own isolation, so a best-effort
  // failure is not worded as a rollback. Strict goes on against the in-memory deck so every
  // rejection is found; it writes nothing.
  const { records, failures, plan, applied } = runEach(opened, ops, fieldErrors, {
    isolation: mode === 'strict' ? 'atomic' : 'per_op',
  })
  const r: TxnResult = { applied: applied > 0, records, failures }
  if (mode === 'strict' && failures.length)
    throw rejectedBatch(classifiedFailures(failures), ops.length, (f) => opSuggestion(f, 'slides'))
  const counts = batchCounts(ops.length, applied, failures.length)
  const finish = (base: CommandResult): CommandResult => {
    const { failures: classified, ...detail } = txnDetail(r)
    return batchResult(
      { ...base, detail: { ...aliasedDetail(aliased), ...detail } },
      counts,
      (classified as OpFailure[] | undefined) ?? [],
      dryRun,
    )
  }
  if (!applied) throw failedBatch(txnFailure(r), ops.length)
  if (dryRun) {
    // the batch ran on the in-memory deck only: nothing is applied to the file
    r.applied = false
    r.dryRun = true
    r.plan = plan
    return finish({ summary: `dry run: ${applied} of ${ops.length} ops validated` })
  }
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    // in-place edits overwrite by design; --out onto another existing file needs --force
    fresh: flagString(args, 'out') !== undefined,
  })
  // --embed-fonts: the chosen fonts go into the saved deck (docs/spec/font-embedding.md, 6)
  const fonts = embedFontsFlag(args)
  const saved = translated ?? (await saveDeck(opened))
  // setDocumentInfo: its fields over the Info the file had (doc-info.ts)
  const info = docInfoPatch(ops)
  const written = await withInfoPatch(
    fonts ? (await embedFontsInto(saved, 'pptx', fonts, ctx)).bytes : saved,
    'pptx',
    info,
    bytes,
  )
  await writeChecked(output, written, { encrypt })
  const done = finish({
    summary: `applied ${applied} of ${ops.length} ops to ${basename(output)}`,
    outputPath: output,
  })
  if (!info) return done
  // the Info the pptx holds, and what of the op it does not keep
  const held = readDocInfo(written)
  warnInfoNotKept(ctx.warn, 'pptx', info, patchedInfo(readDocInfo(bytes), info), held)
  return { ...done, detail: { ...done.detail, info: held } }
}

/** Geometry audit per slide: out of bounds, text overflow, overlapping content, with durable ids. */
async function audit(
  file: string | undefined,
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<CommandResult> {
  const { path, bytes } = await deckInput(file, args, ctx)
  const opened = await openDeck(bytes)
  const index = slideFlag(args, opened.deck.slides.length)
  const pages = await auditDeckBytes(bytes, index)
  const { counts, issues, slides } = deckAuditDetail(pages)
  // the design review's fact check over every slide's text (docs/spec/ai.md, Design review)
  interface Texted {
    text?: string
    children?: Texted[]
  }
  const textOf = (elements: Texted[]): string[] =>
    elements.flatMap((el) => [...(el.text ? [el.text] : []), ...textOf(el.children ?? [])])
  const review = reviewDetail(
    args,
    ctx,
    describeDeck(opened, undefined, true).pages.map((page) => textOf(page.elements).join('\n')),
    counts.error,
  )
  const failing = pages.filter((p) => p.issues.length > 0)
  return {
    summary: failing.length
      ? `${basename(path)}: ${counts.error + counts.warning} issue(s) on ${failing.length} of ${pages.length} slide(s)`
      : `${basename(path)}: ${pages.length} slide(s), no layout issues`,
    detail: {
      issues,
      counts,
      slides,
      ...review,
      metrics: 'heuristic glyph widths; overflow figures are approximate',
      ids: 'element ids match `slides read` / `slides apply` targets; `suggest` is a setTransform op (EMU) for `slides apply`',
    },
  }
}

/**
 * The accessibility of a .pptx, or findings for one deck-flow artifact: an outline (core hook +
 * page plan) or a single page spec, told apart by their shape. Like every checker it exits 0 with
 * its findings; `detail.counts.error` is what a script gates on.
 */
async function check(
  file: string | undefined,
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<CommandResult> {
  if (file && /\.pptx$/i.test(file)) {
    const { path, bytes } = await deckInput(file, args, ctx)
    const opened = await openDeck(bytes)
    const only = slideFlag(args, opened.deck.slides.length)
    const { checkPptx, DECK_CHECKS } = await import('../formats/pptx-check')
    return checkResult(path, await checkPptx(bytes, opened, only, ctx.env), DECK_CHECKS)
  }
  const folder = resolveInputPath(file, ctx)
  if (statSync(folder).isDirectory()) return checkFolder(folder, args, ctx)
  const path = resolveInput(file, ctx)
  const text = readFileSync(path, 'utf-8')
  const dir = dirname(path)
  if (looksLikeOutline(text)) {
    const r = parseOutline(text)
    if (!r.ok) {
      throw new CliError(EXIT.usage, `${basename(path)}: ${r.error}`, undefined, {
        reason: 'invalid_argument',
      })
    }
    const errors = r.issues.filter((i) => i.level === 'error').length
    const style = findStageFiles(dir, ctx).style
    const detail = {
      kind: 'outline',
      pages: r.outline.pages.length,
      issues: r.issues,
      counts: { error: errors, warning: r.issues.length - errors },
      notes: style
        ? []
        : ['no style.md beside the outline: write the style sheet before the pages'],
      hint: 'write pages/01.json … one file per outline page, running `gladoffice slides check <page.json>` on each',
    }
    return {
      summary: errors
        ? `${basename(path)}: ${errors} error(s) in the outline`
        : `${basename(path)}: ${r.outline.pages.length} pages, ${r.issues.length ? `${r.issues.length} warning(s)` : 'no findings'}`,
      detail,
    }
  }
  const explicit = flagString(args, 'outline')
  const stage = stageContext(dir, ctx, explicit ? resolveInput(explicit, ctx) : undefined)
  const page = pageFlagValue(args) ?? pageIndexOf(path)
  const r = await checkPageSpec(text, path, ctx, { context: stage, page })
  const outline = r.stage?.outline ?? []
  const offPalette = r.stage?.offPalette ?? []
  const count =
    r.warnings.length + r.imageFailures.length + r.audit.length + outline.length + offPalette.length
  const detail = {
    kind: 'page',
    page,
    warnings: r.warnings,
    imageFailures: r.imageFailures,
    audit: r.audit,
    outline: stage.outline ? { file: stage.outline.file, findings: outline } : null,
    style: stage.style
      ? {
          file: stage.style.file,
          offPalette,
          ...(offPalette.length
            ? {
                note: 'colors the style sheet does not name; add them to style.md or use the palette',
              }
            : {}),
        }
      : null,
    notes: stage.notes,
    metrics: 'heuristic glyph widths; overflow figures are approximate',
  }
  const errors = outline.filter((o) => o.level === 'error').length
  return {
    summary: errors
      ? `${basename(path)}: ${errors} error(s) against ${basename(stage.outline!.file)} pages[${page}]`
      : count
        ? `${basename(path)}: ${count} finding(s)`
        : `${basename(path)}: page builds clean`,
    detail: { ...detail, counts: { error: errors, warning: count - errors } },
  }
}

/** A deck's folder, or its pages folder: the outline in it and every page file, each as `check` finds it. */
async function checkFolder(
  folder: string,
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<CommandResult> {
  const below = join(folder, 'pages')
  assertAllowed(below, ctx.env, 'read')
  const pages = [folder, ...(existsSync(below) ? [below] : [])].flatMap(listPageFiles)
  const outline = join(folder, 'outline.json')
  const all = [...(existsSync(outline) ? [outline] : []), ...pages]
  for (const path of all) assertAllowed(path, ctx.env, 'read')
  if (!all.length)
    throw new CliError(EXIT.usage, `${folder}: no outline.json and no page files`, undefined, {
      reason: 'invalid_argument',
    })
  const explicit = flagString(args, 'outline')
  const flags: ParsedArgs['flags'] = explicit === undefined ? {} : { outline: explicit }
  const each = { ...args, flags }
  const counts = { error: 0, warning: 0 }
  const files: Record<string, unknown>[] = []
  let failed: CliError | undefined
  for (const path of all) {
    const file = relative(folder, path)
    let r: CommandResult
    try {
      r = await check(path, each, ctx)
    } catch (error) {
      if (!(error instanceof CliError)) throw error
      failed ??= error
      counts.error++
      files.push({ file, error: error.message })
      continue
    }
    const {
      counts: found,
      notes: _,
      metrics: __,
      hint: ___,
      ...detail
    } = r.detail as {
      counts: typeof counts
    } & Record<string, unknown>
    counts.error += found.error
    counts.warning += found.warning
    const clean = found.error + found.warning === 0
    files.push({ file, ...(clean ? { clean } : detail) })
  }
  const bad = files.filter((f) => !f.clean).length
  const summary = `${basename(folder)}: ${all.length} file(s), ${bad ? `${counts.error} error(s) and ${counts.warning} warning(s) in ${bad}` : 'no findings'}`
  const detail = { kind: 'folder', files, counts }
  if (failed) throw new CliError(failed.exitCode, summary, detail, { reason: failed.reason })
  return { summary, detail }
}

function pageFlagValue(args: Parameters<CommandDef['run']>[0]): number | undefined {
  const raw = flagString(args, 'page')
  if (raw === undefined) return undefined
  if (!/^\d+$/.test(raw.trim())) {
    throw new CliError(
      EXIT.usage,
      `--page must be one 0-based outline index (e.g. --page 2), got "${raw}"`,
      undefined,
      { reason: 'invalid_argument' },
    )
  }
  return Number(raw)
}

function looksLikeOutline(text: string): boolean {
  try {
    const v = JSON.parse(text) as Record<string, unknown> | null
    if (!v || typeof v !== 'object' || Array.isArray(v) || !Array.isArray(v.pages)) return false
    // a multi-page deck spec also has "pages", but its entries carry elements, not briefs
    return !v.pages.some((p) => p && typeof p === 'object' && 'elements' in (p as object))
  } catch {
    return false
  }
}

/** One page rebuilt from its spec in place of slide --slide; the other slides keep their ids and content. */
async function replace(
  file: string | undefined,
  args: Parameters<CommandDef['run']>[0],
  ctx: CommandContext,
): Promise<CommandResult> {
  if (slideFlagValue(args) === undefined)
    throw new CliError(EXIT.usage, 'missing --slide <n>', undefined, { reason: 'missing_argument' })
  const { path, bytes, encrypt } = await deckInput(file, args, ctx)
  assertOfficeOut(args, 'pptx', path)
  const specFile = flagString(args, 'spec')
  if (!specFile)
    throw new CliError(EXIT.usage, 'missing --spec <page.json>', undefined, {
      reason: 'missing_argument',
    })
  const specPath = resolveInput(specFile, ctx)
  const opened = await openDeck(bytes)
  const index = slideFlag(args, opened.deck.slides.length)!
  const was = slideDurableId(opened.deck.slides[index]!)
  const explicit = flagString(args, 'outline')
  const stage = stageContext(
    dirname(specPath),
    ctx,
    explicit ? resolveInput(explicit, ctx) : undefined,
  )
  const r = await replaceSlideFromSpec(
    opened,
    index,
    readFileSync(specPath, 'utf-8'),
    specPath,
    ctx,
    stage,
  )
  const output = resolveOutput(flagString(args, 'out'), ctx, {
    fallback: path,
    force: flagBool(args, 'force'),
    fresh: flagString(args, 'out') !== undefined,
  })
  const dry = flagBool(args, 'dry-run')
  if (!dry) await writeChecked(output, await saveDeck(opened), { encrypt })
  return {
    summary: dry
      ? `dry run: slide ${index} of ${basename(output)} would be rebuilt from ${basename(specPath)}, nothing written`
      : `replaced slide ${index} of ${basename(output)} from ${basename(specPath)}`,
    ...(dry ? {} : { outputPath: output }),
    detail: {
      ...(dry ? { dry_run: true } : {}),
      slide: index,
      id: slideDurableId(opened.deck.slides[index]!),
      replaced_id: was,
      issues: r.warnings,
      imageFailures: r.imageFailures,
      outline: stage.outline
        ? { file: stage.outline.file, findings: r.stage?.outline ?? [] }
        : null,
      offPalette: r.stage?.offPalette ?? [],
      notes: stage.notes,
      hint: 'element ids may have changed: run `gladoffice slides read` before targeting them',
    },
  }
}
