// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Mark } from '@tiptap/pm/model'
import type { ChartDisplay, NewChart, NoteInfo } from '@gladoffice/docx-engine'
import { runSmartArtTool } from './smartart-tool'
import type { AgentToolCall } from '../../shared/ipc'
import { t } from '../../i18n/locale'
import { blockNumber, tornRange } from '../block-numbers'
import { executeOps } from '../ops'
import { validateFontFields } from '../ops/validate'
import type { HfTextStyle } from '../../editor/hf-text'
import { insertBlock } from '../../editor/place'
import { placesLeft } from '../../editor/unsettled-changes'
import { withTrackRecorder } from '../../editor/revisions'
import { hfPictureInput } from '../hf-access'
import { findText } from '../find-tool'
import { rewriteRefusal, selectionRefusal } from '../held-marks'
import { BREAK_KINDS, runBreakCommand, type BreakKind } from '../break-tool'
import { setDesign } from '../design-tool'
import { setTrackChanges } from '../track-mode'
import { clipExcerpt, repliesOf, resolveCommentAnchor } from '../comment-ops'
import {
  SECTION_BREAK_TYPES,
  resolvePageSetup,
  sectionIndexOfBlock,
  pageSetupContextLines,
  sectionLines,
  type AiPageSetupAccess,
  type SectionBreakType,
} from '../page-setup'
import { insertPosition, resolveWatermark, textBoxNode } from '../floating-ops'
import { describeStyles, resolveStyleDefinition } from '../style-ops'
import {
  applyRevisionSelection,
  describePending,
  listRevisionEntries,
  validateSelector,
} from '../revision-ops'
import {
  buildNotesContext,
  editNoteText,
  insertNoteRef,
  noteInsertPos,
  removeNoteRefs,
  type AiNotesAccess,
  type NoteKind,
} from '../note-ops'
import {
  buildCommentsContext,
  buildDocumentContext,
  buildRevisionsContext,
  inheritBlockFormatting,
  insertBlocksAfter,
  isBlankDocument,
  isTrackedDeleted,
  parseHtmlFragment,
  parseInlineFragment,
  replaceBlockRange,
  replaceInlineRange,
  serializeRangeToHtml,
  type AiTrack,
  type NumIds,
  type SelectionScope,
} from '../protocol'
import type {
  AiHeaderFooterAccess,
  AiDocExtras,
  AiCommentsAccess,
  CommentAuthorMeta,
  ToolExecution,
} from '../tools'
import type { KeptInline } from '../protocol/serialize'
import { chartBox, colouredSeries } from './chart-look'
import { editChart } from './edit-chart'
import {
  fail,
  getCursorBlockIndex,
  clipText,
  toolEchoError,
  contextMarkerError,
  selectionRange,
  FRAGMENT_MARK_TYPES,
  REVISION_MARK_TYPES,
  placeSummary,
  rangeError,
  validRange,
} from './tool-helpers'

/**
 * Local agent tools: a document-context reader plus a script-style execution
 * channel. The "execution backend" is the in-process ProseMirror doc, split
 * into three safe primitives plus the deterministic command engine.
 */

const READ_MAX_CHARS = 24_000

/** the width between the margins of the section that holds the block */
function contentWidthPx(pageSetup: AiPageSetupAccess, blockIndex: number): number | null {
  const sections = pageSetup.list()
  const s = sections[sectionIndexOfBlock(sections, blockIndex)]
  return s ? (s.width - s.margins.left - s.margins.right - s.margins.gutter) / 15 : null
}

export function executeSyncTool(
  editor: Editor,
  call: AgentToolCall,
  numIds: NumIds,
  track?: AiTrack,
  scope?: SelectionScope | null,
  comments?: AiCommentsAccess,
  hf?: AiHeaderFooterAccess,
  pageSetup?: AiPageSetupAccess,
  extras?: AiDocExtras,
  notes?: AiNotesAccess,
): ToolExecution {
  switch (call.name) {
    case 'get_document_context':
      return {
        // the still-valid frozen scope keeps the reported selection consistent
        // with what scope:'selection' and cursor-relative inserts will act on
        output: [
          buildDocumentContext(editor, scope ?? undefined, hf?.read()),
          ...(pageSetup ? pageSetupContextLines(pageSetup.list(), editor.state.doc) : []),
        ].join('\n'),
        mutated: false,
        summary: t('aiSumReadDocContext'),
      }

    case 'read_blocks': {
      const range = validRange(editor, call.input.startBlockIndex, call.input.endBlockIndex)
      if (!range) return fail(t('aiSumReadBlocks'), rangeError(editor))
      const html = serializeRangeToHtml(editor, range.start, range.end)
      const offset = Math.max(0, Math.trunc(Number(call.input.offset)) || 0)
      if (offset > 0 && offset >= html.length) {
        return fail(
          t('aiSumReadBlocks'),
          `offset ${offset} is beyond the content (${html.length} characters in total)`,
        )
      }
      const slice = html.slice(offset, offset + READ_MAX_CHARS)
      const end = offset + slice.length
      const note =
        end < html.length
          ? `\n…(truncated: ${html.length} characters in total, call read_blocks again with offset=${end} to continue)`
          : offset > 0
            ? `\n(end of range: ${html.length} characters in total)`
            : ''
      let empty = '(range is empty)'
      if (!slice) {
        let deletedBlocks = 0
        for (let i = range.start; i <= range.end; i++) {
          if (isTrackedDeleted(editor.state.doc.child(i))) deletedBlocks++
        }
        if (deletedBlocks > 0) {
          empty = `(the ${deletedBlocks} block(s) in this range are pending tracked deletions — that text is already deleted and hidden from reads; do not delete or rewrite it again)`
        }
      }
      return {
        output: slice ? slice + note : empty,
        mutated: false,
        summary: placeSummary(
          editor,
          range.start,
          range.end - range.start + 1,
          'aiSumReadParagraphs',
        ),
      }
    }

    case 'find_text': {
      const found = findText(editor.state.doc, call.input, READ_MAX_CHARS)
      if ('error' in found) return fail(t('aiSumFindText'), found.error)
      return { output: found.output, mutated: false, summary: t('aiSumFindText') }
    }

    case 'insert_content': {
      const html = call.input.html
      if (typeof html !== 'string')
        return fail(t('aiSumInsertContent'), 'html did not parse into any content blocks')
      const echo = toolEchoError(html) ?? contextMarkerError(html)
      if (echo) return fail(t('aiSumInsertContent'), echo)
      let nodes: ReturnType<typeof parseHtmlFragment>
      try {
        nodes = parseHtmlFragment(html, numIds)
      } catch (e) {
        return fail(t('aiSumInsertContent'), e instanceof Error ? e.message : String(e))
      }
      if (nodes.length === 0)
        return fail(t('aiSumInsertContent'), 'html did not parse into any content blocks')
      const index = call.input.afterBlockIndex
      if (index !== undefined && typeof index !== 'number')
        return fail(t('aiSumInsertContent'), 'invalid afterBlockIndex')
      const at = insertPosition(editor, index ?? getCursorBlockIndex(editor, scope))
      if ('error' in at) return fail(t('aiSumInsertContent'), at.error)
      const { after } = at
      const count = editor.state.doc.childCount
      if (isBlankDocument(editor)) {
        // the blank template's single empty paragraph gets replaced
        replaceBlockRange(editor, 0, count - 1, nodes, track)
        return {
          output: `Inserted ${nodes.length} block(s) (the document was empty).`,
          mutated: true,
          summary: t('aiSumInsertedParagraphs', { count: nodes.length }),
        }
      }
      insertBlocksAfter(editor, after, nodes, track)
      return {
        output: `Inserted ${nodes.length} block(s) after block ${blockNumber(editor.state.doc, after)}.`,
        mutated: true,
        summary: placeSummary(editor, Math.max(after, 0), nodes.length, 'aiSumInsertedParagraphs'),
      }
    }

    case 'replace_blocks': {
      const range = validRange(editor, call.input.startBlockIndex, call.input.endBlockIndex)
      if (!range) return fail(t('aiSumReplaceContent'), rangeError(editor))
      if (tornRange(editor.state.doc, range.start, range.end))
        return fail(t('aiSumReplaceContent'), 'These blocks no longer stand side by side.')
      const html = call.input.html
      if (typeof html !== 'string')
        return fail(t('aiSumReplaceContent'), 'html did not parse into any content blocks')
      const echo = toolEchoError(html) ?? contextMarkerError(html)
      if (echo) return fail(t('aiSumReplaceContent'), echo)
      let nodes: ReturnType<typeof parseHtmlFragment>
      const originals: KeptInline = new Map()
      serializeRangeToHtml(editor, range.start, range.end, null, originals)
      try {
        nodes = parseHtmlFragment(html, numIds, undefined, originals)
      } catch (e) {
        return fail(t('aiSumReplaceContent'), e instanceof Error ? e.message : String(e))
      }
      if (nodes.length === 0)
        return fail(t('aiSumReplaceContent'), 'html did not parse into any content blocks')
      // a tracked rewrite keeps the old blocks, struck through, with all they hold
      const next = inheritBlockFormatting(editor, range.start, range.end, nodes, true)
      const refusal = track ? null : rewriteRefusal(editor, range.start, range.end, next)
      if (refusal) return fail(t('aiSumReplaceContent'), refusal)
      // named before the edit: the heading the replaced range starts with, or sits under
      const summary = placeSummary(
        editor,
        range.start,
        range.end - range.start + 1,
        'aiSumReplacedParagraphs',
      )
      const replaced = [range.start, range.end].map((i) => blockNumber(editor.state.doc, i))
      replaceBlockRange(editor, range.start, range.end, nodes, track)
      const omitted = new Map<string, number>()
      for (const { type } of [...originals.values()].flat()) {
        const name =
          type === 'docInlineImage'
            ? 'picture'
            : type === 'docNoteRef'
              ? 'note mark'
              : 'inline object'
        omitted.set(name, (omitted.get(name) ?? 0) + 1)
      }
      const warning = Array.from(
        omitted,
        ([name, n]) => ` ${n} ${name}${n === 1 ? ' was' : 's were'} left out.`,
      ).join('')
      return {
        output: `Replaced blocks ${replaced.join('-')} with ${nodes.length} block(s); the new blocks kept the replaced blocks' formatting.${warning}`,
        mutated: true,
        summary,
      }
    }

    case 'replace_selection': {
      const html = call.input.html
      if (typeof html !== 'string')
        return fail(t('aiSumReplaceSelection'), 'html did not parse into any text')
      const echo = toolEchoError(html) ?? contextMarkerError(html)
      if (echo) return fail(t('aiSumReplaceSelection'), echo)
      const range = selectionRange(editor, scope)
      if (!range) {
        return fail(
          t('aiSumReplaceSelection'),
          'nothing is selected: replace_selection needs a range selection (the <sel>…</sel> span in the context); to rewrite whole blocks use replace_blocks',
        )
      }
      const doc = editor.state.doc
      const $from = doc.resolve(range.from)
      const $to = doc.resolve(range.to)
      if ($from.depth !== 1 || !$from.sameParent($to) || !$from.parent.isTextblock) {
        return fail(
          t('aiSumReplaceSelection'),
          'the selection spans several blocks or sits in protected content (table, image, field); replace_selection only edits text inside one paragraph/heading/list item — use replace_blocks for that range',
        )
      }
      let inline: ReturnType<typeof parseInlineFragment>
      try {
        inline = parseInlineFragment(html)
      } catch (e) {
        return fail(t('aiSumReplaceSelection'), e instanceof Error ? e.message : String(e))
      }
      if (inline.length === 0) {
        return fail(t('aiSumReplaceSelection'), 'html did not parse into any text')
      }
      const schema = editor.schema
      const fragmentStyled = inline.some((n) => (n.marks ?? []).length > 0)
      const anchor = $from.parent.childAfter($from.parentOffset).node
      const inherited = (anchor?.marks ?? []).filter(
        (m) =>
          !REVISION_MARK_TYPES.has(m.type.name) &&
          !(fragmentStyled && FRAGMENT_MARK_TYPES.has(m.type.name)),
      )
      // sup and sub say only where a character stands; its font and size are those of the place
      const style = inherited.find((m) => m.type.name === 'docTextStyle')?.attrs
      const raises = inline.some((n) => n.marks?.some((m) => m.type === 'docTextStyle'))
      const nodes = inline.map((n) => {
        if (n.type !== 'text') return schema.nodeFromJSON(n)
        let marks: readonly Mark[] = inherited
        if (raises)
          marks = schema.mark('docTextStyle', { ...style, vertAlign: null }).addToSet(marks)
        for (const m of n.marks ?? [])
          marks = schema
            .markFromJSON(m.type === 'docTextStyle' ? { ...m, attrs: { ...style, ...m.attrs } } : m)
            .addToSet(marks)
        return schema.text(n.text ?? '', marks)
      })
      const refusal = track ? null : selectionRefusal(doc, range.from, range.to, nodes)
      if (refusal) return fail(t('aiSumReplaceSelection'), refusal)
      const blockIndex = blockNumber(doc, $from.index(0))
      const oldText = doc.textBetween(range.from, range.to, ' ', ' ')
      replaceInlineRange(editor, range.from, range.to, nodes, track)
      const newText = nodes.map((n) => n.textContent).join('')
      return {
        output: `Replaced the selected text in block ${blockIndex}: "${clipText(oldText, 200)}" → "${clipText(newText, 200)}". The rest of the block is unchanged; the new text is now selected.`,
        mutated: true,
        summary: t('aiSumReplaceSelection'),
      }
    }

    case 'insert_chart': {
      const kind = String(call.input.kind ?? '') as NewChart['kind']
      if (!['bar', 'line', 'pie'].includes(kind))
        return fail(t('aiSumInsertChart'), 'kind must be one of bar/line/pie')
      const categories = Array.isArray(call.input.categories)
        ? (call.input.categories as unknown[]).map((c) => String(c ?? ''))
        : []
      const seriesIn = Array.isArray(call.input.series)
        ? (call.input.series as ReadonlyArray<{ name?: unknown; values?: unknown } | null>)
        : []
      if (!categories.length || !seriesIn.length)
        return fail(t('aiSumInsertChart'), 'categories and series must not be empty')
      const plain = seriesIn.map((s, i) => {
        const values: unknown[] = Array.isArray(s?.values) ? s.values : []
        return {
          name: String(s?.name ?? `Series ${i + 1}`),
          values: categories.map((_, j) => {
            const v = values[j] ?? null
            const n = Number(v)
            return v != null && Number.isFinite(n) ? n : null
          }),
        }
      })
      const series = colouredSeries(kind, plain, categories.length, call.input.colors)
      if ('error' in series) return fail(t('aiSumInsertChart'), series.error)
      const box = chartBox(call.input)
      if ('error' in box) return fail(t('aiSumInsertChart'), box.error)
      const title = String(call.input.title ?? '').trim() || 'Chart title'
      const spec: NewChart = { kind, title, categories, series }
      const display: ChartDisplay = { partPath: '', kind, title, categories, series, ...box }
      const index = call.input.afterBlockIndex
      if (index !== undefined && typeof index !== 'number')
        return fail(t('aiSumInsertChart'), 'invalid afterBlockIndex')
      const at = insertPosition(editor, index ?? getCursorBlockIndex(editor, scope))
      if ('error' in at) return fail(t('aiSumInsertChart'), at.error)
      const chart = {
        type: 'docProtected',
        attrs: {
          docxIndex: null,
          blockType: 'chart',
          label: 'Chart',
          genChart: spec,
          chartDisplay: display,
        },
      }
      // one inserted at the caret takes it along, so that the next goes after it
      if (index === undefined) insertBlock(editor, chart, at.pos, editor.chain())
      else editor.commands.insertContentAt(at.pos, chart, { updateSelection: false })
      return {
        output: `Inserted a ${kind} chart "${title}" (${categories.length} categories × ${series.length} series).`,
        mutated: true,
        summary: t('aiSumInsertedChart', { title }),
      }
    }

    case 'edit_chart':
      return editChart(editor, call.input)

    case 'insert_smart_art':
    case 'edit_smart_art':
      return runSmartArtTool(editor, call, getCursorBlockIndex(editor, scope), (blockIndex) =>
        pageSetup ? (contentWidthPx(pageSetup, blockIndex) ?? undefined) : undefined,
      )

    case 'read_revisions':
      return {
        output: buildRevisionsContext(editor) + leftNote(editor, extras),
        mutated: false,
        summary: t('aiSumReadRevisions'),
      }

    case 'accept_changes':
    case 'reject_changes': {
      const mode = call.name === 'accept_changes' ? 'accept' : 'reject'
      const summary = t(mode === 'accept' ? 'aiSumAcceptChanges' : 'aiSumRejectChanges')
      const sel = validateSelector(call.input)
      if ('error' in sel) return fail(summary, sel.error)
      const r = applyRevisionSelection(editor, sel, mode)
      if ('error' in r) return fail(summary, `${r.error}.${leftNote(editor, extras, sel.all)}`)
      const left = listRevisionEntries(editor.state.doc)
      const note = leftNote(editor, extras, sel.all)
      const verb = mode === 'accept' ? 'Accepted' : 'Rejected'
      return {
        output: `${verb} ${r.entries.length} tracked change(s) (${r.entries.map((e) => e.id).join(', ')}). ${left.length ? `Still ${describePending(left)}.` : note ? 'No listed change remains.' : 'No tracked changes remain.'}${note}`,
        mutated: true,
        summary,
      }
    }

    case 'set_track_changes': {
      const summary = t(call.input.on === false ? 'aiSumTrackChangesOff' : 'aiSumTrackChangesOn')
      if (!extras?.trackChanges) return fail(summary, 'Track Changes is not available here')
      const done = setTrackChanges(call.input, extras.trackChanges)
      if ('error' in done) return fail(summary, done.error)
      // a mode of the editor, not document content: nothing to undo
      return { output: done.output, mutated: false, summary }
    }

    case 'read_comments': {
      if (!comments) return fail(t('aiSumReadComments'), 'comments are not available here')
      return {
        output: buildCommentsContext(editor, comments.list(), true),
        mutated: false,
        summary: t('aiSumReadComments'),
      }
    }

    case 'reply_comment': {
      if (!comments) return fail(t('aiSumReplyComment'), 'comments are not available here')
      const parentId = String(call.input.parentId ?? '').trim()
      const text = String(call.input.text ?? '').trim()
      if (!parentId || !text) {
        return fail(t('aiSumReplyComment'), 'parentId and text must not be empty')
      }
      const target = comments.list().find((c) => c.id === parentId)
      if (!target) {
        return fail(
          t('aiSumReplyComment'),
          `no comment with id ${parentId}; call read_comments for the current ids`,
        )
      }
      const rootId = target.parentId ?? target.id // replies always attach to the thread root
      if (!comments.reply(rootId, text)) {
        return fail(
          t('aiSumReplyComment'),
          'the comment anchor no longer exists in the document (an edit rewrote the anchored text); the reply was not added. resolve_comment still works; for the next comments reply before editing',
        )
      }
      return {
        output: `Replied to comment ${rootId}.`,
        mutated: true, // the reply id joins the anchor marks, so the doc changed
        summary: t('aiSumReplyComment'),
      }
    }

    case 'resolve_comment':
    case 'edit_comment': {
      const edit = call.name === 'edit_comment'
      const reopen = call.input.reopen === true
      const summary = t(
        edit ? 'appCommentEdited' : reopen ? 'appCommentReopenedMsg' : 'aiSumResolveComment',
      )
      if (!comments || (edit && !comments.edit))
        return fail(summary, 'comments are not available here')
      const id = String(call.input.id ?? '').trim()
      const target = comments.list().find((c) => c.id === id)
      if (!target)
        return fail(summary, `no comment with id ${id}; call read_comments for the current ids`)
      if (edit) {
        const text = String(call.input.text ?? '').trim()
        if (!text) return fail(summary, 'text must not be empty')
        if (!comments.edit!(id, text)) return fail(summary, `comment ${id} could not be edited`)
        return { output: `Comment ${id} edited.`, mutated: false, summary }
      }
      if (call.input.reopen !== undefined && typeof call.input.reopen !== 'boolean')
        return fail(summary, 'reopen must be a boolean')
      const rootId = target.parentId ?? target.id
      if (!comments.resolve(rootId, !reopen))
        return fail(summary, `comment ${rootId} could not be ${reopen ? 'reopened' : 'resolved'}`)
      return {
        output: `Comment ${rootId} ${reopen ? 'reopened' : 'marked as resolved'}.`,
        mutated: false, // app state only; the document content is untouched
        summary,
      }
    }

    case 'insert_footnote':
    case 'insert_endnote': {
      const kind: NoteKind = call.name === 'insert_footnote' ? 'footnote' : 'endnote'
      const summary = t(kind === 'footnote' ? 'aiSumInsertFootnote' : 'aiSumInsertEndnote')
      if (!notes) return fail(summary, 'footnotes and endnotes are not available here')
      const text = String(call.input.text ?? '').trim()
      if (!text) return fail(summary, 'text must not be empty')
      const afterText =
        call.input.afterText === undefined || call.input.afterText === null
          ? undefined
          : String(call.input.afterText)
      if (afterText === '') return fail(summary, 'afterText must not be empty when given')
      const where = noteInsertPos(editor.state.doc, Number(call.input.blockIndex), afterText)
      if ('error' in where) return fail(summary, where.error)
      const id = notes.add(kind, text)
      insertNoteRef(editor, kind, id, where.pos)
      return {
        output: `Inserted ${kind} ${id} in block ${blockNumber(editor.state.doc, Number(call.input.blockIndex))}.`,
        mutated: true,
        summary,
      }
    }

    case 'delete_note': {
      const summary = t('aiSumDeleteNote')
      if (!notes) return fail(summary, 'footnotes and endnotes are not available here')
      const kind = call.input.kind
      if (kind !== 'footnote' && kind !== 'endnote')
        return fail(summary, 'kind must be "footnote" or "endnote"')
      const id = String(call.input.id ?? '').trim()
      if (!notes.list(kind).some((n) => n.id === id))
        return fail(summary, `no ${kind} with id ${id}; call read_notes for the current ids`)
      const locked = notes.protectedMarkBlock?.(kind, id)
      if (locked !== null && locked !== undefined) {
        return fail(
          summary,
          `the reference mark of ${kind} ${id} sits in protected block ${blockNumber(editor.state.doc, locked)} (a paragraph the editor cannot rewrite); the note was left in place`,
        )
      }
      const removed = removeNoteRefs(editor, kind, id)
      notes.remove(kind, id)
      return {
        output: `Deleted ${kind} ${id}${removed ? ' and its reference mark' : ' (it had no reference mark in the text)'}.`,
        mutated: true,
        summary,
      }
    }

    case 'edit_note': {
      const summary = t('aiSumEditNote')
      if (!notes) return fail(summary, 'footnotes and endnotes are not available here')
      const id = String(call.input.id ?? '').trim()
      if (!id) return fail(summary, 'id must not be empty')
      const kinds: NoteKind[] =
        call.input.kind === undefined || call.input.kind === null
          ? ['footnote', 'endnote']
          : call.input.kind === 'footnote' || call.input.kind === 'endnote'
            ? [call.input.kind]
            : []
      if (kinds.length === 0) return fail(summary, 'kind must be "footnote" or "endnote"')
      const found = kinds
        .map((kind) => ({ kind, note: notes.list(kind).find((n) => n.id === id) }))
        .filter((hit): hit is { kind: NoteKind; note: NoteInfo } => hit.note !== undefined)
      if (found.length === 0)
        return fail(summary, `no note with id ${id}; call read_notes for the current ids`)
      if (found.length > 1)
        return fail(summary, `both a footnote and an endnote have id ${id}; pass kind`)
      const { kind, note } = found[0]!
      const find = typeof call.input.find === 'string' ? call.input.find : ''
      if (!find) return fail(summary, 'find must not be empty')
      const replace = call.input.replace == null ? '' : String(call.input.replace)
      const edited = editNoteText(note, find, replace, call.input.matchCase !== false)
      if (edited.count === 0)
        return fail(
          summary,
          `${kind} ${id} does not contain "${clipExcerpt(find)}"; the note was left as is`,
        )
      notes.replace(kind, id, edited.note)
      return {
        output: `Edited ${kind} ${id}: ${edited.count} occurrence${edited.count === 1 ? '' : 's'} of "${clipExcerpt(find)}" replaced.`,
        mutated: true,
        summary,
      }
    }

    case 'read_notes': {
      const summary = t('aiSumReadNotes')
      if (!notes) return fail(summary, 'footnotes and endnotes are not available here')
      return {
        output: buildNotesContext(
          editor.state.doc,
          notes.list('footnote'),
          notes.list('endnote'),
          (kind, id) => notes.protectedMarkBlock?.(kind, id) ?? null,
        ),
        mutated: false,
        summary,
      }
    }

    case 'add_comment': {
      if (!comments?.add) return fail(t('aiSumAddComment'), 'comments are not available here')
      const body = typeof call.input.comment === 'string' ? call.input.comment.trim() : ''
      if (!body) return fail(t('aiSumAddComment'), 'comment must not be empty')
      const anchor = resolveCommentAnchor(editor, {
        blockIndex: call.input.blockIndex,
        text: call.input.text,
        occurrence: call.input.occurrence,
      })
      if ('error' in anchor) return fail(t('aiSumAddComment'), anchor.error)
      const meta: CommentAuthorMeta = {}
      if (typeof call.input.author === 'string' && call.input.author.trim()) {
        meta.author = call.input.author.trim()
      }
      if (typeof call.input.initials === 'string' && call.input.initials.trim()) {
        meta.initials = call.input.initials.trim()
      }
      const id = comments.add({ from: anchor.from, to: anchor.to }, body, meta)
      if (!id) return fail(t('aiSumAddComment'), 'the range holds no text to anchor a comment to')
      return {
        output: `Added comment ${id} on block ${blockNumber(editor.state.doc, Number(call.input.blockIndex))}, anchored to "${clipExcerpt(anchor.excerpt)}".`,
        mutated: true,
        summary: t('aiSumAddComment'),
      }
    }

    case 'delete_comment': {
      if (!comments?.remove) return fail(t('aiSumDeleteComment'), 'comments are not available here')
      const id = String(call.input.id ?? '').trim()
      const list = comments.list()
      const target = list.find((c) => c.id === id)
      if (!target) {
        return fail(
          t('aiSumDeleteComment'),
          `no comment with id ${id}; call read_comments for the current ids`,
        )
      }
      const replies = repliesOf(list, id)
      if (replies.length > 0 && call.input.withReplies !== true) {
        return fail(
          t('aiSumDeleteComment'),
          `comment ${id} has ${replies.length} repl${replies.length === 1 ? 'y' : 'ies'} (${replies.map((r) => r.id).join(', ')}); set withReplies: true to delete the whole thread`,
        )
      }
      if (!comments.remove(id))
        return fail(t('aiSumDeleteComment'), `comment ${id} could not be deleted`)
      const gone = [id, ...replies.map((r) => r.id)]
      return {
        output: `Deleted comment${gone.length > 1 ? 's' : ''} ${gone.join(', ')}.`,
        mutated: true,
        summary: t('aiSumDeleteComment'),
      }
    }

    case 'set_header_footer': {
      const kind = String(call.input.kind ?? '')
      const summaryOf = () => t(kind === 'footer' ? 'aiSumSetFooter' : 'aiSumSetHeader')
      if (!hf) return fail(summaryOf(), 'header/footer editing is not available here')
      if (kind !== 'header' && kind !== 'footer') {
        return fail(summaryOf(), 'kind must be "header" or "footer"')
      }
      const view = call.input.view === undefined ? 'default' : String(call.input.view)
      if (view !== 'default' && view !== 'first' && view !== 'even') {
        return fail(summaryOf(), 'view must be "default", "first" or "even"')
      }
      const { text, section, linkToPrevious, off, align, font, picture } = call.input as {
        text?: unknown
        section?: unknown
        linkToPrevious?: unknown
        off?: unknown
        align?: unknown
        font?: Record<string, unknown>
        picture?: unknown
      }
      // `picture` is what the host read from `image` (tools.ts, docs apply)
      const hfPicture = hfPictureInput(picture)
      if (hfPicture === null) return fail(summaryOf(), 'image must be a png, jpg or gif picture')
      const textOptional = linkToPrevious !== undefined || off === true || hfPicture !== undefined
      if (typeof text !== 'string' && !(text === undefined && textOptional))
        return fail(summaryOf(), 'text must be a string')
      if (typeof text === 'string' && text.length > 2000) {
        return fail(summaryOf(), 'text is too long for a header/footer (2000 characters max)')
      }
      if (section !== undefined && !(Number.isInteger(section) && Number(section) >= 0))
        return fail(summaryOf(), 'section must be a section index (0-based)')
      if (linkToPrevious !== undefined && typeof linkToPrevious !== 'boolean')
        return fail(summaryOf(), 'linkToPrevious must be true or false')
      if (off !== undefined && typeof off !== 'boolean')
        return fail(summaryOf(), 'off must be true or false')
      if (align !== undefined && !['left', 'center', 'right'].includes(String(align)))
        return fail(summaryOf(), 'align must be "left", "center" or "right"')
      if (font !== undefined) {
        const bad = validateFontFields({ op: 'set_header_footer', ...font }, 'font')
        const known = ['bold', 'italic', 'underline', 'fontSize', 'fontFamily', 'color']
        const extra = Object.keys(font ?? {}).find((k) => !known.includes(k))
        if (!font || typeof font !== 'object' || bad || extra)
          return fail(summaryOf(), bad ?? `font takes ${known.join(', ')}`)
      }
      const error = hf.set({
        kind,
        view,
        text: text as string | undefined,
        format: { align, font } as HfTextStyle,
        section: section as number | undefined,
        linkToPrevious,
        off,
        picture: hfPicture,
      })
      if (error) return fail(summaryOf(), error)
      const where = section === undefined ? '' : ' of that section'
      return {
        output: `Updated the ${kind}${view !== 'default' ? ` (${view}-page variant)` : ''}${where}.`,
        mutated: false, // app state only, saved with the document; not part of the PM doc
        summary: summaryOf(),
      }
    }

    case 'set_page_setup': {
      const summary = t('aiSumSetPageSetup')
      if (!pageSetup) return fail(summary, 'page setup is not available here')
      const sections = pageSetup.list()
      if (sections.length === 0) return fail(summary, 'the document has no sections yet')
      const { section, blockIndex, ...fields } = call.input
      let targets: number[]
      if (section !== undefined && section !== null) {
        if (!Number.isInteger(section) || Number(section) < 0 || Number(section) >= sections.length)
          return fail(summary, `section must be 0-${sections.length - 1}`)
        targets = [Number(section)]
      } else if (blockIndex !== undefined && blockIndex !== null) {
        if (
          !Number.isInteger(blockIndex) ||
          Number(blockIndex) < 0 ||
          Number(blockIndex) >= editor.state.doc.childCount
        )
          return fail(summary, rangeError(editor))
        targets = [sectionIndexOfBlock(sections, Number(blockIndex))]
      } else {
        targets = sections.map((s) => s.index)
      }
      for (const index of targets) {
        const current = pageSetup.current(index)
        if (!current) return fail(summary, `section ${index} is not available`)
        const resolved = resolvePageSetup(fields, current)
        if ('error' in resolved) return fail(summary, resolved.error)
        const error = pageSetup.set(index, resolved)
        if (error) return fail(summary, error)
      }
      const lines = sectionLines(pageSetup.list(), editor.state.doc)
      return {
        output: `Page setup updated.\n${targets.map((index) => lines[index]).join('\n')}`,
        mutated: false, // section settings live beside the document and are written on save
        summary,
      }
    }

    case 'insert_section_break': {
      const summary = t('aiSumInsertSectionBreak')
      if (!pageSetup) return fail(summary, 'section breaks are not available here')
      const after = call.input.afterBlockIndex
      const count = editor.state.doc.childCount
      if (!Number.isInteger(after) || Number(after) < -1 || Number(after) >= count)
        return fail(summary, rangeError(editor))
      const type = call.input.type === undefined ? 'nextPage' : call.input.type
      if (!SECTION_BREAK_TYPES.includes(type as SectionBreakType))
        return fail(summary, `type must be one of ${SECTION_BREAK_TYPES.join(', ')}`)
      const error = pageSetup.insertBreak(type as SectionBreakType, Number(after))
      if (error) return fail(summary, error)
      const { doc } = editor.state
      const lines = sectionLines(pageSetup.list(), doc).map((line) => `- ${line}`)
      return {
        output: `Inserted a ${type} section break after block ${blockNumber(doc, Number(after))}; the break is block ${blockNumber(doc, Number(after) + 1)}. Sections now:\n${lines.join('\n')}`,
        mutated: true,
        summary,
      }
    }

    case 'insert_break': {
      const summary = t('aiSumInsertBreak')
      const kind = call.input.kind as BreakKind
      if (!BREAK_KINDS.includes(kind))
        return fail(summary, `kind must be one of ${BREAK_KINDS.join(', ')}`)
      const index = Number(call.input.blockIndex)
      const block = Number.isInteger(index) ? editor.state.doc.maybeChild(index) : null
      if (block?.type.name === 'docProtected')
        return fail(
          summary,
          `block ${blockNumber(editor.state.doc, index)} is protected content (a picture, field or chart); a break cannot go inside it`,
        )
      const afterText =
        call.input.afterText === undefined || call.input.afterText === null
          ? undefined
          : String(call.input.afterText)
      if (afterText === '') return fail(summary, 'afterText must not be empty when given')
      const where = noteInsertPos(editor.state.doc, index, afterText)
      if ('error' in where) return fail(summary, where.error)
      editor.commands.setTextSelection(where.pos)
      const done = withTrackRecorder(editor, track, () => runBreakCommand(editor, kind))
      if (!done) return fail(summary, `a ${kind} break cannot be placed there`)
      return {
        output: `Inserted a ${kind} break in block ${blockNumber(editor.state.doc, index)}${afterText === undefined ? ' at its end' : ` after "${clipExcerpt(afterText)}"`}.${kind === 'page' ? ' A page break splits the paragraph.' : ''}`,
        mutated: true,
        summary,
      }
    }

    case 'list_styles': {
      const summary = t('aiSumListStyles')
      if (!extras?.styles) return fail(summary, 'the style catalog is not available here')
      return { output: describeStyles(extras.styles.list()), mutated: false, summary }
    }

    case 'define_style': {
      const summary = t('aiSumDefineStyle')
      if (!extras?.styles) return fail(summary, 'style definitions are not available here')
      const resolved = resolveStyleDefinition(call.input, extras.styles.list())
      if ('error' in resolved) return fail(summary, resolved.error)
      const error = extras.styles.upsert(resolved.value.upsert)
      if (error) return fail(summary, error)
      const { styleId } = resolved.value.upsert
      return {
        output: `${resolved.value.existing ? 'Updated' : 'Created'} style ${styleId}; apply it with the applyStyle op { op: "applyStyle", target, styleId: "${styleId}" }.`,
        mutated: false, // styles.xml is written on save; the PM doc is untouched
        summary,
      }
    }

    case 'set_watermark': {
      const summary = t('aiSumSetWatermark')
      if (!extras?.watermark) return fail(summary, 'the watermark is not available here')
      const resolved = resolveWatermark(call.input)
      if ('error' in resolved) return fail(summary, resolved.error)
      const error = extras.watermark.set(resolved.spec)
      if (error) return fail(summary, error)
      return {
        output: resolved.spec ? `Watermark set to "${resolved.spec.text}".` : 'Watermark removed.',
        mutated: false, // header part state, written on save
        summary,
      }
    }

    case 'set_design': {
      const summary = t('aiSumSetDesign')
      if (!extras?.design) return fail(summary, 'Design settings are not available here')
      const done = setDesign(call.input, extras.design)
      if ('error' in done) return fail(summary, done.error)
      return { output: done.output, mutated: false, summary } // document stores, written on save
    }

    case 'insert_text_box': {
      const summary = t('aiSumInsertTextBox')
      const at = insertPosition(editor, call.input.afterBlockIndex)
      if ('error' in at) return fail(summary, at.error)
      const built = textBoxNode(call.input)
      if ('error' in built) return fail(summary, built.error)
      // at the place asked for, the person's caret staying theirs (docs-insert-ui.md, Place)
      editor.commands.insertContentAt(at.pos, built.node, { updateSelection: false })
      return {
        output: `Inserted a ${built.widthPx}x${built.heightPx}px text box after block ${blockNumber(editor.state.doc, at.after)} (it is block ${blockNumber(editor.state.doc, at.after + 1)}).`,
        mutated: true,
        summary,
      }
    }

    case 'apply_ops': {
      const dryRun = call.input.dryRun === true
      const outcome = executeOps(editor, call.input.ops, {
        numIds,
        track,
        selection: scope,
        dryRun,
        styles: extras?.styles,
        lists: extras?.lists,
        paraIdOf: extras?.paraIdOf,
        ...(pageSetup
          ? {
              contentWidthPx: (blockIndex: number) => contentWidthPx(pageSetup, blockIndex),
              lineUnitTwips: (blockIndex: number) => {
                const sections = pageSetup.list()
                return sections[sectionIndexOfBlock(sections, blockIndex)]?.lineUnit ?? null
              },
            }
          : {}),
        ...(extras?.normalSizeHalfPoints
          ? { normalSizeHalfPoints: extras.normalSizeHalfPoints }
          : {}),
      })
      if (!outcome.ok) return fail(t('aiSumApplyCommands'), outcome.error ?? 'op execution failed')
      if (dryRun) {
        return {
          output: `Dry run: ${outcome.plan?.length ?? 0} op(s) valid, nothing applied.\n${(outcome.plan ?? []).join('\n')}`,
          mutated: false,
          summary: t('aiSumApplyCommands'),
        }
      }
      const changed = outcome.results.reduce((sum, r) => sum + r.changed, 0)
      const skippedDeleted = outcome.results.reduce((sum, r) => sum + (r.skippedDeleted ?? 0), 0)
      // explicit model-facing note so it stops retrying deletions of already-deleted text
      const deletedNote =
        skippedDeleted > 0
          ? `\nNote: ${skippedDeleted} matched target(s) were skipped because that text is a pending tracked deletion (already struck through). It is not current content — do not try to delete or replace it again; the user accepts/rejects revisions in the Review tab.`
          : ''
      return {
        output:
          outcome.summary + (outcome.blockReport ? `\n${outcome.blockReport}` : '') + deletedNote,
        mutated: changed > 0,
        summary: outcome.receipt ?? outcome.summary,
      }
    }

    default:
      return fail(call.name, `unknown tool: ${call.name}`)
  }
}

function leftNote(editor: Editor, extras: AiDocExtras | undefined, all = false): string {
  const source = extras?.revisionSource?.()
  const places = source ? placesLeft(editor.state.doc, source) : []
  return places.length
    ? ` Tracked changes also stay in: ${places.join(', ')}. ${all ? 'These tools cannot settle them; Word can.' : 'accept_changes or reject_changes with all: true settles them.'}`
    : ''
}
