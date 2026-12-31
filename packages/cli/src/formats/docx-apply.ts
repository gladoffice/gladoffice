// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Applying Word ops: the docs-core executor, the HTML and side tools, DESIGN.md import (docx.ts).
import type { PathContext } from '../fs'
import type { BatchMode } from '../batch'
import { classifyOpError, opSuggestion, unknownFieldError, type OpFailure } from '../op-errors'
import { CliError, EXIT } from '../result'
import { outsideApp } from '../surface'
import { recordedChanges, UNTRACKED_NOTE } from '@gladoffice/docs-core/ai/held-marks'
import { designMdDocx, designMdError } from './design-md'
import { pageSetupAccess } from './docx-sections'
import type { OpenDocument } from './docx'
import {
  commentsAccess,
  notesAccess,
  headerFooterAccess,
  headerFooterPicture,
  listsAccess,
  insertImage,
  replacePicture,
  setPictureWatermark,
  docExtras,
  blockFieldSpans,
  fieldAround,
  fieldSpanName,
} from './docx-access'
import { docsCatalog, docsToolName, opNames, READING_OPS } from './docx-catalog'
import { REFERENCE_OPS, runReferenceOp } from './docx-references'
import { DOC_INFO_OP, docInfoError } from './doc-info'
import { TEXTS_OP, writtenTexts } from './office-texts'

export interface DocOpResult {
  index: number
  op: string
  output: string
}

export interface DocOpsOutcome {
  results: DocOpResult[]
  failures: OpFailure[]
  /** ops that ran but changed nothing (a target with nothing editable): warnings, not applied */
  noops: DocOpResult[]
}

const HTML_TOOLS = new Set(['insert_content', 'replace_blocks'])
/** app tools reachable headless besides the html pair; insert_image is built here (no renderer image bridge) */
const SIDE_TOOLS = new Set([
  'insert_chart',
  'edit_chart',
  'insert_smart_art',
  'edit_smart_art',
  'set_header_footer',
  'set_page_setup',
  'insert_section_break',
  'reply_comment',
  'resolve_comment',
  'edit_comment',
  'add_comment',
  'delete_comment',
  'read_comments',
  'read_revisions',
  'accept_changes',
  'reject_changes',
  'define_style',
  'list_styles',
  'set_watermark',
  'insert_text_box',
  'insert_footnote',
  'insert_endnote',
  'delete_note',
  'edit_note',
  'read_notes',
  'find_text',
  'insert_break',
  'set_design',
])

/**
 * A DESIGN.md as the document theme (docs/spec/stylepick.md 8.1): theme fonts and colours in
 * the theme part, and Heading 1-4 and Normal at the file's sizes, all written on save.
 */
export function importDesignMdDocx(
  doc: OpenDocument,
  markdown: unknown,
): { output?: string; error?: string } {
  if (typeof markdown !== 'string' || !markdown)
    return { error: "markdown must be the DESIGN.md file's text" }
  let theme: ReturnType<typeof designMdDocx>
  try {
    theme = designMdDocx(markdown, doc.side.themeFonts ?? doc.parsed.themeFonts)
  } catch (err) {
    return { error: designMdError(err) }
  }
  doc.side.themeFonts = theme.fonts
  doc.side.themeColors = theme.colors
  for (const up of theme.styles) {
    const prev = doc.side.styleUpserts.get(up.styleId)
    doc.side.styleUpserts.set(
      up.styleId,
      prev ? { ...prev, ...up, rPr: { ...prev.rPr, ...up.rPr } } : up,
    )
  }
  return {
    output: `Theme ${theme.name}: headings ${theme.fonts.major}, body ${theme.fonts.minor}, accent ${theme.colors.accent1}${theme.styles.length ? `; sizes of ${theme.styles.map((s) => s.styleId).join(', ')}` : ''}.`,
  }
}

export interface ApplyOptions {
  ctx?: PathContext
  /** folder of the ops file, for relative image paths */
  baseDir?: string
  /** record content edits as tracked changes by this author */
  trackAuthor?: string
  /** who comments and replies when the op names no author */
  author?: string
  mode?: BatchMode
}

/**
 * Every entry goes through the app's executeTool: apply_ops entries as an
 * `apply_ops` call, the html and side tools as themselves. That is what keeps
 * the tool layer's stale-document guard in step (it records the document it
 * last touched), so mixed batches behave like one in-app turn.
 *
 * A dry run executes the batch on the in-memory editor and simply never
 * saves: that is the only way index shifts from earlier entries are taken
 * into account when later ones are validated.
 */
export async function applyDocOps(
  doc: OpenDocument,
  ops: Record<string, unknown>[],
  opts: ApplyOptions = {},
): Promise<DocOpsOutcome> {
  const mode = opts.mode ?? 'strict'
  const results: DocOpResult[] = []
  const failures: OpFailure[] = []
  const noops: DocOpResult[] = []
  // reply_comment's author (CLI field; the in-app reply is always the assistant's)
  const reply: { author?: string } = {}
  const comments = commentsAccess(doc, reply, opts.author)
  const hf = headerFooterAccess(doc)
  const pageSetup = pageSetupAccess(doc)
  const extras = docExtras(doc)
  const notes = notesAccess(doc)
  const fields = await docOpFields()
  for (const [index, sent] of ops.entries()) {
    const name = typeof sent.op === 'string' ? sent.op : ''
    // a block named by its id (blockId, afterBlockId) runs as the index it has now
    const resolved = doc.mods.blockIdFields.withBlockIdFields(
      sent,
      doc.editor.state.doc,
      extras.paraIdOf,
    )
    const op = 'error' in resolved ? sent : resolved
    // a content op runs the in-app tool of that name (insertContent: insert_content)
    const tool = docsToolName(name)
    // a rejected op left the document as it was: the executor applies each call whole or not at all
    const rejected = (output: string): void => {
      const failure = classifyOpError(index, name, output)
      if (mode === 'strict') {
        throw new CliError(
          EXIT.usage,
          `op ${index} (${name || '?'}) rejected: ${output}`,
          { failures: [failure] },
          { reason: failure.code, suggestion: opSuggestion(failure, 'docs') },
        )
      }
      failures.push(failure)
    }
    const blocksBefore = doc.editor.state.doc
    const changesBefore = opts.trackAuthor ? recordedChanges(blocksBefore) : ''
    let ownPath = true
    const locks = doc.editor.storage.controlLocks
    locks.refused = null
    const fieldError =
      unknownFieldError(name, sent, fields.get(name)) ??
      ('error' in resolved ? String(resolved.error) : insideFieldError(doc, op))
    if (fieldError) {
      rejected(fieldError)
    } else if (tool === 'insert_image' || tool === 'insert_picture') {
      const r = await insertImage(doc, op, opts, tool === 'insert_picture')
      if (r.error) rejected(r.error)
      else results.push({ index, op: name, output: r.output! })
    } else if (tool === 'replace_picture' || tool === 'crop_picture') {
      const r =
        tool === 'replace_picture'
          ? await replacePicture(doc, op, opts)
          : await (await import('./docx-crop')).cropPicture(doc, op, opts)
      if (r.error) rejected(r.error)
      else results.push({ index, op: name, output: r.output! })
    } else if (name === DOC_INFO_OP) {
      // the file's Info: docs apply writes it into the saved docx (doc-info.ts)
      const error = docInfoError(op)
      if (error) rejected(error)
      else results.push({ index, op: name, output: "the file's Info is set on save" })
    } else if (name === TEXTS_OP) {
      const r = opts.trackAuthor
        ? { error: `${TEXTS_OP} cannot be recorded as tracked changes` }
        : await writtenTexts(doc.parsed.internal.originalBytes, 'docx', op, ops)
      if ('error' in r) rejected(r.error)
      else {
        doc.side.translated = r.bytes
        const count = Object.keys(op.texts as object).length
        results.push({ index, op: name, output: `${count} texts written` })
      }
    } else if (name === 'importDesignMd') {
      const r = importDesignMdDocx(doc, op.markdown)
      if (r.error) rejected(r.error)
      else results.push({ index, op: name, output: r.output! })
    } else if (REFERENCE_OPS.includes(name)) {
      // a refusal names the ops to use; an answer is the document's data (tags), kept as is
      const r = runReferenceOp(doc, op, opts.trackAuthor)
      if (r.error) rejected(opNames(r.error))
      else results.push({ index, op: name, output: r.output! })
    } else if (tool === 'set_watermark' && typeof op.image === 'string') {
      const r = await setPictureWatermark(doc, op, opts)
      if (r.error) rejected(r.error)
      else results.push({ index, op: name, output: r.output! })
    } else {
      reply.author =
        tool === 'reply_comment' && typeof op.author === 'string' && op.author.trim()
          ? op.author.trim()
          : undefined
      let side = op
      if (tool === 'set_header_footer' && typeof op.image === 'string') {
        // the picture is read here (a local path too); the op then runs with its bytes
        const r = await headerFooterPicture(op, opts)
        if ('error' in r) {
          rejected(r.error)
          continue
        }
        side = r.input
      }
      const call = HTML_TOOLS.has(tool)
        ? { id: `gladoffice-${index}`, name: tool, input: htmlToolInput(doc, tool, op) }
        : SIDE_TOOLS.has(tool)
          ? { id: `gladoffice-${index}`, name: tool, input: sideToolInput(doc, tool, side) }
          : { id: `gladoffice-${index}`, name: 'apply_ops', input: { ops: [op] } }
      ownPath = false
      const before = doc.editor.state.doc
      const exec = await doc.mods.tools.executeTool(
        doc.editor,
        call,
        doc.numIds,
        opts.trackAuthor ? { author: opts.trackAuthor } : undefined,
        undefined,
        null,
        comments,
        hf,
        undefined,
        pageSetup,
        extras,
        notes,
      )
      if (HTML_TOOLS.has(tool)) doc.mods.listOps.settlePendingNumbers(doc.editor, listsAccess(doc))
      // the in-app executor reports a target that matched nothing as a soft result; for a
      // scripted batch that is a wrong index, so the op counts as rejected
      if (exec.isError || /^No matching (blocks|paragraphs)/i.test(exec.output))
        rejected(opNames(executorError(exec.output, op)))
      else if (call.name === 'apply_ops' && !exec.mutated && doc.editor.state.doc === before)
        noops.push({ index, op: name, output: opNames(executorError(exec.output, op)) })
      else
        results.push({
          index,
          op: name,
          // a reading quotes the document, which no tool-name wording may change
          output: READING_OPS.has(name) ? exec.output : batchIndexOutput(exec.output, index, name),
        })
    }
    // results only gets this op when it applied
    const last = results[results.length - 1]
    if (last?.index !== index) continue
    if (locks.refused) {
      results.pop()
      rejected(locks.refused)
      continue
    }
    last.output += blockShift(blocksBefore, doc)
    // the ops above that do not run in the in-app executor, which says this itself
    if (opts.trackAuthor && ownPath && recordedChanges(doc.editor.state.doc) === changesBefore)
      last.output += `\n${UNTRACKED_NOTE}`
  }
  return { results, failures, noops }
}

/**
 * Indexes in a batch are sequential: each op sees the document as the ops before it left
 * it (docs/spec/docs-shared-agent.md). An op that adds or removes blocks says so, with
 * where the later indexes move.
 */
function blockShift(before: OpenDocument['editor']['state']['doc'], doc: OpenDocument): string {
  const after = doc.editor.state.doc
  const delta = after.childCount - before.childCount
  if (delta === 0) return ''
  let at = 0
  while (at < Math.min(before.childCount, after.childCount) && before.child(at) === after.child(at))
    at++
  const n = Math.abs(delta)
  return `\nblocks ${before.childCount} → ${after.childCount}: ${n} ${delta > 0 ? 'added' : 'removed'} at block ${at}; later ops see block ${at} and after moved by ${delta > 0 ? '+' : '-'}${n}`
}

/**
 * A block placed inside a field that spans blocks (between a table of contents' begin and
 * end) would be dropped when Word updates the field: such an insert is refused, with the
 * positions on either side of the field.
 */
function insideFieldError(doc: OpenDocument, op: Record<string, unknown>): string | null {
  const bounds: Array<[string, number, number]> = []
  if (typeof op.afterBlockIndex === 'number')
    bounds.push(['afterBlockIndex', op.afterBlockIndex, op.afterBlockIndex])
  if (op.op === 'replaceBlocks') {
    if (typeof op.startBlockIndex === 'number')
      bounds.push(['startBlockIndex', op.startBlockIndex, op.startBlockIndex - 1])
    if (typeof op.endBlockIndex === 'number')
      bounds.push(['endBlockIndex', op.endBlockIndex, op.endBlockIndex])
  }
  if (!bounds.length) return null
  const spans = blockFieldSpans(doc)
  for (const [key, value, after] of bounds) {
    const span = fieldAround(spans, after)
    if (!span) continue
    const before =
      span.first === 0 ? 'at the start (afterBlockIndex -1)' : `after block ${span.first - 1}`
    return `${key} ${value} is inside ${fieldSpanName(span)}: a block there would sit in the field's result, which Word replaces when it updates the field. Insert ${before} or after block ${span.last}.`
  }
  return null
}

/**
 * A successful executor output as the CLI tells it: the op's own batch index where the
 * one-op in-app batch says "op #0", and the app-only tools named as the CLI command.
 */
function batchIndexOutput(output: string, index: number, name: string): string {
  const said = outsideApp(output.replace(/\bop #0 /g, `op #${index} `), 'cli').replace(
    /^Inserted (footnote|endnote) \S+ in block (\d+)\.$/,
    'Inserted $1 in block $2; the save gives it its id, which readNotes tells.',
  )
  // its answer names the ops for the matches that remain, and quotes no document text
  return /^find_?replace$/i.test(name) ? opNames(said) : said
}

/**
 * The executor speaks for a one-op in-app batch: "op #0", "Nothing was applied (atomic)…" and
 * "the document was not changed". Headless, each entry is its own call, the CLI names the
 * batch index and says what was applied, so those parts would only contradict it.
 */
function executorError(output: string, op: Record<string, unknown>): string {
  // a text search that found nothing is not a wrong block index
  const searched =
    op.op === 'findReplace' ? op.find : op.op === 'setMatchedFont' ? op.text : undefined
  if (typeof searched === 'string' && /^No matching (blocks|paragraphs)/i.test(output))
    return `No matching text: ${JSON.stringify(searched)} does not occur in the ${op.target ? 'target blocks' : 'document text'} (tracked deletions and protected blocks are not searched).${/\nop #0 findReplace: .*/.exec(output)?.[0].replace(/^.* findReplace: m/s, ' M') ?? ''}`
  return outsideApp(output, 'cli')
    .replace(/^op #0:? /, '')
    .replace(/\nNothing was applied \(atomic\)[^\n]*$/, '')
    .replace(/; the document was not changed\./, '.')
    .replace(/; the document was not changed/, '')
}

let opFieldsCache: Promise<Map<string, readonly string[]>> | undefined

/** The fields each docs op takes (besides `op`), from the same catalog the guide prints. */
function docOpFields(): Promise<Map<string, readonly string[]>> {
  opFieldsCache ??= docsCatalog().then(
    ({ catalog }) =>
      new Map(
        catalog.ops.map((entry) => [
          entry.op,
          entry.schema
            ? Object.keys(entry.schema.properties ?? {})
            : [...(entry.target === 'none' ? [] : ['target']), ...(entry.keys ?? [])],
        ]),
      ),
  )
  return opFieldsCache
}

/** insert_content / insert_chart / insert_smart_art without a position append at the end; the in-app default ("after the cursor") has no meaning headless. */
function htmlToolInput(
  doc: OpenDocument,
  name: string,
  op: Record<string, unknown>,
): Record<string, unknown> {
  const { op: _op, ...input } = op
  if (name === 'insert_content' && input.afterBlockIndex === undefined) {
    input.afterBlockIndex = doc.editor.state.doc.childCount - 1
  }
  return input
}

function sideToolInput(
  doc: OpenDocument,
  name: string,
  op: Record<string, unknown>,
): Record<string, unknown> {
  const { op: _op, ...input } = op
  if (
    (name === 'insert_chart' || name === 'insert_smart_art') &&
    input.afterBlockIndex === undefined
  ) {
    input.afterBlockIndex = doc.editor.state.doc.childCount - 1
  }
  return input
}
