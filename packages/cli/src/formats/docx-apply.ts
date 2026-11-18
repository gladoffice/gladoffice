// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Applying Word ops: the docs-core executor, the HTML and side tools, DESIGN.md import (docx.ts).
import type { PathContext } from '../fs'
import type { BatchMode } from '../batch'
import { classifyOpError, opSuggestion, type OpFailure } from '../op-errors'
import { CliError, EXIT } from '../result'
import { didYouMean } from '../suggest'
import { outsideApp } from '../surface'
import { designMdDocx, designMdError } from './design-md'
import { pageSetupAccess } from './docx-sections'
import type { OpenDocument } from './docx'
import {
  commentsAccess,
  notesAccess,
  headerFooterAccess,
  insertImage,
  setPictureWatermark,
  docExtras,
  blockFieldSpans,
  fieldAround,
  fieldSpanName,
} from './docx-access'
import { docsCatalog } from './docx-catalog'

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
  /** ops after the first rejection under stop_on_error, never attempted */
  skipped: number
}

const HTML_TOOLS = new Set(['insert_content', 'replace_blocks'])
/** app tools reachable headless besides the html pair; insert_image is built here (no renderer image bridge) */
const SIDE_TOOLS = new Set([
  'insert_chart',
  'edit_chart',
  'set_header_footer',
  'set_page_setup',
  'insert_section_break',
  'reply_comment',
  'resolve_comment',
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
  const mode = opts.mode ?? 'atomic'
  const results: DocOpResult[] = []
  const failures: OpFailure[] = []
  const noops: DocOpResult[] = []
  // reply_comment's author (CLI field; the in-app reply is always the assistant's)
  const reply: { author?: string } = {}
  const comments = commentsAccess(doc, reply)
  const hf = headerFooterAccess(doc)
  const pageSetup = pageSetupAccess(doc)
  const extras = docExtras(doc)
  const notes = notesAccess(doc)
  const fields = await docOpFields()
  for (const [index, op] of ops.entries()) {
    const name = typeof op.op === 'string' ? op.op : ''
    // a rejected op left the document as it was: the executor applies each call whole or not at all
    const rejected = (output: string): boolean => {
      const failure = classifyOpError(index, name, output)
      if (mode === 'atomic') {
        throw new CliError(
          EXIT.usage,
          `op ${index} (${name || '?'}) rejected: ${output}`,
          { failures: [failure] },
          { reason: failure.reason, suggestion: opSuggestion(failure, 'docs') },
        )
      }
      failures.push(failure)
      return true
    }
    let failed = false
    const blocksBefore = doc.editor.state.doc
    const fieldError = unknownFieldError(name, op, fields) ?? insideFieldError(doc, op)
    if (fieldError) {
      failed = rejected(fieldError)
    } else if (name === 'insert_image' || name === 'insert_picture') {
      const r = await insertImage(doc, op, opts, name === 'insert_picture')
      if (r.error) failed = rejected(r.error)
      else results.push({ index, op: name, output: r.output! })
    } else if (name === 'importDesignMd') {
      const r = importDesignMdDocx(doc, op.markdown)
      if (r.error) failed = rejected(r.error)
      else results.push({ index, op: name, output: r.output! })
    } else if (name === 'set_watermark' && typeof op.image === 'string') {
      const r = await setPictureWatermark(doc, op, opts)
      if (r.error) failed = rejected(r.error)
      else results.push({ index, op: name, output: r.output! })
    } else {
      reply.author =
        name === 'reply_comment' && typeof op.author === 'string' && op.author.trim()
          ? op.author.trim()
          : undefined
      const call = HTML_TOOLS.has(name)
        ? { id: `gladoffice-${index}`, name, input: htmlToolInput(doc, name, op) }
        : SIDE_TOOLS.has(name)
          ? { id: `gladoffice-${index}`, name, input: sideToolInput(doc, name, op) }
          : { id: `gladoffice-${index}`, name: 'apply_ops', input: { ops: [op] } }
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
      // the in-app executor reports a target that matched nothing as a soft result; for a
      // scripted batch that is a wrong index, so the op counts as rejected
      if (exec.isError || /^No matching (blocks|paragraphs)/i.test(exec.output))
        failed = rejected(executorError(exec.output, op))
      else if (call.name === 'apply_ops' && !exec.mutated && doc.editor.state.doc === before)
        noops.push({ index, op: name, output: executorError(exec.output, op) })
      else results.push({ index, op: name, output: batchIndexOutput(exec.output, index) })
    }
    const last = results[results.length - 1]
    if (!failed && last?.index === index) last.output += blockShift(blocksBefore, doc)
    if (failed && mode === 'stop_on_error') {
      return { results, failures, noops, skipped: ops.length - index - 1 }
    }
  }
  return { results, failures, noops, skipped: 0 }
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
  while (
    at < Math.min(before.childCount, after.childCount) &&
    before.child(at) === after.child(at)
  )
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
  if (op.op === 'replace_blocks') {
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
    const before = span.first === 0 ? 'at the start (afterBlockIndex -1)' : `after block ${span.first - 1}`
    return `${key} ${value} is inside ${fieldSpanName(span)}: a block there would sit in the field's result, which Word replaces when it updates the field. Insert ${before} or after block ${span.last}.`
  }
  return null
}

/**
 * A successful executor output as the CLI tells it: the op's own batch index where the
 * one-op in-app batch says "op #0", and the app-only tools named as the CLI command.
 */
function batchIndexOutput(output: string, index: number): string {
  return outsideApp(output.replace(/\bop #0 /g, `op #${index} `), 'cli')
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
    return `No matching text: ${JSON.stringify(searched)} does not occur in the ${op.target ? 'target blocks' : 'document text'} (tracked deletions and protected blocks are not searched).`
  return outsideApp(output, 'cli')
    .replace(/^op #0 /, '')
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

/**
 * A misspelt field (`colour` for `color`) must not be dropped without a word: the op is
 * rejected with the closest allowed field, as design_apply does. Unknown op names are left
 * to the executor, which lists the supported ops.
 */
function unknownFieldError(
  name: string,
  op: Record<string, unknown>,
  fields: Map<string, readonly string[]>,
): string | null {
  const allowed = fields.get(name)
  if (!allowed) return null
  const unknown = Object.keys(op).filter((key) => key !== 'op' && !allowed.includes(key))
  if (unknown.length === 0) return null
  const named = unknown
    .map((key) => {
      const guess = didYouMean(key, allowed)
      return guess ? `"${key}" (did you mean "${guess}"?)` : `"${key}"`
    })
    .join(', ')
  return `${name}: unknown field${unknown.length > 1 ? 's' : ''} ${named}; allowed: ${allowed.join(', ') || 'none'}`
}

/** insert_content / insert_chart without a position append at the end; the in-app default ("after the cursor") has no meaning headless. */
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
  if (name === 'insert_chart' && input.afterBlockIndex === undefined) {
    input.afterBlockIndex = doc.editor.state.doc.childCount - 1
  }
  return input
}
