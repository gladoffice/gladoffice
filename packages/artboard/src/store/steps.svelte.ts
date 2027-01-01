// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// The document and its undo steps (docs/spec/editors/design.md, Steps and sessions); the
// editor's store extends it with the commands.
import { produce } from 'immer'
import type { ArtboardDocument } from '../types'
import { createDocument } from '../utils/factory'
import { clamp } from '../utils/geometry'
import { findElement } from '../utils/pages'
import type { SnapLine } from '../utils/snapping'
import { parseCellId } from '../utils/table'
import { sameTree } from './same-tree'
import { synced } from './edit-stamp'
import { HISTORY_LIMIT, withinLimits } from './history-size'

/** a step inside a text edit session: the document and the box's selection before it */
interface TextStep {
  doc: ArtboardDocument
  selection: { id: string; start: number; end: number } | null
}

export class Steps {
  doc = $state.raw(createDocument({ width: 1080, height: 1080 }))
  pageIndex = $state(0)
  selection = $state.raw<string[]>([])
  editingTextId = $state<string | null>(null)
  /** the in-place editor's selection as plain-text offsets; kept while the toolbar has focus */
  textSelection = $state.raw<{ id: string; start: number; end: number } | null>(null)
  /** bumps when the text being edited changes from outside its editing box (a style
   * command), so the box re-renders its runs; typing never bumps it */
  textRevision = $state(0)
  croppingId = $state<string | null>(null)
  /** the shape whose outline Edit Points is editing */
  pointsId = $state<string | null>(null)
  protected typingNotes = false
  snapLines = $state.raw<SnapLine[]>([])
  past = $state.raw<ArtboardDocument[]>([])
  future = $state.raw<ArtboardDocument[]>([])
  /**
   * The redo branches a new step threw away: an AI run's Undo run reads it, since the same
   * history depth may then hold the user's step in place of the run's (agent/surface.ts)
   */
  branches = 0
  /** unsaved changes flag for autosave */
  dirty = $state(false)

  /** the document before the open gesture or session: an undo step once that changed it */
  protected gestureStart: ArtboardDocument | null = null
  /** a gesture inside the open session: a slider, a colour picker, a drag beside it */
  #inner = false
  /** the open step holds the session's own changes, not some made beside it */
  #own = true

  /** what the open session edits: a text or cell, a crop, a shape's points, the notes */
  protected get session(): string | null {
    const id = this.editingTextId ?? this.croppingId ?? this.pointsId
    return id ?? (this.typingNotes ? 'notes' : null)
  }

  protected clearModes() {
    this.editingTextId = null
    this.textSelection = null
    this.clearTextHistory()
    this.croppingId = null
    this.pointsId = null
    this.typingNotes = false
  }

  /**
   * The steps inside a text edit session (docs/spec/editors.md, Rich text): Ctrl/⌘+Z in the
   * box steps back through them, newest first. The typing since the last style command is
   * one step, each style command another. Once the session ends it is one undo step.
   */
  #textUndo: TextStep[] = []
  #textRedo: TextStep[] = []
  /** the newest text step is typing, or a slider's drag, which more of it joins */
  #joins: 'typing' | 'drag' | null = null

  /** a text step: the document and the selection in the box before it */
  protected textStep(): TextStep {
    return { doc: this.doc, selection: this.textSelection }
  }

  /** a change to the text being edited, which was `before`: a new step, or joining one */
  protected textChanged(before: TextStep, typing: boolean) {
    if (this.doc === before.doc) return
    const by = typing ? 'typing' : this.#inner ? 'drag' : null
    if (!by || this.#joins !== by) this.#textUndo.push(before)
    this.#textRedo = []
    this.#joins = by
  }

  /** step the text edit session back (or forward); false when it has no step there */
  #textHistory(redo: boolean): boolean {
    if (!this.editingTextId) return false
    const step = (redo ? this.#textRedo : this.#textUndo).pop()
    if (!step) return false
    ;(redo ? this.#textUndo : this.#textRedo).push(this.textStep())
    this.doc = this.upToDate(step.doc)
    this.textSelection = step.selection
    this.#joins = null
    this.dirty = true
    // the editing box shows the restored runs and selection
    this.textRevision++
    return true
  }

  protected clearTextHistory() {
    this.#textUndo = []
    this.#textRedo = []
    this.#joins = null
  }

  /** `before` is the state a new step goes back to, `after` the one it makes */
  protected pushStep(before: ArtboardDocument, after: ArtboardDocument) {
    this.past = withinLimits([...this.past, before], after)
    if (this.future.length) this.branches++
    this.future = []
  }

  /** what the open gesture changed so far is a step (nothing: none), and it goes on from here */
  protected split() {
    const start = this.gestureStart
    if (!start) return
    if (this.gestureChanged()) this.pushStep(start, this.doc)
    this.gestureStart = this.doc
  }

  /** an edit by somebody else (the AI) is its own step; an open gesture goes on after it */
  apart<T>(change: () => T): T {
    this.split()
    const { gestureStart, session } = this
    this.gestureStart = null
    try {
      return change()
    } finally {
      if (gestureStart && this.session === session) this.gestureStart = this.doc
    }
  }

  /** back to the document before the open gesture; one saved meanwhile is unsaved again */
  protected takeBack() {
    if (this.gestureChanged()) this.dirty = true
    this.doc = this.gestureStart ?? this.doc
  }

  /** the page on show stays on show; one that goes takes the open session with it */
  #followPage(next: ArtboardDocument) {
    const shown = this.doc.pages[this.pageIndex]?.id
    if (next.pages[this.pageIndex]?.id === shown) return
    const at = next.pages.findIndex((page) => page.id === shown)
    this.pageIndex = at < 0 ? clamp(this.pageIndex, 0, next.pages.length - 1) : at
    if (at >= 0) return
    this.selection = []
    this.clearModes()
  }

  /** the document becomes `next`: by an edit (`own`: the open session's), or `quiet`ly, no edit */
  protected commit(next: ArtboardDocument, quiet: boolean, own: boolean) {
    const before = this.doc
    this.#followPage(next)
    if (quiet) {
      // no part of a gesture that changed nothing yet; derived data never flips `dirty`
      if (this.gestureStart === before) this.gestureStart = next
      synced(before, next)
      this.doc = next
      return
    }
    own ||= !this.session
    if (!this.gestureStart) this.pushStep(before, next)
    else if (own !== this.#own) this.split()
    this.#own = own
    this.doc = produce(next, (draft) => {
      // every edit gets its own stamp, even two in the same millisecond (saving compares them)
      draft.updatedAt = Math.max(Date.now(), before.updatedAt + 1)
    })
    this.dirty = true
    if (own) return
    // beside the open session: a step of its own, and the box shows what it changed there
    this.clearTextHistory()
    if (!this.#inner) this.split()
    const id = parseCellId(this.session!)?.tableId ?? this.session!
    const [was, now] = [before, this.doc].map((d) => findElement(d.pages[this.pageIndex], id))
    if (now !== was) this.textRevision++
  }

  /** the changes made outside the history, and the states there were then */
  protected outsideChanges: {
    fn: (doc: ArtboardDocument) => void
    states: WeakSet<ArtboardDocument>
  }[] = []

  /** the states there are now, which a change outside the history reaches as they come back */
  protected states(): ArtboardDocument[] {
    const text = [...this.#textUndo, ...this.#textRedo].map((step) => step.doc)
    return [...this.past, ...this.future, ...text]
  }

  protected upToDate(state: ArtboardDocument): ArtboardDocument {
    return this.outsideChanges.reduce(
      (doc, { fn, states }) => (states.has(state) ? produce(doc, fn) : doc),
      state,
    )
  }

  #restore(state: ArtboardDocument) {
    const doc = this.upToDate(state)
    // a drag goes on from here, a session ends
    this.gestureStart = this.gestureStart && !this.session ? doc : null
    // a page an undo or redo brings back is shown again (Redo after an AI run's Undo run
    // shows the slide the run added), else the one page it changed
    const prev = new Map(this.doc.pages.map((page) => [page.id, page]))
    const back = doc.pages.findIndex((page) => !prev.has(page.id))
    const changed = doc.pages.flatMap((page, i) => (prev.get(page.id) === page ? [] : [i]))
    const shown = back < 0 && changed.length === 1 ? changed[0]! : back
    this.doc = doc
    this.pageIndex = clamp(shown < 0 ? this.pageIndex : shown, 0, doc.pages.length - 1)
    const page = doc.pages[this.pageIndex]
    this.selection = this.selection.filter((id) => findElement(page, id))
    this.clearModes()
    this.dirty = true
  }

  /** the document Undo goes back to now: another one means another step */
  get undoTarget(): ArtboardDocument | undefined {
    return this.gestureChanged() ? this.gestureStart! : this.past.at(-1)
  }

  /** a gesture still open (Edit Points, Crop, a drag) that has changed something */
  gestureChanged = (start = this.gestureStart) =>
    !!start && !sameTree({ ...this.doc, updatedAt: start.updatedAt }, start)

  /** Undo has something to take back; `doc` is read first, as the gesture's start is no state */
  get canUndo(): boolean {
    return this.past.length > 0 || (this.doc !== this.gestureStart && this.gestureChanged())
  }

  undo() {
    if (this.#textHistory(false)) return
    // what is open is the step to take back
    this.split()
    const prev = this.past.at(-1)
    if (!prev) return
    this.future = [this.doc, ...this.future].slice(0, HISTORY_LIMIT)
    this.past = this.past.slice(0, -1)
    this.#restore(prev)
  }

  redo() {
    if (this.#textHistory(true)) return
    // as after any new change, nothing is left to redo
    if (this.gestureChanged()) return
    const next = this.future[0]
    if (!next) return
    this.past = [...this.past, this.doc].slice(-HISTORY_LIMIT)
    this.future = this.future.slice(1)
    this.#restore(next)
  }

  beginGesture() {
    this.#inner = !!this.session
    this.gestureStart ??= this.doc
  }

  endGesture() {
    this.snapLines = []
    this.#inner = false
    if (this.#joins === 'drag') this.#joins = null
    // a gesture inside a session leaves the session's own step open
    if (!this.session || !this.#own) this.split()
    if (!this.session) this.gestureStart = null
  }
}
