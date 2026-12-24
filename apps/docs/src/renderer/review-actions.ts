// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Review-tab actions: footnotes/endnotes, comments, revisions, ink
 * annotations and compare (document protection lives in ProtectDialog +
 * App.applyProtectDialog). Extracted from App.tsx; the App component passes a
 * ReviewContext built fresh per call so state never goes stale.
 */
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { nextNoteId, type CommentInfo, type NoteInfo } from '@gladoffice/docx-engine'
import { currentDocGeneration } from './file-actions'
import { showToast } from '@gladoffice/ui/toast-bus'
import { parseDocxOffThread } from './parse-off-thread'
import type { ComparisonFile } from '../web/host'
import type { DocState } from './doc-state'
import {
  addCommentToRange,
  addCommentToSelection,
  addReplyToCommentRange,
  anchoredBodies,
  commentAnchors,
  commentIdsAt,
  nextCommentId,
  removeCommentsFromDoc,
  wordRangeAtCaret,
} from '@gladoffice/docs-core/editor/comments'
import {
  blockTexts,
  compareParagraphs,
  editorBlockTexts,
  type CompareEntry,
} from '@gladoffice/docs-core/editor/compare'
import { pendingCommentPluginKey } from '@gladoffice/docs-core/editor/extensions'
import type { InkAnnotation } from '@gladoffice/docs-core/editor/ink'
import { removeNoteRefs, renumber } from '@gladoffice/docs-core/ai/note-ops'
import {
  TRACK_IGNORE,
  acceptAllRevisions,
  acceptCurrentRevision,
  rejectAllRevisions,
  rejectCurrentRevision,
} from '@gladoffice/docs-core/editor/revisions'
import { keepsChanges } from '@gladoffice/docs-core/editor/unsettled-changes'
import { t } from '@gladoffice/docs-core/i18n/locale'

type StateSetter<T> = (value: T | ((previous: T) => T)) => void

/** open the note text dialog; id set = editing an existing note */
export interface NotePrompt {
  kind: 'footnote' | 'endnote'
  id?: string
}

export type BodyKind = NotePrompt['kind'] | 'comment'
/** Bodies whose anchor the document does not hold now, by id, with their place in the list. */
export type AwayBodies = Record<
  BodyKind,
  Map<string, { info: CommentInfo | NoteInfo; index: number }>
>

type BodiesContext = Pick<
  ReviewContext,
  | 'comments'
  | 'footnotes'
  | 'endnotes'
  | 'setComments'
  | 'setFootnotes'
  | 'setEndnotes'
  | 'setCommentsDirty'
  | 'setNotesDirty'
> & { awayBodies: AwayBodies }

/** the bodies of a kind that Undo, Redo or a paste can bring back: their ids stay taken */
const awayOf = (ctx: Pick<ReviewContext, 'awayBodies'>, kind: BodyKind) =>
  [...(ctx.awayBodies?.[kind].values() ?? [])].map(({ info }) => info as CommentInfo)

/**
 * The lists of comments and notes follow the document: a body whose anchor went, by Undo, Redo
 * or a deletion, leaves its list as it is then, and is back at its place when the anchor is.
 * A body that had no anchor before the change stays (a file can hold such ones).
 */
export function followAnchors(ctx: BodiesContext, before: PmNode, after: PmNode): void {
  const { comments, footnotes, endnotes, awayBodies } = ctx
  const none = [comments, footnotes, endnotes].every((list) => !list.length)
  if (none && Object.values(awayBodies).every((away) => !away.size)) return
  const had = anchoredBodies(before)
  const has = anchoredBodies(after)
  const follow = <T extends { id: string }>(
    kind: BodyKind,
    list: T[],
    set: (next: T[]) => void,
    setDirty: (dirty: boolean) => void,
  ) => {
    const away = awayBodies[kind]
    const next = list.filter((info, index) => {
      const key = `${kind}:${info.id}`
      if (has.has(key) || !had.has(key)) return true
      away.set(info.id, { info: info as never, index })
      return false
    })
    for (const { info, index } of [...away.values()].sort((a, b) => a.index - b.index)) {
      if (!has.has(`${kind}:${info.id}`)) continue
      away.delete(info.id)
      if (!next.some(({ id }) => id === info.id)) next.splice(index, 0, info as unknown as T)
    }
    if (next.length === list.length && next.every((info, i) => info === list[i])) return
    set(next)
    setDirty(true)
  }
  follow('comment', comments, ctx.setComments, ctx.setCommentsDirty)
  follow('footnote', footnotes, ctx.setFootnotes, ctx.setNotesDirty)
  follow('endnote', endnotes, ctx.setEndnotes, ctx.setNotesDirty)
}

/**
 * The note or comment a pasted mark names, copied under a new id (its replies with it). The body
 * waits with those away: it joins the list with its mark, and Undo takes it out again.
 */
export function copyBody(
  ctx: BodiesContext,
  kind: BodyKind,
  id: string,
  rename: (kind: 'comment', id: string) => string | null,
): string | null {
  const list: CommentInfo[] | NoteInfo[] = ctx[`${kind}s`]
  const info: Partial<CommentInfo> | undefined = list.find((entry) => entry.id === id)
  if (!info) return null
  // before the new id is chosen: the parent takes one too
  const parentId = info.parentId && (rename('comment', info.parentId) ?? undefined)
  const next = nextNoteId([...list, ...awayOf(ctx, kind)])
  const copy = { ...(info as CommentInfo), id: next }
  delete copy.paraId
  if (parentId !== copy.parentId) copy.parentId = parentId
  const away = ctx.awayBodies[kind]
  away.set(next, { info: copy, index: list.length + away.size })
  return next
}

/** The App state the review actions need; built fresh per call. */
export interface ReviewContext {
  pickComparisonFile(): Promise<ComparisonFile | null>
  editor: Editor | null
  doc: DocState | null
  dirtyRef: { current: boolean }
  setStatus: (status: string) => void
  notePrompt: NotePrompt | null
  setNotePrompt: (value: NotePrompt | null) => void
  footnotes: NoteInfo[]
  endnotes: NoteInfo[]
  setFootnotes: StateSetter<NoteInfo[]>
  setEndnotes: StateSetter<NoteInfo[]>
  setNotesDirty: (dirty: boolean) => void
  comments: CommentInfo[]
  setComments: StateSetter<CommentInfo[]>
  setCommentsDirty: (dirty: boolean) => void
  setCommentComposing: (composing: boolean) => void
  setShowComments: (show: boolean) => void
  /** highlight one thread in the comments pane (Previous / Next) */
  setCommentFocus: (focus: { id: string; nonce: number } | null) => void
  awayBodies?: AwayBodies
  setInkAnnotations: StateSetter<InkAnnotation[]>
  setInksDirty: (dirty: boolean) => void
  setCompareResult: (value: { otherName: string; entries: CompareEntry[] } | null) => void
}

// ---- References: footnotes / endnotes ----

/** dialog submit: create a new note (+ caret marker) or update an existing one */
export function submitNote(ctx: ReviewContext, text: string): void {
  if (!ctx.notePrompt || !ctx.editor) return
  const { kind, id } = ctx.notePrompt
  const list = kind === 'footnote' ? ctx.footnotes : ctx.endnotes
  const setList = kind === 'footnote' ? ctx.setFootnotes : ctx.setEndnotes
  if (id !== undefined) {
    setList(list.map((n) => (n.id === id ? { ...n, text } : n)))
  } else {
    const newId = nextNoteId([...list, ...awayOf(ctx, kind)])
    setList([...list, { id: newId, text }])
    ctx.editor
      .chain()
      .focus()
      .insertContent({
        type: 'docNoteRef',
        attrs: { kind, id: newId, num: list.length + 1 },
      } as never)
      // the mark lands at the caret, which can be above marks that are already
      // in the body, so the `num` it was given is only the append order: rewrite
      // every mark of this kind in document order, in the same undo step
      .command(({ tr }) => {
        renumber(tr, kind)
        return true
      })
      .run()
  }
  ctx.setNotesDirty(true)
}

/** delete a note, remove its in-text marker, renumber the remaining markers */
export function deleteNote(ctx: ReviewContext, kind: 'footnote' | 'endnote', id: string): void {
  if (ctx.editor) removeNoteRefs(ctx.editor, kind, id)
  // one without a mark in the text is not away, but gone
  const setList = kind === 'footnote' ? ctx.setFootnotes : ctx.setEndnotes
  setList((list) => list.filter((n) => n.id !== id))
  ctx.setNotesDirty(true)
}

// ---- Review: comments / revisions / compare / protection ----

/** keeps the picked range highlighted while the composer holds focus */
function setPendingCommentRange(
  ctx: ReviewContext,
  range: { from: number; to: number } | null,
): void {
  if (!ctx.editor) return
  ctx.editor.view.dispatch(ctx.editor.state.tr.setMeta(pendingCommentPluginKey, range))
}

export function cancelNewComment(ctx: ReviewContext): void {
  ctx.setCommentComposing(false)
  setPendingCommentRange(ctx, null)
}

/** New comment: open the pane with the composer; the mark is applied on submit */
export function startNewComment(ctx: ReviewContext): void {
  const editor = ctx.editor
  if (!editor) return
  if (editor.state.selection.empty) {
    // Word anchors on the word under a collapsed caret rather than refusing
    const word = wordRangeAtCaret(editor)
    if (!word) {
      ctx.setStatus(t('appSelectTextToComment'))
      return
    }
    editor.commands.setTextSelection(word)
  }
  const { from, to } = editor.state.selection
  setPendingCommentRange(ctx, { from, to })
  ctx.setShowComments(true)
  ctx.setCommentComposing(true)
}

const newCommentId = (ctx: ReviewContext) =>
  nextCommentId([...ctx.comments, ...awayOf(ctx, 'comment')])

export function submitNewComment(ctx: ReviewContext, text: string): void {
  if (!ctx.editor) return
  setPendingCommentRange(ctx, null)
  const id = newCommentId(ctx)
  if (!addCommentToSelection(ctx.editor, id)) {
    ctx.setStatus(t('appCommentSelectionLost'))
    ctx.setCommentComposing(false)
    return
  }
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  ctx.setComments((prev) => [...prev, { id, author: 'User', date: now, text }])
  ctx.setCommentsDirty(true)
  ctx.setCommentComposing(false)
  ctx.dirtyRef.current = true
  ctx.setStatus(t('appCommentAdded'))
}

/** New thread on an explicit range (AI add_comment); the new id, null when the range holds no text */
export function addCommentAt(
  ctx: ReviewContext,
  range: { from: number; to: number },
  text: string,
  author: string,
  initials?: string,
): string | null {
  if (!ctx.editor) return null
  const id = newCommentId(ctx)
  if (!addCommentToRange(ctx.editor, range.from, range.to, id)) return null
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  ctx.setComments((prev) => [
    ...prev,
    { id, author, date: now, text, ...(initials ? { initials } : {}) },
  ])
  ctx.setCommentsDirty(true)
  ctx.dirtyRef.current = true
  ctx.setStatus(t('appCommentAdded'))
  return id
}

/** Reply to a comment: the new entry carries parentId; the anchor shares the parent comment's range */
export function replyToComment(
  ctx: ReviewContext,
  parentId: string,
  text: string,
  author = 'User',
): boolean {
  if (!ctx.editor) return false
  const id = newCommentId(ctx)
  if (!addReplyToCommentRange(ctx.editor, parentId, id)) {
    ctx.setStatus(t('appCommentAnchorGone'))
    return false
  }
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  ctx.setComments((prev) => [...prev, { id, author, date: now, text, parentId }])
  ctx.setCommentsDirty(true)
  ctx.dirtyRef.current = true
  ctx.setStatus(t('appCommentReplied'))
  return true
}

/** Word: comment text edits in place; the author, date and anchor stay */
export function editComment(ctx: ReviewContext, id: string, text: string): void {
  ctx.setComments((prev) => prev.map((c) => (c.id === id ? { ...c, text } : c)))
  ctx.setCommentsDirty(true)
  ctx.dirtyRef.current = true
  ctx.setStatus(t('appCommentEdited'))
}

/** Resolve/reopen: the whole thread (parent + replies) gets done set together */
export function resolveComment(ctx: ReviewContext, id: string, done: boolean): void {
  ctx.setComments((prev) =>
    prev.map((c) => (c.id === id || c.parentId === id ? { ...c, done } : c)),
  )
  ctx.setCommentsDirty(true)
  ctx.dirtyRef.current = true
  ctx.setStatus(done ? t('appCommentResolvedMsg') : t('appCommentReopenedMsg'))
}

export function deleteComment(ctx: ReviewContext, id: string): void {
  if (!ctx.editor) return
  // cascade: deleting a parent comment also deletes its replies (including their anchor marks)
  const victims = [id, ...ctx.comments.filter((c) => c.parentId === id).map((c) => c.id)]
  removeCommentsFromDoc(ctx.editor, victims)
  ctx.setComments((prev) => prev.filter((c) => !victims.includes(c.id)))
  ctx.setCommentsDirty(true)
  ctx.dirtyRef.current = true
}

/** the thread under the caret (a reply resolves to its parent) */
export function commentThreadAtCaret(ctx: ReviewContext): string | null {
  if (!ctx.editor) return null
  const ids = commentIdsAt(ctx.editor.state, ctx.editor.state.selection.from)
  for (const id of ids) {
    const info = ctx.comments.find((c) => c.id === id)
    if (info) return info.parentId ?? info.id
  }
  return null
}

export function deleteCommentAtCaret(ctx: ReviewContext): void {
  const id = commentThreadAtCaret(ctx)
  if (id) deleteComment(ctx, id)
}

/** Delete All Comments in Document / Delete All Resolved Comments */
export function deleteAllComments(ctx: ReviewContext, resolvedOnly: boolean): void {
  if (!ctx.editor) return
  // replies never carry done themselves: a resolved thread goes with all of its replies
  const doneThreads = new Set(ctx.comments.filter((c) => c.done && !c.parentId).map((c) => c.id))
  const victims = ctx.comments
    .filter((c) => !resolvedOnly || c.done || (c.parentId && doneThreads.has(c.parentId)))
    .map((c) => c.id)
  if (victims.length === 0) return
  removeCommentsFromDoc(ctx.editor, victims)
  const gone = new Set(victims)
  ctx.setComments((prev) => prev.filter((c) => !gone.has(c.id)))
  ctx.setCommentsDirty(true)
  ctx.dirtyRef.current = true
}

/** Previous / Next Comment: select the thread's anchor and light it up in the pane; open threads only */
export function gotoComment(ctx: ReviewContext, dir: 1 | -1): boolean {
  const editor = ctx.editor
  if (!editor) return false
  const open = new Set(ctx.comments.filter((c) => !c.parentId && !c.done).map((c) => c.id))
  const anchors = commentAnchors(editor.state.doc).filter((a) => open.has(a.id))
  if (anchors.length === 0) return false
  // the thread under the caret is never a stop in either direction
  const { from } = editor.state.selection
  const target =
    dir === 1
      ? (anchors.find((a) => a.from > from) ?? anchors[0])
      : ([...anchors].reverse().find((a) => a.to <= from && a.from < from) ??
        anchors[anchors.length - 1])
  const tr = editor.state.tr
  tr.setSelection(TextSelection.between(tr.doc.resolve(target.from), tr.doc.resolve(target.to)))
  tr.scrollIntoView()
  tr.setMeta(TRACK_IGNORE, true)
  editor.view.dispatch(tr)
  editor.view.focus()
  ctx.setShowComments(true)
  ctx.setCommentFocus({ id: target.id, nonce: Date.now() })
  return true
}

export function handleRevision(
  ctx: ReviewContext,
  action: 'accept' | 'reject',
  all: boolean,
): void {
  if (!ctx.editor) return
  if (all) {
    if (action === 'accept') acceptAllRevisions(ctx.editor)
    else rejectAllRevisions(ctx.editor)
    const all = action === 'accept' ? 'appAllRevisionsAccepted' : 'appAllRevisionsRejected'
    const left = keepsChanges(ctx.editor.state.doc, ctx.doc?.parsed.blocks ?? [])
    ctx.setStatus(t(left ? 'appRevisionsLeft' : all))
  } else {
    const ok =
      action === 'accept' ? acceptCurrentRevision(ctx.editor) : rejectCurrentRevision(ctx.editor)
    if (!ok) ctx.setStatus(t('appNoRevisionsToHandle'))
  }
  ctx.dirtyRef.current = true
}

// ---- Draw: overlay annotations ----

export function addInk(ctx: ReviewContext, annotation: InkAnnotation): void {
  if (!ctx.doc || !ctx.editor || ctx.editor.isDestroyed || !ctx.editor.isEditable) return
  ctx.setInkAnnotations((prev) => [...prev, annotation])
  ctx.setInksDirty(true)
  ctx.dirtyRef.current = true
}

export function removeInks(ctx: ReviewContext, ids: string[]): void {
  if (!ctx.doc || !ctx.editor || ctx.editor.isDestroyed || !ctx.editor.isEditable) return
  const gone = new Set(ids)
  ctx.setInkAnnotations((prev) => prev.filter((a) => !gone.has(a.id)))
  ctx.setInksDirty(true)
  ctx.dirtyRef.current = true
}

export function clearInks(ctx: ReviewContext): void {
  if (!ctx.doc || !ctx.editor || ctx.editor.isDestroyed || !ctx.editor.isEditable) return
  ctx.setInkAnnotations([])
  ctx.setInksDirty(true)
  ctx.dirtyRef.current = true
  ctx.setStatus(t('appInksCleared'))
}

/** Compare: pick a second .docx and diff it against the open document */
export async function compareWithFile(ctx: ReviewContext): Promise<void> {
  if (!ctx.doc) return
  // a result for a document replaced meanwhile is dropped
  const editor = ctx.editor
  const generation = editor ? currentDocGeneration(editor) : 0
  const current = () =>
    !editor || (!editor.isDestroyed && currentDocGeneration(editor) === generation)
  try {
    const other = await ctx.pickComparisonFile()
    if (!other || !current()) return
    const otherParsed = await parseDocxOffThread(other.bytes)
    if (!current()) return
    const entries = compareParagraphs(
      ctx.editor
        ? editorBlockTexts(ctx.editor.getJSON(), ctx.doc.parsed.blocks)
        : blockTexts(ctx.doc.parsed.blocks),
      blockTexts(otherParsed.blocks),
    )
    ctx.setCompareResult({ otherName: other.name, entries })
  } catch (err) {
    if (current()) {
      const message = t('appCompareFailed', { error: String(err) })
      ctx.setStatus(message)
      showToast(message, 'error', err)
    }
  }
}
