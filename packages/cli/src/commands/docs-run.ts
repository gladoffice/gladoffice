// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { basename, dirname } from 'node:path'
import { flagBool, flagString } from '../args'
import {
  PREVIEW_CHARS,
  applyDocOps,
  type DocOpsOutcome,
  blockRangeHtml,
  changesLeft,
  closeDocument,
  describeDocument,
  headerFooterState,
  listComments,
  headerFooterFields,
  listNotes,
  listTableStyles,
  listRevisions,
  listStyles,
  openDocument,
  readFields,
  saveDocument,
} from '../formats/docx'
import { previewChars } from '../preview'
import { checkDocument, DOCS_CHECKS } from '../formats/docx-check'
import { READING_OPS } from '../formats/docx-catalog'
import { listSections } from '../formats/docx-sections'
import { assertOfficeOut } from '../in-place-output'
import { resolveInput, resolveOutput, writeChecked } from '../fs'
import { checkGladdoc } from '@gladoffice/gladdoc'
import {
  docsInfo,
  docsInput,
  gladdocDocx,
  isGladdocPath,
  readGladdoc,
  writeGladdoc,
} from '../formats/gladdoc'
import { officePackage } from '../formats/docx-password'
import { readZipDirectory, readZipEntryText } from '../limits'
import { outputForm, withUnreadNames } from '../package-folder'
import { aliasedDetail, canonicalOps, parseOpsArray, readOpsInput } from '../ops-input'
import type { CommandContext, CommandDef } from '../registry'
import { checkResult, type IssueDraft } from '../check'
import { CliError, EXIT, type CommandResult } from '../result'
import { batchCounts, batchMode, batchResult, failedBatch, rejectedBatch } from '../batch'
import { opSuggestion } from '../op-errors'
import { embedFontsFlag } from '../embed-fonts'
import { embedFontsInto, fontsField } from '../formats/font-embed'
import { docInfoPatch, patchedInfo, warnInfoNotKept, withInfoPatch } from '../formats/doc-info'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { readTexts } from '../formats/office-texts'

export const run: CommandDef['run'] = async (args, ctx) => {
  const [verb, file] = args.positionals
  switch (verb) {
    case 'read':
      return read(file, args, ctx)
    case 'apply':
      return apply(file, args, ctx)
    case 'check':
      return check(file, flagString(args, 'password'), ctx)
    default:
      throw new CliError(
        EXIT.usage,
        'expected "docs read <file>", "docs apply <file>" or "docs check <file>"',
        undefined,
        {
          reason: verb === undefined ? 'missing_argument' : 'invalid_argument',
          suggestion: 'run `gladoffice help docs`',
        },
      )
  }
}

type Args = Parameters<CommandDef['run']>[0]

function parseRange(spec: string | undefined, count: number): [number, number] | undefined {
  if (spec === undefined) return undefined
  const m = /^(\d+)(?:-(\d+))?$/.exec(spec)
  if (!m) {
    throw new CliError(EXIT.usage, '--range must look like 3 or 3-10 (block indexes)', undefined, {
      reason: 'invalid_argument',
    })
  }
  const start = Number(m[1])
  const end = m[2] === undefined ? start : Number(m[2])
  if (start > end || end >= count) {
    throw new CliError(
      EXIT.usage,
      `--range out of bounds (0-${count - 1})`,
      { valid_range: [0, count - 1] },
      { reason: 'out_of_range', suggestion: `use block indexes between 0 and ${count - 1}` },
    )
  }
  return [start, end]
}

async function read(
  file: string | undefined,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const password = flagString(args, 'password')
  const path = resolveInput(file, ctx, 'docx')
  const input = await docsInput(path, password)
  const { docx } = input
  if (flagBool(args, 'texts')) {
    const detail = await readTexts(docx, 'docx')
    return { summary: `${basename(path)}: ${detail.texts.length} texts`, detail }
  }
  const doc = await openDocument(docx, 'read')
  try {
    const count = doc.editor.state.doc.childCount
    const range = parseRange(flagString(args, 'range'), count)
    const blocks = describeDocument(doc, range, previewChars(args, PREVIEW_CHARS))
    const detail: Record<string, unknown> = {
      blocks: count,
      range: range ? `${range[0]}-${range[1]}` : `0-${count - 1}`,
      items: blocks,
      units:
        "block indexes are 0-based positions in the body; id is the block's own (Word paragraph id) and does not move when blocks are added or removed; ops target either",
    }
    if (blocks.some((b) => b.table)) detail.tableStyles = listTableStyles(doc)
    if (flagBool(args, 'html')) {
      const [s, e] = range ?? [0, count - 1]
      detail.html = blockRangeHtml(doc, s, e)
    }
    if (flagBool(args, 'comments')) detail.comments = listComments(doc)
    if (flagBool(args, 'revisions')) {
      detail.revisions = listRevisions(doc)
      const left = changesLeft(doc)
      if (left.length) detail.revisions_elsewhere = left
    }
    if (flagBool(args, 'styles')) detail.styles = listStyles(doc)
    if (flagBool(args, 'header-footer')) detail.headerFooter = headerFooterState(doc)
    if (flagBool(args, 'sections')) detail.sections = listSections(doc)
    if (flagBool(args, 'fields')) {
      detail.fields = readFields(doc)
      detail.headerFooterFields = headerFooterFields(docx)
    }
    if (flagBool(args, 'notes')) detail.notes = listNotes(doc)
    // each family with its embedding status, and the stored setting (font-embedding.md, 6)
    detail.fonts = await fontsField(docx, 'docx')
    // the file's Info (docs/spec/document-info.md, CLI and MCP); a .gladdoc's in full
    detail.info = docsInfo(input, path)
    return { summary: `${basename(path)}: ${count} blocks`, detail }
  } finally {
    closeDocument(doc)
  }
}

async function check(
  file: string | undefined,
  password: string | undefined,
  ctx: CommandContext,
): Promise<CommandResult> {
  const path = resolveInput(file, ctx, 'docx')
  // a .gladdoc is checked as a package first (a merge left a conflict marker): those issues
  // come alone, as its docx cannot be read until they are fixed
  const gladdoc = await readGladdoc(path)
  // the same check as `gladdoc check`, a folder's stray files included (MCP has no gladdoc tool)
  const files = gladdoc?.form === 'folder' ? withUnreadNames(path, gladdoc.files) : gladdoc?.files
  const own: IssueDraft[] = (files ? checkGladdoc(files) : []).map((i) => ({
    code: `gladdoc_${i.code}`,
    level: i.severity,
    path: `${i.path}${i.line ? `:${i.line}` : ''}`,
    message: i.message,
  }))
  if (own.some((i) => i.level === 'error')) return checkResult(path, own, DOCS_CHECKS)
  const docx = gladdoc
    ? gladdocDocx(gladdoc, path)
    : (await officePackage(path, password, 'docx')).plain
  const info = docsInfo({ docx, ...(gladdoc && { gladdoc }) }, path)
  const doc = await openDocument(docx, 'read')
  try {
    return checkResult(path, [...own, ...checkDocument(doc, info)], DOCS_CHECKS)
  } finally {
    closeDocument(doc)
  }
}

function trackFlag(args: Args): string | undefined {
  if (!flagBool(args, 'track')) return undefined
  return flagString(args, 'author')?.trim() || 'AI Assistant'
}

/** the ops `--track` has nothing to record for: they change no text or formatting */
const UNTRACKED_OPS = new Set([
  ...READING_OPS,
  ...['addComment', 'replyComment', 'resolveComment', 'deleteComment'],
  ...['acceptChanges', 'rejectChanges', 'setDocumentInfo'],
])

/** Whether the document has Word's Track Changes switched on. */
function tracksChanges(docx: Uint8Array): boolean {
  const part = readZipDirectory(docx)?.entries.find((e) => e.name === 'word/settings.xml')
  const setting = /<w:trackRevisions\b[^>]*>/.exec((part && readZipEntryText(docx, part)) ?? '')
  return !!setting && !/w:val=["'](?:0|false|off)["']/.test(setting[0])
}

async function apply(
  file: string | undefined,
  args: Args,
  ctx: CommandContext,
): Promise<CommandResult> {
  const password = flagString(args, 'password')
  const path = resolveInput(file, ctx, 'docx')
  assertOfficeOut(args, 'docx', path, 'gladdoc')
  const { text, source } = readOpsInput(args, ctx)
  const { ops, aliased } = await canonicalOps(parseOpsArray(text, source, ctx.warn), 'docs')
  const dryRun = flagBool(args, 'dry-run')
  const mode = batchMode(args)
  const trackAuthor = trackFlag(args)
  const input = await docsInput(path, password)
  const doc = await openDocument(input.docx)
  try {
    let outcome: DocOpsOutcome
    try {
      // strict runs like best-effort on the in-memory document, so every rejection is
      // found in one pass; it then writes nothing (docs/spec/agent-editors.md, Op batches)
      outcome = await applyDocOps(doc, ops as Record<string, unknown>[], {
        ctx,
        mode: 'best-effort',
        baseDir: source === 'stdin' ? undefined : dirname(source),
        ...(trackAuthor ? { trackAuthor } : {}),
        author: flagString(args, 'author')?.trim() || undefined,
      })
    } catch (err) {
      throw err instanceof CliError ? failedBatch(err, ops.length) : err
    }
    const { results, failures, noops } = outcome
    const counts = batchCounts(ops.length, results.length, failures.length, noops.length)
    if (mode === 'strict' && failures.length)
      throw rejectedBatch(failures, ops.length, (f) => opSuggestion(f, 'docs'))
    // an op that ran and changed nothing is a warning carrying its batch index, never an applied op
    for (const n of noops)
      ctx.warn({ code: 'op_no_change', message: `op ${n.index} (${n.op}): ${n.output}` })
    if (!results.length && failures.length) {
      const first = failures[0]!
      throw new CliError(
        EXIT.usage,
        `no ops were applied: op ${first.index} (${first.op}) rejected: ${first.message}`,
        { failures, batch: counts },
        { reason: first.code, suggestion: opSuggestion(first, 'docs') },
      )
    }
    if (!trackAuthor && results.some((r) => !UNTRACKED_OPS.has(r.op)) && tracksChanges(input.docx))
      ctx.warn({
        code: 'track_changes_on',
        message: `${basename(path)} has Track Changes switched on, but these edits are not recorded as tracked changes`,
        suggestion:
          'tell the user, or make the edits with --track (MCP track: true) on the file as it was before',
      })
    if (dryRun) {
      return batchResult(
        {
          summary: `dry run: ${results.length} of ${ops.length} ops validated, nothing written`,
          detail: {
            ...aliasedDetail(aliased),
            plan: results.map((r) => `${r.index}: ${r.op}: ${r.output.split('\n')[0]}`),
          },
        },
        counts,
        failures,
        true,
      )
    }
    const out = flagString(args, 'out')
    // ops that only read (listSources, findText) leave the file as it is
    if (out === undefined && results.every((r) => READING_OPS.has(r.op)))
      return batchResult(
        {
          summary: `read with ${results.length} of ${ops.length} ops, nothing written`,
          detail: { ...aliasedDetail(aliased), results },
        },
        counts,
        failures,
      )
    const output = resolveOutput(out, ctx, {
      fallback: path,
      force: flagBool(args, 'force'),
      // in-place edits overwrite by design; --out onto another existing file needs --force
      fresh: out !== undefined,
    })
    // --embed-fonts: the chosen fonts go into the saved docx (docs/spec/font-embedding.md, 6)
    const fonts = embedFontsFlag(args)
    const plain = await saveDocument(doc)
    const embedded = fonts && (await embedFontsInto(plain, 'docx', fonts, ctx))
    // setDocumentInfo: its fields over the Info the file had (doc-info.ts); a .gladdoc keeps
    // what Word cannot hold (docs/spec/gladdoc.md, Info)
    const info = docInfoPatch(ops)
    const saved = await withInfoPatch(embedded ? embedded.bytes : plain, 'docx', info, input.docx)
    const rich = info && patchedInfo(docsInfo(input, path), info)
    // a .gladdoc is written back in its form, carrying the ids of the files it held
    const gladdoc =
      out === undefined && input.gladdoc
        ? await writeGladdoc(output, saved, {
            form: input.gladdoc.form,
            previous: input.gladdoc.files,
            info: rich,
          })
        : out !== undefined && isGladdocPath(out)
          ? await writeGladdoc(output, saved, {
              form: outputForm(out, output),
              previous: input.gladdoc?.files,
              info: rich,
            })
          : // an encrypted source keeps its password (docs/spec/docs-encrypted-files.md)
            (await writeChecked(output, saved, { encrypt: input.encrypt }), undefined)
    // a docx reports the Info it holds, and what of the op it does not keep
    const held = info && !gladdoc ? readDocInfo(saved) : rich
    if (info && rich && held && !gladdoc) warnInfoNotKept(ctx.warn, 'docx', info, rich, held)
    return batchResult(
      {
        summary: `applied ${results.length} of ${ops.length} ops to ${basename(output)}`,
        outputPath: output,
        detail: {
          ...aliasedDetail(aliased),
          results,
          blocks: doc.editor.state.doc.childCount,
          ...(gladdoc ? { gladdoc } : {}),
          ...(embedded ? { fonts: { embedded: embedded.embedded, kept: embedded.kept } } : {}),
          ...(held ? { info: held } : {}),
        },
      },
      counts,
      failures,
    )
  } finally {
    closeDocument(doc)
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DOCS_WARNING_CODES = ['op_no_change', 'track_changes_on'] as const
