// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { AgentToolCall } from '../../shared/ipc'
import { t } from '../../i18n/locale'
import type { SelectionScope } from '../protocol'
import { isBlankDocument } from '../protocol/context'
import type { WritePosition } from '../doc-writer'
import type { ToolExecution } from '../tools'

export const fail = (summary: string, output: string): ToolExecution => ({
  output,
  isError: true,
  mutated: false,
  summary,
})

export const clipText = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text

/**
 * A model that saw gateway-flattened tool results can regurgitate them as the
 * html argument (raw {"index":…} block dumps, literal </tool_response> tags);
 * reject those so protocol artifacts never land in the document as text.
 */
export function toolEchoError(html: string): string | null {
  if (/<\/?tool_response>/i.test(html)) {
    return 'html contains a literal <tool_response> tag — that is tool-protocol output, not document content; retry with the actual restricted-HTML fragment'
  }
  // the context/read dump shape is screened anywhere in the payload (fenced or
  // prose-wrapped dumps included) — it is never legitimate document content
  if (/"index"\s*:\s*\d+\s*,\s*"type"\s*:\s*"/.test(html)) {
    return 'html contains a raw JSON block dump, not an HTML fragment; retry with restricted HTML (e.g. <p>…</p>)'
  }
  // unwrap only a fully fenced payload; an embedded fence inside otherwise
  // valid HTML must not shadow the real content
  let candidate = html.trim()
  const fence = /^```[a-z]*\s*([\s\S]*?)```\s*$/i.exec(candidate)
  if (fence) candidate = fence[1].trim()
  if (!/^[[{]/.test(candidate)) return null
  try {
    JSON.parse(candidate)
    return 'html is raw JSON, not an HTML fragment; retry with restricted HTML (e.g. <p>…</p>)'
  } catch {
    return null // brace-led plain text is legitimate content
  }
}

/** <sel> only marks the user's selection in the context; a model echoing it would write the marker into the document */
export function contextMarkerError(html: string): string | null {
  return /<\/?sel\s*>/i.test(html)
    ? 'html contains <sel>: that marker only delimits the selection in the context and is not document content; retry without it'
    : null
}

/** the range selection tools act on: the frozen scope when valid, else the live selection; null for a caret */
export function selectionRange(
  editor: Editor,
  scope?: SelectionScope | null,
): { from: number; to: number } | null {
  if (scope) {
    if (!scope.isRange) return null
    if (scope.from !== undefined && scope.to !== undefined && scope.from < scope.to)
      return { from: scope.from, to: scope.to }
  }
  const { from, to, empty } = editor.state.selection
  return empty ? null : { from, to }
}

/** formatting the fragment expresses itself (tags), so it must not also be inherited from the old text */
export const FRAGMENT_MARK_TYPES = new Set(['bold', 'italic', 'underline', 'strike', 'link'])
export const REVISION_MARK_TYPES = new Set(['ins', 'del'])

/** Doc as last seen by the AI pipeline (context build / read / own write); a differing doc means the user edited in between. */
const docBaseline = new WeakMap<Editor, ProseMirrorNode>()

export function markDocSeen(editor: Editor): void {
  docBaseline.set(editor, editor.state.doc)
}

/** A streamed load tail is not a user edit: appending at the end keeps every block index the model saw valid. */
export function carryDocSeen(editor: Editor, before: ProseMirrorNode): void {
  if (docBaseline.get(editor) === before) docBaseline.set(editor, editor.state.doc)
}

export function editedExternally(editor: Editor): boolean {
  const seen = docBaseline.get(editor)
  return seen !== undefined && seen !== editor.state.doc
}

/** tools addressing the document by block index: refused after an external edit until the model re-reads */
const INDEX_WRITE_SUMMARIES: Record<string, () => string> = {
  insert_content: () => t('aiSumInsertContent'),
  write_document: () => t('aiSumWriteDocument'),
  replace_blocks: () => t('aiSumReplaceContent'),
  replace_selection: () => t('aiSumReplaceSelection'),
  apply_ops: () => t('aiSumApplyCommands'),
  insert_chart: () => t('aiSumInsertChart'),
  edit_chart: () => t('aiSumEditChart'),
  insert_smart_art: () => t('aiSumSmartArt'),
  edit_smart_art: () => t('aiSumSmartArt'),
  insert_section_break: () => t('aiSumInsertSectionBreak'),
  insert_break: () => t('aiSumInsertBreak'),
  accept_changes: () => t('aiSumAcceptChanges'),
  reject_changes: () => t('aiSumRejectChanges'),
  insert_text_box: () => t('aiSumInsertTextBox'),
  insert_picture: () => t('aiSumInsertPicture'),
  replace_picture: () => t('aiSumReplacePicture'),
  crop_picture: () => t('aiSumCropPicture'),
  insert_footnote: () => t('aiSumInsertFootnote'),
  insert_endnote: () => t('aiSumInsertEndnote'),
  add_comment: () => t('aiSumAddComment'),
}

/**
 * A step's summary for the user (the dock shows it as given): how many paragraphs, and the
 * heading they sit under, never block indexes.
 */
export function placeSummary(
  doc: ProseMirrorNode,
  index: number,
  count: number,
  key: 'aiSumReadParagraphs' | 'aiSumInsertedParagraphs' | 'aiSumReplacedParagraphs',
): string {
  let heading = ''
  for (let i = Math.min(index, doc.childCount - 1); i >= 0 && !heading; i--) {
    const node = doc.child(i)
    if (node.type.name === 'docHeading') heading = node.textContent.trim()
  }
  if (!heading) return t(key, { count })
  const short = heading.length > 40 ? `${heading.slice(0, 39)}…` : heading
  return t(`${key}Under` as const, { count, heading: short })
}

/** set_page_setup only addresses the document by index through blockIndex; section / all-sections stay valid */
export function staleSummaryOf(call: AgentToolCall): (() => string) | undefined {
  if (call.name === 'set_page_setup') {
    const { blockIndex } = call.input
    return blockIndex === undefined || blockIndex === null
      ? undefined
      : () => t('aiSumSetPageSetup')
  }
  return INDEX_WRITE_SUMMARIES[call.name]
}

export const STALE_DOC_ERROR =
  'The document was edited by the user since it was last read; block indexes may be stale. ' +
  'Call get_document_context (or read_blocks) to get the current state, then retry.'

export function rangeError(editor: Editor): string {
  return `block index invalid or out of range (the document has ${editor.state.doc.childCount} blocks); call get_document_context for fresh indexes`
}

/**
 * Where write_document drafts and lands its content, or the validation error. Here, not in
 * `../tools`, so the draft writer reads it without the tool executors, which load with an
 * agent's first call.
 */
export function resolveWritePosition(
  editor: Editor,
  input: Record<string, unknown>,
): { position: WritePosition } | { error: string } {
  const afterRaw = input.afterBlockIndex
  if (afterRaw !== undefined && afterRaw !== null) {
    if (
      !Number.isInteger(afterRaw) ||
      Number(afterRaw) < -1 ||
      Number(afterRaw) >= editor.state.doc.childCount
    )
      return { error: rangeError(editor) }
    return { position: { kind: 'after', index: Number(afterRaw) } }
  }
  if (isBlankDocument(editor) || input.replaceDocument === true)
    return { position: { kind: 'whole' } }
  return {
    error:
      'the document is not blank: pass afterBlockIndex to insert the new content after a block, or replaceDocument=true when the user asked to rewrite the whole document',
  }
}

export function validRange(
  editor: Editor,
  start: unknown,
  end: unknown,
): { start: number; end: number } | null {
  const count = editor.state.doc.childCount
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null
  const s = Number(start)
  const e = Number(end)
  // an out-of-range end must surface as an error, not silently clamp onto the wrong blocks
  if (s < 0 || e < s || e >= count) return null
  return { start: s, end: e }
}

/** Read the natural size of a dataURL image. */
export function imageSizeOf(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 })
    img.onerror = () => reject(new Error('image load failed'))
    img.src = dataUrl
  })
}

/** top-level index of the block containing the caret (doc end as fallback);
 *  a frozen scope wins over the live caret — it is what the prompt described */
export function getCursorBlockIndex(editor: Editor, scope?: SelectionScope | null): number {
  if (scope) return Math.min(Math.max(scope.endIndex, 0), editor.state.doc.childCount - 1)
  const { from } = editor.state.selection
  let result = editor.state.doc.childCount - 1
  let index = 0
  editor.state.doc.forEach((node, offset) => {
    if (from >= offset && from <= offset + node.nodeSize) result = index
    index++
  })
  return result
}
