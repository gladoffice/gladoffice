// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { assistantEdit } from '../editor/control-locks'
import { latexParserLoaded, latexParserReady } from '../editor/equation'
import type { Editor } from '@tiptap/core'
import { DocsHostUnavailableError } from '../host'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { CommentInfo, FindHits, ParsedDoc } from '@gladoffice/docx-engine'
import type { AgentToolCall } from '../shared/ipc'
import { t } from '../i18n/locale'
import { loadModel3dOps, needsModel3dOps } from './model3d-op-catalog'
import { hasDesignMdOp, importDesignMdOps, type AiDesignAccess } from './design-tool'
import { hasInfoOp, infoContextLines, setInfoOps, type AiInfoAccess } from './info-tool'
import type { AiTrackChangesAccess } from './track-mode'
import { recordedChanges, UNTRACKED_NOTE } from './held-marks'
import type { FindPlace } from './ops'
import type { AiPageSetupAccess } from './page-setup'
import type { AiWatermarkAccess } from './floating-ops'
import type { AiStyleAccess } from './style-ops'
import type { PendingNumberingPort } from '../editor/pending-numbering'
import { accessibilityReport, loadMoreOps, needsMoreOps } from './more-op-catalog'
import { canonicalDocOps, type Op } from './ops'
import { textOutsideBody } from './find-places'
import { validateSelector } from './revision-ops'
import type { AiNotesAccess } from './note-ops'
import type { HfRequest } from './hf-access'
import type { ParaIdLookup } from './block-ids'
import { atIndexes, isNumbered, sectionNumbers } from './block-numbers'
import { DraftLanding, type AiDocWriter, type DocWriteResult } from './doc-writer'
import {
  insertBlocksAfter,
  isBlankDocument,
  parseHtmlFragment,
  replaceBlockRange,
  type AiHfState,
  type AiTrack,
  type NumIds,
  type SelectionScope,
} from './protocol'
import { fail, resolveWritePosition } from './tools/tool-helpers'
import { executeAsyncTool, headerFooterPicture, setPictureWatermark } from './tools/image-tools'
import { executeSyncTool } from './tools/sync-tool'
export { AGENT_TOOLS } from './tools/agent-tools'
export { resolveWritePosition } from './tools/tool-helpers'
export { sniffImageMime } from './tools/image-tools'

/**
 * App-owned header/footer state, handed to the tool executor. Writes run the
 * same commit path as on-canvas editing (variant routing, per-section edits,
 * dirty flags), so the docx save path needs no changes.
 */
export interface AiHeaderFooterAccess {
  read(): AiHfState
  /** every header and footer with its text, its section named by `sections` (hf-access.ts hfTexts) */
  texts?(sections?: readonly number[]): FindPlace[]
  /** returns an error message, or null on success (hf-access.ts setHf) */
  set(req: HfRequest): string | null
}

/**
 * The App-owned comments store, handed to the tool executor. Mutations run
 * the same review-actions code paths as the comments pane, so AI replies and
 * resolves behave exactly like manual ones (anchors, dirty flags, docx save).
 */
/** Document-level stores beyond the PM doc (styles.xml, the page watermark), handed to the tool executor. */
export interface AiDocExtras {
  styles?: AiStyleAccess
  /** pending list numbering (docs/spec/docs-shared-agent.md, List numbering) */
  lists?: PendingNumberingPort
  watermark?: AiWatermarkAccess
  trackChanges?: AiTrackChangesAccess
  /** the source after settling changes outside the text */
  revisionSource?: () => ParsedDoc | undefined
  /** settles those, for `all: true` (editor/settle-elsewhere.ts); false when there are none */
  settleElsewhere?: (mode: 'accept' | 'reject') => Promise<boolean>
  /** findReplace in headers, footers, notes and text boxes (glad/replace-text.ts): how many */
  replaceElsewhere?: (hits: FindHits, author?: string) => Promise<number>
  design?: AiDesignAccess
  /** File › Document properties' Info (docs/spec/document-info.md, Agents) */
  info?: AiInfoAccess
  /** the opened file's paragraph ids, for apply_ops { id } targets (docs/spec/agent-editors.md, Docs block ids) */
  paraIdOf?: ParaIdLookup
  /** the Normal style's size: the unit of an indent's left and right characters */
  normalSizeHalfPoints?: number
}

export interface AiCommentsAccess {
  list(): CommentInfo[]
  /** false when the parent thread or its anchor no longer exists */
  reply(parentId: string, text: string): boolean
  /** false when the thread does not exist; `done` false reopens it */
  resolve(id: string, done?: boolean): boolean
  /** the comment's new text; false when the id does not exist */
  edit?(id: string, text: string): boolean
  /** new thread anchored to the range; the new comment's id, null when the range holds no text */
  add?(range: { from: number; to: number }, text: string, meta: CommentAuthorMeta): string | null
  /** the comment and its replies, anchors included; false when the id does not exist */
  remove?(id: string): boolean
}

export interface CommentAuthorMeta {
  author?: string
  initials?: string
}

/**
 * Selection frozen at context build, valid only while `doc` is still the live
 * document. A user click elsewhere keeps the doc identical (selection-only
 * transaction) so the freeze holds; once any edit lands, the live selection —
 * which ProseMirror has remapped through those edits — is the correct target
 * again and the frozen block indexes would drift, so the freeze is dropped.
 */
export interface FrozenSelection {
  scope: SelectionScope
  doc: ProseMirrorNode
}

export interface ToolExecution {
  /** result text fed back to the model */
  output: string
  isError?: boolean
  /** true when the tool changed the document */
  mutated: boolean
  /** short human-readable label for the chat activity chip */
  summary: string
}

/** reads, comments and review decisions: nothing for Track Changes to record */
const NOT_CONTENT = /^(get|read|list|find|check)_|comment|_changes$/

export function executeTool(
  editor: Editor,
  call: AgentToolCall,
  numIds: NumIds,
  track?: AiTrack,
  signal?: AbortSignal,
  frozen?: FrozenSelection | null,
  comments?: AiCommentsAccess,
  hf?: AiHeaderFooterAccess,
  writer?: AiDocWriter,
  pageSetup?: AiPageSetupAccess,
  extras?: AiDocExtras,
  notes?: AiNotesAccess,
): ToolExecution | Promise<ToolExecution> {
  // formulas are built and read with the LaTeX parser, which loads just after the editor
  // (equations.md 2): a tool call that comes first waits for it
  if (!latexParserLoaded())
    return latexParserReady.then(() =>
      executeTool(
        editor,
        call,
        numIds,
        track,
        signal,
        frozen,
        comments,
        hf,
        writer,
        pageSetup,
        extras,
        notes,
      ),
    )
  // a DESIGN.md as the theme: the host's import, its parser loaded on use (stylepick.md 8.1)
  if (call.name === 'apply_ops' && hasDesignMdOp(call.input.ops))
    return importDesignMdOps(call.input, extras?.design).then(
      (done) =>
        'error' in done
          ? fail(t('aiSumSetDesign'), done.error)
          : { output: done.output, mutated: false, summary: t('aiSumSetDesign') }, // document stores, written on save
    )
  // the file's Info: the Document properties dialog's path, not an undo step (document-info.md, Agents)
  if (call.name === 'apply_ops' && hasInfoOp(call.input.ops))
    return setInfoOps(call.input, extras?.info).then((done) =>
      'error' in done
        ? fail(t('appDocPropsTitle'), done.error)
        : { output: done.output, mutated: false, summary: t('appDocPropsTitle') },
    )
  if (call.name === 'check_accessibility')
    return accessibilityReport(editor, extras?.info, extras?.design?.pageColor?.()).then(
      (output) => ({ output, mutated: false, summary: t('aiSumCheckAccessibility') }),
    )
  // the context ends with the Info line, read through the host (its reader loads on use)
  if (call.name === 'get_document_context' && extras?.info) {
    const { info, ...rest } = extras
    return info.read().then(async (values) => {
      const exec = await executeTool(
        editor,
        call,
        numIds,
        track,
        signal,
        frozen,
        comments,
        hf,
        writer,
        pageSetup,
        rest,
        notes,
      )
      return { ...exec, output: [exec.output, ...infoContextLines(values)].join('\n') }
    })
  }
  // a 3D op's checks and changes load on use (docs-model3d.md, Laziness and budgets), and so
  // do the list, tab-stop and row-height ops' (docs-shared-agent.md, List numbering) and the
  // Design tab's presets
  // by their canonical names: find_replace needs findReplace's code (agent-editors.md, Op aliases)
  const canonical = call.name === 'apply_ops' ? canonicalDocOps(call.input.ops) : undefined
  const model3d = needsModel3dOps(canonical)
  const more = needsMoreOps(canonical)
  const presets = call.name === 'set_design' ? extras?.design?.presetsReady?.() : null
  if ((call.name === 'apply_ops' && (model3d || more)) || presets)
    return Promise.all([model3d && loadModel3dOps(), more && loadMoreOps(), presets]).then(() =>
      executeTool(
        editor,
        call,
        numIds,
        track,
        signal,
        frozen,
        comments,
        hf,
        writer,
        pageSetup,
        extras,
        notes,
      ),
    )
  if (call.name !== 'write_document')
    try {
      const { doc } = editor.state
      call = { ...call, input: atIndexes(call.input, doc) }
      if (pageSetup && isNumbered(doc) && Number.isInteger(call.input.section)) {
        const numbers = sectionNumbers(doc, pageSetup.list())
        const section = numbers.indexOf(Number(call.input.section))
        if (section < 0) throw new Error(`section must be one of ${numbers.join(', ')}`)
        call.input.section = section
      }
    } catch (error) {
      return fail(call.name, (error as Error).message)
    }
  const scope = frozen && frozen.doc === editor.state.doc ? frozen.scope : null
  // some edits have no revision form here (headers, notes, page setup…): the answer says so
  const tracked =
    (track || editor.storage.trackChanges?.enabled) && !NOT_CONTENT.test(call.name)
      ? recordedChanges(editor.state.doc)
      : null
  const locks = editor.storage.controlLocks
  const { doc } = editor.state
  if (locks) locks.refused = null
  const noted = (exec: ToolExecution): ToolExecution =>
    locks?.refused && !exec.isError
      ? { ...fail(call.name, locks.refused), mutated: editor.state.doc !== doc }
      : tracked === null ||
          exec.isError ||
          (call.name === 'apply_ops' && !exec.mutated) ||
          exec.output.includes(UNTRACKED_NOTE) ||
          recordedChanges(editor.state.doc) !== tracked
        ? exec
        : { ...exec, output: `${exec.output}\n${UNTRACKED_NOTE}` }
  // Async tools take a separate Promise branch; the other sync tools keep returning
  // synchronously (doesn't break existing tests).
  if (
    call.name === 'insert_image' ||
    call.name === 'insert_picture' ||
    call.name === 'replace_picture' ||
    call.name === 'crop_picture'
  ) {
    return executeAsyncTool(editor, call, signal)
      .then(noted)
      .catch((error: unknown) => {
        if (error instanceof DocsHostUnavailableError) return fail(call.name, error.message)
        throw error
      })
  }
  const run = () =>
    assistantEdit(editor, () =>
      executeSyncTool(editor, call, numIds, track, scope, comments, hf, pageSetup, extras, notes),
    )
  const mode = /^(accept|reject)_changes$/.exec(call.name)?.[1] as 'accept' | 'reject' | undefined
  if (mode && extras?.settleElsewhere && Object.keys(validateSelector(call.input)).join() === 'all')
    return extras.settleElsewhere(mode).then(
      (done) => {
        const exec = run()
        if (!done) return noted(exec)
        const output = `The changes outside the text (headers, notes, text boxes, sections, styles) are ${mode}ed. ${exec.output}`
        return noted({ output, mutated: true, summary: exec.summary })
      },
      (error: Error) => fail(call.name, `nothing was changed: ${error.message}`),
    )
  if (call.name === 'write_document')
    return writeDocument(editor, call, numIds, track, signal, writer).then(noted)
  if (call.name === 'set_watermark' && typeof call.input.image === 'string')
    return setPictureWatermark(editor, call, signal, extras)
      .then(noted)
      .catch((error: unknown) => {
        if (error instanceof DocsHostUnavailableError) return fail(call.name, error.message)
        throw error
      })
  // set_header_footer's image: the bytes are read first, then the call runs as usual with them
  if (call.name === 'set_header_footer' && typeof call.input.image === 'string')
    return headerFooterPicture(editor, call, signal)
      .then((read) =>
        'error' in read
          ? fail(call.name, read.error)
          : executeSyncTool(
              editor,
              { ...call, input: read.input },
              numIds,
              track,
              scope,
              comments,
              hf,
            ),
      )
      .then(noted)
      .catch((error: unknown) => {
        if (error instanceof DocsHostUnavailableError) return fail(call.name, error.message)
        throw error
      })
  const exec = noted(run())
  const replace = extras?.replaceElsewhere
  if (call.name !== 'apply_ops' || !replace || exec.isError || call.input.dryRun === true)
    return exec
  const ops = canonical as Op[]
  if (!ops.some((op) => op.op === 'findReplace' && !op.target)) return exec
  const { enabled, author } = editor.storage.trackChanges ?? {}
  const outside = () =>
    textOutsideBody(hf, notes, comments, sectionNumbers(editor.state.doc, pageSetup?.list()))
  return import('./find-replace-op')
    .then((m) =>
      m.replaceElsewhere(exec, ops, editor, outside, (hits) =>
        replace(hits, track?.author ?? (enabled ? author : undefined)),
      ),
    )
    .catch((error: Error) => ({
      ...exec,
      output: `${exec.output}\nHeaders, footers, notes and text boxes were not changed: ${error.message}`,
    }))
}

async function writeDocument(
  editor: Editor,
  call: AgentToolCall,
  numIds: NumIds,
  track: AiTrack | undefined,
  signal: AbortSignal | undefined,
  writer: AiDocWriter | undefined,
): Promise<ToolExecution> {
  const summary = t('aiSumWriteDocument')
  const plan = String(call.input.plan ?? '').trim()
  if (!plan) return fail(summary, 'plan must not be empty')
  if (!writer) return fail(summary, 'document writing is not available here')
  const resolved = resolveWritePosition(editor, call.input)
  if ('error' in resolved) return fail(summary, resolved.error)
  const position = resolved.position
  const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v))
  const draft = new DraftLanding(editor, numIds, position)
  let result: DocWriteResult
  let rendered: string | null
  try {
    result = await writer.write(
      {
        plan,
        title: str(call.input.title),
        context: str(call.input.context),
      },
      (html) => draft.update(html),
      signal,
    )
  } finally {
    rendered = draft.finish()
  }
  if (editor.isDestroyed) return fail(summary, 'the document was closed')
  if (!result.ok || !result.html) {
    return fail(
      t('aiSumWriteDocumentFailed'),
      `The writer produced nothing (${result.error ?? 'no output'}); the document is unchanged. Tell the user briefly and offer to try again.`,
    )
  }
  let nodes: ReturnType<typeof parseHtmlFragment>
  try {
    nodes = parseHtmlFragment(result.html, numIds)
  } catch (e) {
    // a kept partial can end mid-formula: land what the user saw rendered instead
    if (!result.truncated || !rendered)
      return fail(t('aiSumWriteDocumentFailed'), e instanceof Error ? e.message : String(e))
    nodes = parseHtmlFragment(rendered, numIds)
  }
  if (nodes.length === 0)
    return fail(
      t('aiSumWriteDocumentFailed'),
      'the writer output did not parse into any content blocks',
    )
  // a blank document or an explicit rewrite replaces everything; text the user typed
  // into a formerly blank document while the draft streamed is kept, the content goes into the draft's slot
  if (
    position.kind === 'whole' &&
    (isBlankDocument(editor) || call.input.replaceDocument === true)
  ) {
    assistantEdit(editor, () =>
      replaceBlockRange(editor, 0, editor.state.doc.childCount - 1, nodes, track),
    )
  } else {
    assistantEdit(editor, () => insertBlocksAfter(editor, draft.indexBefore(), nodes, track))
  }
  const note = result.truncated
    ? ' The stream ended early, so the content is INCOMPLETE (the user chose to keep it): the tail is missing. Say so and offer to finish the missing sections with write_document (afterBlockIndex at the end) or insert_content.'
    : ''
  return {
    output: `Content written by the system (${nodes.length} block(s), ${result.html.length} chars).${note}\nReply with one or two sentences describing what was written; do not paste the content.`,
    mutated: true,
    summary: result.truncated ? t('aiSumWriteDocumentPartial') : summary,
  }
}
