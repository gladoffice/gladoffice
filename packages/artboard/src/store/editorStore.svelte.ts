// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
import { cellBoxes, cellText, editCellText, parseCellId } from '../utils/table'
import { produce } from 'immer'
import type {
  SlideLayout,
  ArtboardDocument,
  BackgroundImage,
  CanvasElement,
  Fill,
  GroupElement,
  MasterPage,
  MediaElement,
  Page,
  ColorScheme,
  SchemeName,
  SchemeRole,
  TableElement,
  TextElement,
  TextParagraph,
} from '../types'
import { withBackgroundMusic } from '../media/backgroundMusic'
import { setParagraphs } from '../text/runs'
import { createDocument, createPage, cloneElement, UNTITLED_DESIGN } from '../utils/factory'
import { applyLayout, layoutElements, layoutsOf, resetPage } from '../layouts/layouts'
import { uid } from '../utils/id'
import { clamp } from '../utils/geometry'
import type { SnapLine } from '../utils/snapping'
import { clonePageWithNewIds, resizeDocument, resizePageContent } from '../utils/resize'
import { copiedSlides, copySlides, type CopiedSlides } from './slideClipboard'
import { applyStyle, extractStyle, type CopiedStyle } from '../utils/style'
import { recordHandEdit } from '../utils/custom'
import { findElement, forEachElement, pageHeight } from '../utils/pages'
import { absoluteCommands, commandsPath, moveVertex } from '../utils/pathCommands'
import { shapeGeometry } from '../data/shapes'
import { withMasters } from '../masters/derive'
import { masterGraphicsFor, propagateMasters } from '../masters/masters'
import {
  addSection as addSectionTo,
  keepSections,
  moveSection as moveSectionIn,
  removeSection as removeSectionFrom,
} from '../sections/sections'
import { routeConnectors } from '../utils/connectors'
import {
  redesignDocument,
  resetDesignDocument,
  shareUnchanged,
  type RestyleDeps,
} from '../restyle/restyle'
import { importDesignMdDocument } from '../restyle/designmd'
import type {
  DesignApplied,
  DesignApplyOptions,
  DesignItems,
  DesignMdReport,
  DesignService,
} from '../restyle/service'
import type { StylePickerService } from '../stylepicker/types'
import { followVideoEnd, isVideo } from '../video/model'
import { isResult, renameInputCopies } from '../calc/model'
import { keepResults } from '../calc/load'
import type { PictureLibrary } from '../components/config'
import { addRamp, removeRamp } from '../utils/ramp'
import { pageInScheme, setSchemeColour, shownSet, useScheme } from '../utils/scheme'
import {
  copyBackground,
  hideBackgroundGraphics,
  resetBackground,
  setBackgroundFill,
  setBackgroundPicture,
} from '../utils/background'
import {
  alignElements,
  distributeElements,
  groupElements,
  movePage as movePageIn,
  movePages as movePagesIn,
  reorderElements as reorderElementsIn,
  ungroupElements,
  type AlignOp,
  type ReorderOp,
} from '../utils/arrange'
import { relayoutChanged } from '../components/responsive/ops'
import { fixPositions } from '../utils/ungroup'
import { storedMeasure } from '../components/responsive/measure'
import { resolveKind } from '../export/html/kind'
import { isRtlDocument } from '../layout/direction'
import { provideCanvasHost } from '../components/canvas/host'

export { findElement }

const HISTORY_LIMIT = 100

/** a step inside a text edit session: the document and the box's selection before it */
interface TextStep {
  doc: ArtboardDocument
  selection: { id: string; start: number; end: number } | null
}
/** the page at `index` relaid at the document's width, when it has auto layout (every edit) */
export function relaidOut(doc: ArtboardDocument, index: number): ArtboardDocument {
  const page = doc.pages[index]
  if (!page) return doc
  const kind = resolveKind(doc)
  const laid = relayoutChanged(page, doc.width, storedMeasure, {
    kind: kind === 'app' ? 'app' : 'site',
    designHeight: doc.height,
    // a right-to-left document runs its rows right to left, as its export does
    rtl: isRtlDocument(doc),
  })
  return laid === page ? doc : { ...doc, pages: doc.pages.map((p, i) => (i === index ? laid : p)) }
}

/**
 * Structural equality that trusts shared objects: unchanged subtrees (immer's structural
 * sharing) are the same object, so only the edited path is walked.
 */
function sameTree(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  return ka.every((k) => Object.hasOwn(rb, k) && sameTree(ra[k], rb[k]))
}

export const FIT_MARGIN = 56
/** a video's frame: the preview stage's margin, so the frame keeps its size on Play (video.md, 3) */
export const VIDEO_FIT_MARGIN = 24
/** the margin a whole-page fit keeps along the axis that limits it (a third of the other) */
export const FIT_TIGHT_MARGIN = Math.round(FIT_MARGIN / 3)

/**
 * The zoom that puts a whole `width` × `height` page in a `vw` × `vh` canvas: the axis that
 * limits it (the page's height in a wide canvas, its width in a tall one) keeps the tight
 * margin and the other the full one; of the two ways round, the larger page.
 */
function fitAllZoom(vw: number, vh: number, width: number, height: number): number {
  const z = (across: number, down: number) =>
    Math.min((vw - across * 2) / width, (vh - down * 2) / height)
  return Math.max(z(FIT_MARGIN, FIT_TIGHT_MARGIN), z(FIT_TIGHT_MARGIN, FIT_MARGIN))
}
/** how a fit fills the canvas (`editor.fit`) */
export type FitMode = 'auto' | 'page' | 'width'
export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 5

export type { AlignOp, ReorderOp }
export type PanelId =
  | 'templates'
  | 'design'
  | 'elements'
  | 'text'
  | 'uploads'
  | 'draw'
  | 'animate'
  | 'layers'
  | 'comments'
  /** the Living Photo panel, in the Animate panel's place (docs/spec/living-photo.md, 4.2) */
  | 'living'

export interface UpdateOpts {
  /** part of an ongoing gesture — no new history entry */
  transient?: boolean
  /** derived data sync (auto-height, natural aspect) — never makes history */
  noHistory?: boolean
}

/** Find the array containing an element + its index (supports nesting) */
function findContainer(
  page: Page,
  id: string,
): { list: CanvasElement[]; index: number } | undefined {
  const visit = (list: CanvasElement[]): { list: CanvasElement[]; index: number } | undefined => {
    for (let i = 0; i < list.length; i++) {
      const el = list[i]
      if (el.id === id) return { list, index: i }
      if (el.type === 'group') {
        const hit = visit(el.children)
        if (hit) return hit
      }
    }
    return undefined
  }
  return visit(page.elements)
}

function allIds(page: Page): Set<string> {
  const ids = new Set<string>()
  forEachElement(page, (el) => void ids.add(el.id))
  return ids
}

// internal clipboard (module scope — survives doc switches, not reloads)
let clipboard: CanvasElement[] = []
let pasteCount = 0

/**
 * The editor's state. Documents are immutable (immer), so `doc` and its history are raw
 * state replaced on every change: unchanged pages and elements keep their identity and
 * only the parts of the UI that render a changed element update.
 */
class EditorStore {
  doc = $state.raw(createDocument({ width: 1080, height: 1080 }))
  pageIndex = $state(0)
  selection = $state.raw<string[]>([])
  editingTextId = $state<string | null>(null)
  /** the table cell the table commands act on */
  tableCell = $state<{ tableId: string; row: number; col: number } | null>(null)

  /** a cell's text box as a text element (null when the id is not a cell) */
  cellTextOf(id: string): TextElement | null {
    const cell = parseCellId(id)
    const table = cell && findElement(this.page, cell.tableId)
    if (!cell || table?.type !== 'table') return null
    const box = cellBoxes(table).find((b) => b.row === cell.row && b.col === cell.col)
    return box ? cellText(table, box) : null
  }
  /** the in-place editor's selection as plain-text offsets; kept while the toolbar has focus */
  textSelection = $state.raw<{ id: string; start: number; end: number } | null>(null)
  /** bumps when the text being edited changes from outside its editing box (a style
   * command), so the box re-renders its runs; typing never bumps it */
  textRevision = $state(0)
  croppingId = $state<string | null>(null)
  /** the shape whose outline Edit Points is editing */
  pointsId = $state<string | null>(null)
  zoom = $state(1)
  pan = $state.raw({ x: 0, y: 0 })
  /** on-screen canvas viewport size (px), kept current by the viewport */
  viewportSize = $state.raw({ width: 0, height: 0 })
  /** style captured by "Copy style", ready to paste */
  copiedStyle = $state.raw<CopiedStyle | null>(null)
  activePanel = $state<PanelId | null>('templates')
  snapLines = $state.raw<SnapLine[]>([])
  past = $state.raw<ArtboardDocument[]>([])
  future = $state.raw<ArtboardDocument[]>([])
  /** unsaved changes flag for autosave */
  dirty = $state(false)
  /**
   * A new document with content (a template, a style, a converted deck) that was never
   * saved: unsaved even before its first edit (docs/spec/shell.md, Quick access).
   */
  neverSaved = $state(false)
  /** what quick access's Save follows */
  get unsaved() {
    return this.dirty || this.neverSaved
  }
  /**
   * Slide Master view: the document's pages are the master and its layouts while it is
   * open; this keeps the slides, the history and the masters as they were.
   */
  masterView = $state.raw<{
    slides: Page[]
    pageIndex: number
    past: ArtboardDocument[]
    before: ArtboardDocument
    /** the master pages as the view opened (made then for a deck that had none) */
    masters: MasterPage[]
  } | null>(null)

  page = $derived(this.doc.pages[this.pageIndex])
  selectedElements = $derived(
    this.selection.map((id) => findElement(this.page, id)).filter((e): e is CanvasElement => !!e),
  )

  constructor() {
    provideCanvasHost({ editor: this }) // the canvas reads the editor through its host
  }

  /** snapshot taken at gesture start; it becomes an undo step in endGesture only if the
   * gesture actually changed the document */
  #gestureStart: ArtboardDocument | null = null

  /**
   * set by a video's timeline while it is open: places new video and audio elements on
   * the scene's clock in the same change (docs/spec/video.md, 11, Adding)
   */
  placeAdded: ((page: Page, added: CanvasElement[], doc: ArtboardDocument) => void) | null = null

  /**
   * set by a video's timeline while it is open: an audio element about to be added (an
   * upload, a drop, a paste) becomes a Music clip at the playhead instead; true when it
   * took it (docs/spec/video.md, 3, One place for sound)
   */
  soundToLane: ((media: MediaElement) => boolean) | null = null

  /**
   * The steps inside a text edit session (docs/spec/editors.md, Rich text): Ctrl/⌘+Z in the
   * box steps back through them, newest first. The typing since the last style command is
   * one step, each style command another. Once the session ends it is one undo step.
   */
  #textUndo: TextStep[] = []
  #textRedo: TextStep[] = []
  /** the newest text step is typing, which more typing joins */
  #typing = false

  /** a text step: the document and the selection in the box before it */
  #textStep(): TextStep {
    return { doc: this.doc, selection: this.textSelection }
  }

  /** a change to the text being edited, which was `before`: a new step, or typing joining one */
  #textChanged(before: TextStep, typing: boolean) {
    if (this.doc === before.doc) return
    if (!typing || !this.#typing) this.#textUndo.push(before)
    this.#textRedo = []
    this.#typing = typing
  }

  /** step the text edit session back (or forward); false when it has no step there */
  #textHistory(redo: boolean): boolean {
    if (!this.editingTextId) return false
    const step = (redo ? this.#textRedo : this.#textUndo).pop()
    if (!step) return false
    ;(redo ? this.#textUndo : this.#textRedo).push(this.#textStep())
    this.doc = step.doc
    this.textSelection = step.selection
    this.#typing = false
    this.dirty = true
    // the editing box shows the restored runs and selection
    this.textRevision++
    return true
  }

  #clearTextHistory() {
    this.#textUndo = []
    this.#textRedo = []
    this.#typing = false
  }

  /** Push the current doc onto past (unless mid-gesture), clear future */
  #checkpoint() {
    if (this.#gestureStart) return
    this.past = [...this.past.slice(-(HISTORY_LIMIT - 1)), this.doc]
    this.future = []
  }

  /** Mutate the document immutably via immer */
  #mutate(fn: (doc: ArtboardDocument) => void, opts: UpdateOpts = {}) {
    let next = produce(this.doc, (draft) => {
      fn(draft)
      // glued connector ends follow the elements they join
      const page = draft.pages[this.pageIndex]
      if (page) routeConnectors(page)
    })
    // calculated results follow the inputs and formulas in the same step (presentation.md)
    next = keepResults(next, () => this.mapDocument(() => {}, { noHistory: true }))
    // a command that changed nothing makes no undo step and leaves the document saved
    if (next === this.doc) return
    // auto layout: the stored geometry is the layout at the document's width, kept in the
    // same step as the change (docs/spec/auto-layout.md, Principles 1)
    // every page the change touched, not only the one on show (an AI edit of page 3)
    const before = new Map(this.doc.pages.map((page) => [page.id, page]))
    next.pages.forEach((page, index) => {
      if (index === this.pageIndex || before.get(page.id) !== page) next = relaidOut(next, index)
    })
    // a video's music that ended with it follows its new length, in the same step
    // (docs/spec/video.md, 3, V-N5)
    if (isVideo(next)) next = followVideoEnd(this.doc, next)
    // a change the relayout undid (a measured text height below the box's minimum height)
    // is no change: a new document would redraw the canvas, which measures again, forever
    if (sameTree(next, this.doc)) return
    if (!opts.noHistory && !opts.transient) this.#checkpoint()
    this.doc = opts.noHistory
      ? next
      : produce(next, (draft) => {
          // every edit gets its own stamp, even two in the same millisecond (saving compares them)
          draft.updatedAt = Math.max(Date.now(), this.doc.updatedAt + 1)
        })
    // derived-data syncs (noHistory) shouldn't flip the unsaved indicator
    if (!opts.noHistory) this.dirty = true
  }

  #clearModes() {
    this.editingTextId = null
    this.textSelection = null
    this.#clearTextHistory()
    this.croppingId = null
    this.pointsId = null
  }

  // ───────────────────────── document lifecycle

  /** the name a new document was made with (the shell's "Untitled …"); a template taken
   * whole renames a document that still has it */
  untitledName = UNTITLED_DESIGN

  loadDoc(doc: ArtboardDocument) {
    this.#gestureStart = null
    this.masterView = null
    this.doc = keepResults(doc, () => this.mapDocument(() => {}, { noHistory: true }))
    this.schemePreview = null
    this.derivedScheme = null
    this.pageIndex = 0
    this.selection = []
    this.#clearModes()
    this.past = []
    this.future = []
    this.dirty = false
    this.neverSaved = false
    this.snapLines = []
  }

  /** Make shades from this colour: the document gets its ramp (docs/spec/editors.md, Shades) */
  addRamp(color: string, steps?: number) {
    this.#mutate((d) => {
      addRamp(d, color, steps)
    })
  }

  removeRamp(base: string) {
    this.#mutate((d) => removeRamp(d, base))
  }

  resizeDoc(width: number, height: number, scaleContent: boolean) {
    this.#mutate((d) => resizeDocument(d, width, height, scaleContent))
  }

  markSaved() {
    this.dirty = false
  }

  // ───────────────────────── Slide Master view

  /** Open Slide Master view: the pages become the master and its layouts. */
  enterMasterView() {
    if (this.masterView) return
    this.#clearModes()
    const before = this.doc
    // a deck without masters gets them now, derived from its design (the slides then on
    // their layouts and marked; nothing about how they look changes)
    const opened = withMasters(before)
    const masters = opened.masters!
    this.masterView = {
      slides: opened.pages,
      pageIndex: this.pageIndex,
      past: this.past,
      before,
      masters,
    }
    this.doc = {
      ...opened,
      masters,
      pages: masters.map((m) => ({ ...m.page, name: m.name })),
    }
    // the visit is one undo step: history inside it starts empty
    this.past = []
    this.future = []
    this.pageIndex = Math.min(1, this.doc.pages.length - 1)
    this.selection = []
  }

  /** the document as it is to be saved: with the slides, even in Slide Master view */
  get documentNow(): ArtboardDocument {
    return this.masterView ? this.#closedDoc() : this.doc
  }

  /** the slides back, the masters as edited, and what the slides inherit applied */
  #closedDoc(): ArtboardDocument {
    const view = this.masterView!
    const merged = produce(this.doc, (d) => {
      // by id: the view's pages are the master pages, whatever their order
      d.masters = (d.masters ?? []).map((m) => {
        const { name: _name, ...page } = d.pages.find((p) => p.id === m.page.id) ?? m.page
        return { ...m, page }
      })
      d.pages = view.slides
    })
    // a second pass, so the slides are drafts that propagation may change
    return produce(merged, (d) => propagateMasters(d, view.masters))
  }

  /** Close Master View: back to the slides, which follow the edited masters. */
  closeMasterView() {
    const view = this.masterView
    if (!view) return
    this.#clearModes()
    const closed = this.#closedDoc()
    // only an edit counts: opening and closing the view leaves the deck as it was
    const changed =
      JSON.stringify([closed.pages, closed.masters]) !== JSON.stringify([view.slides, view.masters])
    this.masterView = null
    this.doc = changed ? closed : view.before
    this.past = changed ? [...view.past, view.before].slice(-HISTORY_LIMIT) : view.past
    this.future = []
    if (changed) this.dirty = true
    this.pageIndex = clamp(view.pageIndex, 0, this.doc.pages.length - 1)
    this.selection = []
  }

  // ───────────────────────── history

  #restore(doc: ArtboardDocument) {
    // a gesture left open (Edit Points, a drag) would swallow every later edit's undo step
    this.#gestureStart = null
    // a page an undo or redo brings back is shown again (Redo after an AI run's Undo run
    // shows the slide the run added)
    const prev = new Set(this.doc.pages.map((page) => page.id))
    const back = doc.pages.findIndex((page) => !prev.has(page.id))
    const pi = clamp(back >= 0 ? back : this.pageIndex, 0, doc.pages.length - 1)
    const valid = allIds(doc.pages[pi])
    this.doc = doc
    this.pageIndex = pi
    this.selection = this.selection.filter((id) => valid.has(id))
    this.#clearModes()
    this.dirty = true
  }

  /**
   * Amend `base` (a state of this document's history) and every state after it, as though
   * `fn` had been part of the step that made `base`: undoing that step takes it away with
   * the step. False, changing nothing, when `base` is no longer in the history or has been
   * undone (it is a later state than the current one).
   */
  amendFrom(base: ArtboardDocument, fn: (doc: ArtboardDocument) => void): boolean {
    const at = this.doc === base ? this.past.length : this.past.indexOf(base)
    if (at < 0) return false
    const amend = (doc: ArtboardDocument) => produce(doc, fn)
    this.past = [...this.past.slice(0, at), ...this.past.slice(at).map(amend)]
    this.future = this.future.map(amend)
    this.doc = amend(this.doc)
    this.dirty = true
    return true
  }

  undo() {
    if (this.#textHistory(false)) return
    const prev = this.past.at(-1)
    if (!prev) return
    this.future = [this.doc, ...this.future].slice(0, HISTORY_LIMIT)
    this.past = this.past.slice(0, -1)
    this.#restore(prev)
  }

  redo() {
    if (this.#textHistory(true)) return
    const next = this.future[0]
    if (!next) return
    this.past = [...this.past, this.doc].slice(-HISTORY_LIMIT)
    this.future = this.future.slice(1)
    this.#restore(next)
  }

  beginGesture() {
    this.#gestureStart ??= this.doc
  }

  endGesture() {
    const start = this.#gestureStart
    this.#gestureStart = null
    this.snapLines = []
    // a no-op gesture (no mutation) must NOT create a phantom undo step,
    // wipe the redo stack, or flip the dirty flag
    if (start && this.doc !== start) {
      this.past = [...this.past.slice(-(HISTORY_LIMIT - 1)), start]
      this.future = []
      this.dirty = true
    }
  }

  // ───────────────────────── selection

  select(ids: string[], opts?: { additive?: boolean }) {
    if (opts?.additive) {
      const merged = new Set(this.selection)
      for (const id of ids) {
        if (merged.has(id)) merged.delete(id)
        else merged.add(id)
      }
      this.selection = [...merged]
    } else {
      this.selection = ids
    }
    if (this.tableCell && !this.selection.includes(this.tableCell.tableId)) this.tableCell = null
    this.#clearModes()
  }

  clearSelection() {
    this.select([])
  }

  selectAll() {
    this.selection = this.page.elements.filter((e) => !e.locked && !e.hidden).map((e) => e.id)
  }

  // ───────────────────────── elements

  addElements(els: CanvasElement[], opts?: { select?: boolean; pageIndex?: number }) {
    const pageIndex = opts?.pageIndex ?? this.pageIndex
    this.#mutate((d) => {
      const page = d.pages[pageIndex]
      page.elements.push(...els)
      this.placeAdded?.(page, page.elements.slice(-els.length), d)
    })
    if (opts?.select !== false) this.selection = els.map((e) => e.id)
  }

  updateElements(
    ids: string[],
    /** an object for every element, or a function (given the id asked for: a cell's id for a cell) */
    patch: Partial<CanvasElement> | ((el: CanvasElement, id: string) => void),
    opts: UpdateOpts = {},
  ) {
    const editing = !opts.noHistory && !!this.editingTextId && ids.includes(this.editingTextId)
    const before = this.#textStep()
    this.#mutate((d) => {
      const page = d.pages[this.pageIndex]
      for (const id of ids) {
        const el = findElement(page, id)
        if (el) {
          const apply = (e: CanvasElement) =>
            typeof patch === 'function' ? patch(e, id) : Object.assign(e, patch)
          // the look a user sets by hand is theirs: design items leave it (utils/custom.ts)
          if (opts.noHistory) apply(el)
          else recordHandEdit(el, apply)
          continue
        }
        // a table cell's text box: the text commands work on cells too
        const cell = parseCellId(id)
        const table = cell && findElement(page, cell.tableId)
        const format = (t: CanvasElement) =>
          editCellText(t as TableElement, cell!.row, cell!.col, (text) => {
            if (typeof patch === 'function') patch(text, id)
            else Object.assign(text, patch)
          })
        // a cell's look set by hand marks the table's `rows` (utils/custom.ts)
        if (cell && table?.type === 'table') {
          if (opts.noHistory) format(table)
          else recordHandEdit(table, format)
        }
      }
    }, opts)
    if (editing) {
      this.#textChanged(before, false)
      this.textRevision++
    }
  }

  /** what the in-place text editor typed (part of the edit session's undo step) */
  setEditedText(id: string, paragraphs: TextParagraph[]) {
    const before = this.#textStep()
    this.#mutate(
      (d) => {
        const el = findElement(d.pages[this.pageIndex], id)
        if (el?.type === 'text')
          recordHandEdit(el, (e) => setParagraphs(e as TextElement, paragraphs))
        const cell = el ? null : parseCellId(id)
        const table = cell ? findElement(d.pages[this.pageIndex], cell.tableId) : undefined
        if (cell && table?.type === 'table')
          recordHandEdit(table, (t) =>
            editCellText(t as TableElement, cell.row, cell.col, (text) =>
              setParagraphs(text, paragraphs),
            ),
          )
      },
      { transient: true },
    )
    if (id === this.editingTextId) this.#textChanged(before, true)
  }

  /** capture the first selected element's look */
  copyStyle(): boolean {
    const el = this.selectedElements[0]
    if (!el) return false
    this.copiedStyle = extractStyle(el)
    return true
  }

  /** apply the captured look to the selection */
  pasteStyle(): boolean {
    const style = this.copiedStyle
    if (!style || !this.selection.length) return false
    this.updateElements(this.selection, (el) => {
      applyStyle(el, style)
    })
    return true
  }

  /** shrinking text boxes the canvas fits once when they are first shown */
  #fitChecks = new Set<string>()

  /** the canvas checks these boxes' shrink once (Keeping content: computed before drawing) */
  checkTextFit(ids: string[]) {
    for (const id of ids) this.#fitChecks.add(id)
  }

  /** true once for a box `checkTextFit` named */
  takeTextFitCheck(id: string): boolean {
    return this.#fitChecks.delete(id)
  }

  /** rewrite the whole document (recolor, templates, animations) in one undo step */
  mapDocument(fn: (doc: ArtboardDocument) => void, opts?: UpdateOpts) {
    this.#mutate(fn, opts)
  }

  /**
   * Replace the document with `next` (made from the current one) in one undo step; parts
   * that are the current document's own objects stay as they are. False when nothing changed.
   */
  replaceDocument(next: ArtboardDocument): boolean {
    const current = this.doc
    if (next === current) return false
    this.#mutate((draft) => {
      const target = draft as unknown as Record<string, unknown>
      for (const key of new Set([...Object.keys(current), ...Object.keys(next)])) {
        const value = (next as unknown as Record<string, unknown>)[key]
        if (value === (current as unknown as Record<string, unknown>)[key]) continue
        if (value === undefined) delete target[key]
        else target[key] = value
      }
    })
    return this.doc !== current
  }

  // ───────────────────────── design items (docs/spec/editors.md, Changing design items)

  // ───────────────────────── light and dark (docs/spec/editors.md, Light and dark colours)

  /** the scheme the canvas previews (a view state: never saved, never an undo step) */
  schemePreview = $state<SchemeName | null>(null)
  /** the scheme the design service worked out for a document that records none */
  derivedScheme = $state.raw<ColorScheme | null>(null)

  /** the document's scheme, else the one worked out for it */
  get colorScheme(): ColorScheme | null {
    return this.doc.colorScheme ?? this.derivedScheme
  }

  /** the set the document's colours are written in */
  get shownScheme(): SchemeName {
    return this.colorScheme ? shownSet(this.colorScheme) : 'light'
  }

  /** the document's scheme, asking the design service when it records none (null: unknown) */
  async loadScheme(): Promise<ColorScheme | null> {
    if (this.doc.colorScheme) return this.doc.colorScheme
    const service = this.designService
    if (!service?.scheme) return null
    const doc = this.doc
    const scheme = await service.scheme(doc)
    if (this.doc === doc || !this.doc.colorScheme) this.derivedScheme = scheme
    return this.colorScheme
  }

  /** preview `set` on the canvas; the shown set (or null) ends the preview */
  previewScheme(set: SchemeName | null) {
    this.schemePreview = set && set !== this.shownScheme ? set : null
  }

  /** the page as the canvas shows it: in the previewed scheme, if any */
  get displayPage(): Page {
    const scheme = this.colorScheme
    return this.schemePreview && scheme && !this.masterView
      ? pageInScheme(this.page, scheme, this.schemePreview)
      : this.page
  }

  /** write the document in `set` (one undo step); the preview ends */
  useColorScheme(set: SchemeName): boolean {
    const scheme = this.colorScheme
    if (!scheme || this.masterView) return false
    this.schemePreview = null
    return this.replaceDocument(useScheme(this.doc, set, scheme))
  }

  /** `set`'s `role` takes `colour` (one undo step) */
  setSchemeColour(set: SchemeName, role: SchemeRole, colour: string): boolean {
    const scheme = this.colorScheme
    if (!scheme || this.masterView) return false
    return this.replaceDocument(setSchemeColour(this.doc, set, role, colour, scheme))
  }

  /** the item engine the host provides; design commands are hidden without it */
  designService = $state.raw<DesignService | null>(null)
  /** what a change needs from the browser (tests replace it) */
  designDeps: RestyleDeps = {}

  setDesignService(service: DesignService | null, deps: RestyleDeps = {}) {
    this.designService = service
    this.designDeps = deps
  }

  /**
   * the picker data the host provides (docs/spec/editors.md, Design panel): the Design
   * panel reads each item's options and previews from it, and shows only with it and a
   * design service
   */
  stylePicker = $state.raw<StylePickerService | null>(null)

  setStylePicker(service: StylePickerService | null) {
    this.stylePicker = service
  }

  /** the template library's pictures (docs/spec/editors.md, Library pictures): Replace picture's suggestions */
  pictureLibrary = $state.raw<PictureLibrary | null>(null)

  setPictureLibrary(library: PictureLibrary | null) {
    this.pictureLibrary = library
  }

  /** whether the Design panel is offered */
  get hasDesignPanel(): boolean {
    return !!this.designService && !!this.stylePicker
  }

  /** the document records at least one design item */
  get #designed(): boolean {
    return !!this.doc.design && Object.keys(this.doc.design.items).length > 0
  }

  /**
   * whether the element menu lists Reset design: with a design service, on a document
   * with recorded items, or always once the Design panel can record some (it greys)
   */
  get offersResetDesign(): boolean {
    return !!this.designService && (this.#designed || this.hasDesignPanel)
  }

  /** whether Reset design can run on the selection */
  get canResetDesign(): boolean {
    return (
      !!this.designService &&
      this.#designed &&
      !this.masterView &&
      this.selectedElements.some((el) => !el.locked)
    )
  }

  /**
   * Change design items (the whole document, or `options.pages`) in one undo step, text
   * refitted and icons made again. False when nothing was applied.
   */
  applyDesign(items: DesignItems, options: DesignApplyOptions = {}): Promise<boolean> {
    const service = this.designService
    if (!service) return Promise.resolve(false)
    return this.#restyle((doc) => redesignDocument(doc, service, items, options, this.designDeps))
  }

  /**
   * Import a DESIGN.md (docs/spec/stylepick.md 8.1): its colour, fonts and corners in one
   * undo step. What changed, or null when nothing was applied; rejects for a file without
   * colour tokens (`code: 'no-tokens'`).
   */
  async importDesignMd(markdown: string): Promise<DesignMdReport | null> {
    const service = this.designService
    if (!service?.importDesignMd) return null
    let report: DesignMdReport | null = null
    const done = await this.#restyle(async (doc) => {
      const applied = await importDesignMdDocument(doc, service, markdown, this.designDeps)
      report = applied.report
      return applied
    })
    return done ? report : null
  }

  /** Reset design: the selected elements lose `custom` and take the recorded items. */
  resetDesign(ids: string[] = this.selection): Promise<boolean> {
    const service = this.designService
    if (!service || !this.#designed || !ids.length) return Promise.resolve(false)
    const pageIndex = this.pageIndex
    return this.#restyle((doc) =>
      resetDesignDocument(doc, pageIndex, ids, service, this.designDeps),
    )
  }

  /**
   * A design change as one undo step: everything it waits for (the engine, fonts, icons)
   * comes before the commit. When the document changed meanwhile it runs again on the new one.
   */
  async #restyle(compute: (doc: ArtboardDocument) => Promise<DesignApplied | null>) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.masterView) return false
      // an open edit session ends first, as its own undo step
      this.stopTextEdit()
      this.stopCrop()
      this.stopEditPoints()
      const before = this.doc
      const result = await compute(before)
      if (!result) return false
      if (this.masterView) return false
      if (this.doc !== before) continue
      if (this.#gestureStart) this.endGesture()
      if (!this.replaceDocument(shareUnchanged(before, result.doc))) return false
      const valid = allIds(this.page)
      this.selection = this.selection.filter((id) => valid.has(id))
      this.checkTextFit(result.refit)
      return true
    }
    return false
  }

  /** insert pages (already sized for the document) after `afterIndex` */
  insertPages(pages: Page[], afterIndex: number, opts: { replaceIndex?: number } = {}) {
    if (!pages.length || this.masterView) return
    const at = afterIndex + 1
    this.#mutate((d) => {
      d.pages.splice(at, 0, ...pages)
      if (opts.replaceIndex !== undefined) d.pages.splice(opts.replaceIndex, 1)
    })
    this.pageIndex = opts.replaceIndex !== undefined && opts.replaceIndex < at ? at - 1 : at
    this.select([])
  }

  /**
   * swap the picture inside image elements (fills placeholders and slots), re-centering the crop;
   * `picture` names a library picture the user chose (editors.md, Library pictures), marked as
   * chosen by hand, else it is the user's own; `asset`: the SVG sample (svg-asset-library.md, 13)
   */
  setImageSource(ids: string[], src: string, aspect: number, picture?: string, asset?: string) {
    this.updateElements(ids, (el) => {
      if (el.type !== 'image') return
      el.generated = el.slot = el.assetPack = undefined
      el.src = src
      el.assetId = asset
      if (picture) {
        el.picture = picture
        if (!el.custom?.includes('picture')) el.custom = [...(el.custom ?? []), 'picture']
      } else {
        delete el.picture
        delete el.pictureOrigin
      }
      el.naturalAspect = aspect
      el.cropX = el.cropY = 0.5
      el.cropScale = 1
      delete el.stretch
    })
  }

  deleteElements(ids: string[]) {
    if (!ids.length) return
    this.#mutate((d) => {
      const page = d.pages[this.pageIndex]
      for (const id of ids) {
        const hit = findContainer(page, id)
        if (hit) hit.list.splice(hit.index, 1)
      }
    })
    const gone = new Set(ids)
    this.select(this.selection.filter((id) => !gone.has(id)))
  }

  duplicateSelection() {
    const copies = this.selectedElements.map((e) => cloneElement(e, 16))
    if (copies.length) this.addElements(renameInputCopies(this.doc, copies))
  }

  reorderElements(ids: string[], op: ReorderOp) {
    this.#mutate((d) => reorderElementsIn(d.pages[this.pageIndex]!, ids, op))
  }

  groupSelection() {
    const selection = this.selection
    if (selection.length < 2) return
    const groupId = uid()
    this.#mutate((d) => void groupElements(d.pages[this.pageIndex]!, selection, groupId))
    this.selection = [groupId]
  }

  ungroupSelection() {
    let freed: string[] = []
    this.#mutate((d) => {
      freed = ungroupElements(d, d.pages[this.pageIndex]!, this.selection)
    })
    if (freed.length) this.selection = freed
  }

  /**
   * Fix positions: the selected groups with auto layout lose it, each child keeping its
   * laid-out box at every width (utils/ungroup.ts `fixPositions`), in one undo step.
   */
  fixPositionsOfSelection(ids: string[] = this.selection) {
    this.#mutate((d) => {
      for (const id of ids) fixPositions(d, d.pages[this.pageIndex]!, id)
    })
  }

  alignSelection(op: AlignOp) {
    const selection = this.selection
    if (!selection.length) return
    // only top-level elements align (children move with groups); one aligns to the page
    this.#mutate((d) => alignElements(d, d.pages[this.pageIndex]!, selection, op))
  }

  distributeSelection(axis: 'h' | 'v') {
    const selection = this.selection
    if (selection.length < 3) return
    this.#mutate((d) => distributeElements(d.pages[this.pageIndex]!, selection, axis))
  }

  // ───────────────────────── clipboard

  copySelection() {
    clipboard = this.selectedElements.map((e) => JSON.parse(JSON.stringify(e)))
    pasteCount = 0
  }

  cutSelection() {
    this.copySelection()
    this.deleteElements(this.selection)
  }

  /** returns false when the internal clipboard is empty */
  paste(): boolean {
    if (!clipboard.length) return false
    pasteCount++
    const copies = clipboard.map((e) => cloneElement(e, 16 * pasteCount))
    this.addElements(renameInputCopies(this.doc, copies))
    return true
  }

  // ───────────────────────── pages

  setPageIndex(i: number) {
    this.pageIndex = clamp(i, 0, this.doc.pages.length - 1)
    this.pageRange = []
    this.select([])
  }

  /**
   * Slides chosen together in the rail (Shift- and Ctrl/⌘-click, Ctrl/⌘+A), by page id;
   * empty when only the current slide is chosen.
   */
  pageRange = $state.raw<string[]>([])

  /** the chosen slides' indexes in order: the range, else the current slide */
  get chosenPages(): number[] {
    const ids = new Set(this.pageRange)
    const picked = this.doc.pages.flatMap((p, i) => (ids.has(p.id) ? [i] : []))
    return picked.length ? picked : [this.pageIndex]
  }

  /** choose slides in the rail: Shift extends from the current one, Ctrl/⌘ toggles one */
  choosePage(i: number, how: 'only' | 'extend' | 'toggle' = 'only') {
    const pages = this.doc.pages
    if (how === 'only' || !pages[i]) return this.setPageIndex(i)
    if (how === 'extend') {
      const [a, b] = [Math.min(this.pageIndex, i), Math.max(this.pageIndex, i)]
      const anchor = this.pageIndex
      this.pageRange = pages.slice(a, b + 1).map((p) => p.id)
      // the slide clicked is shown; the range keeps its anchor
      this.pageIndex = i
      if (!this.pageRange.length) this.pageIndex = anchor
    } else {
      const now = new Set(this.chosenPages.map((k) => pages[k]!.id))
      const id = pages[i]!.id
      if (now.has(id) && now.size > 1) now.delete(id)
      else now.add(id)
      this.pageRange = pages.filter((p) => now.has(p.id)).map((p) => p.id)
      if (now.has(id)) this.pageIndex = i
      else this.pageIndex = pages.findIndex((p) => now.has(p.id))
    }
    this.select([])
  }

  /** Ctrl/⌘+A in the rail: every slide */
  chooseAllPages() {
    this.pageRange = this.doc.pages.map((p) => p.id)
  }

  /** add a page after `afterIndex`; a deck's new slide takes a layout's placeholders */
  addPage(afterIndex = this.pageIndex, layout?: SlideLayout) {
    // Slide Master view: the pages are the master and its layouts, which stay as they are
    if (this.masterView) return
    const at = afterIndex + 1
    const { background, height } = this.page
    this.#mutate((d) => {
      const page = createPage(typeof background === 'string' ? background : '#ffffff')
      // pages of a long web page stay long
      if (height !== undefined) page.height = height
      if (layout) {
        // the layout's background graphics below its placeholders, as on an imported slide
        page.elements = [...(masterGraphicsFor(d, layout.id) ?? []), ...layoutElements(layout)]
        page.layout = layout.id
      }
      d.pages.splice(at, 0, page)
    })
    this.pageIndex = at
    this.selection = []
  }

  /** Change Layout on the current page: placeholders move by role, the rest stays */
  applyPageLayout(layout: SlideLayout) {
    const at = this.pageIndex
    this.#mutate((d) => {
      const page = d.pages[at]!
      // the new layout's background graphics replace the old one's (hidden stay hidden)
      const copies = masterGraphicsFor(d, layout.id)
      applyLayout(page, layout)
      if (!copies) return
      const hidden = page.elements.some((el) => el.master && el.hidden)
      page.elements = [
        ...copies.map((el) => (hidden ? { ...el, hidden: true } : el)),
        ...page.elements.filter((el) => !el.master),
      ]
    })
  }

  // ───────────────────────── comments

  /** post a comment on the current page (at the selection's corner, else staggered) */
  addComment(author: string, text: string) {
    const sel = this.selectedElements[0]
    const n = this.page?.comments?.length ?? 0
    const at = sel
      ? { x: sel.x + sel.width, y: sel.y }
      : { x: 20 + (n % 8) * 24, y: 20 + (n % 8) * 24 }
    this.#mutate((d) => {
      const page = d.pages[this.pageIndex]!
      page.comments = [
        ...(page.comments ?? []),
        { id: uid(), author, text, at: new Date().toISOString(), ...at },
      ]
    })
  }
  deleteComment(id: string) {
    this.#mutate((d) => {
      const page = d.pages[this.pageIndex]!
      const rest = (page.comments ?? []).filter((c) => c.id !== id)
      if (rest.length) page.comments = rest
      else delete page.comments
    })
  }

  // ───────────────────────── sections

  /** Add Section before the current slide; returns its id */
  addSection(name: string): string {
    let id = ''
    this.#mutate((d) => (id = addSectionTo(d, this.pageIndex, name).id))
    return id
  }
  renameSection(id: string, name: string) {
    this.#mutate((d) => {
      const s = d.sections?.find((x) => x.id === id)
      if (s && name.trim()) s.name = name.trim()
    })
  }
  removeSection(id: string, withSlides = false) {
    if (this.masterView) return
    this.#mutate((d) => removeSectionFrom(d, id, withSlides))
    this.pageIndex = clamp(this.pageIndex, 0, this.doc.pages.length - 1)
    this.pageRange = []
  }
  removeAllSections() {
    this.#mutate((d) => {
      delete d.sections
    })
  }
  moveSection(id: string, by: -1 | 1) {
    if (this.masterView) return
    const current = this.page?.id
    this.#mutate((d) => moveSectionIn(d, id, by))
    this.pageIndex = Math.max(
      0,
      this.doc.pages.findIndex((p) => p.id === current),
    )
  }
  /** fold or unfold one section (`id`) or every section in the rail */
  collapseSections(collapsed: boolean, id?: string) {
    this.#mutate(
      (d) => {
        for (const s of d.sections ?? [])
          if (!id || s.id === id) s.collapsed = collapsed || undefined
      },
      { noHistory: true },
    )
  }

  /** Rehearse Timings kept: each page's time (ms), by page id; one undo step */
  setPageTimings(times: Map<string, number>) {
    this.#mutate((d) => {
      for (const page of d.pages) {
        const ms = times.get(page.id)
        if (ms !== undefined) page.advanceAfter = ms
      }
    })
  }

  /** Reset Slide: the placeholders of slide `i` back to its layout's */
  resetSlide(i = this.pageIndex) {
    const page = this.doc.pages[i]
    const layout = layoutsOf(this.doc).find((l) => l.id === page?.layout)
    if (!page || !layout) return false
    this.#mutate((d) => resetPage(d.pages[i]!, layout))
    return true
  }

  /** Copy slide `i`, or the chosen slides (PowerPoint's slide-rail Copy) */
  copyPage(i?: number) {
    const pages = (i === undefined ? this.chosenPages : [i]).map((k) => this.doc.pages[k]!)
    if (!pages.length) return
    copySlides({
      pages,
      width: this.doc.width,
      height: this.doc.height,
      deck: this.doc.id,
      layouts: layoutsOf(this.doc).map(({ id, name }) => ({ id, name })),
    })
  }

  /** delete the chosen slides (one undo step); the deck keeps at least one */
  deletePages(indexes = this.chosenPages) {
    if (this.masterView) return
    const gone = new Set(indexes.flatMap((k) => this.doc.pages[k]?.id ?? []))
    if (gone.size >= this.doc.pages.length) return
    this.#mutate((d) => {
      keepSections(d, gone)
      d.pages = d.pages.filter((p) => !gone.has(p.id))
      dropFromShows(d, gone)
    })
    this.pageIndex = clamp(Math.min(...indexes), 0, this.doc.pages.length - 1)
    this.pageRange = []
    this.selection = []
  }

  /** Duplicate the chosen slides, each right after the last of them */
  duplicatePages(indexes = this.chosenPages) {
    if (this.masterView) return
    const last = Math.max(...indexes)
    this.#mutate((d) => {
      const copies = indexes.map((k) => clonePageWithNewIds(d.pages[k]!))
      d.pages.splice(last + 1, 0, ...copies)
    })
    this.pageIndex = last + 1
    this.pageRange = []
    this.selection = []
  }

  /** Hide or show the chosen slides */
  setPagesHidden(hidden: boolean, indexes = this.chosenPages) {
    this.#mutate((d) => {
      for (const k of indexes) {
        const page = d.pages[k]
        if (!page) continue
        if (hidden) page.hidden = true
        else delete page.hidden
      }
    })
  }

  /** Paste copied slides after `i`, scaled from their deck's size (Keep Source Formatting) */
  /**
   * Paste the copied slides after slide `i`. PowerPoint's paste options: `theme` (Use
   * Destination Theme, the default) gives them the background of slide `i` and the master
   * graphics of their layout here (else of slide `i`); `source` (Keep Source Formatting)
   * keeps their own.
   */
  pastePages(i = this.pageIndex, mode: 'theme' | 'source' = 'theme'): boolean {
    const slides = copiedSlides()
    if (!slides?.pages.length || this.masterView) return false
    const to = { width: this.doc.width, height: this.doc.height }
    this.#mutate((d) => {
      const here = d.pages[i] ?? d.pages[0]!
      const pages = slides.pages.map((p) => {
        const copy = clonePageWithNewIds(p)
        resizePageContent(copy, slides, to)
        if (mode === 'theme') {
          // (JSON: the destination slide is a draft, which structuredClone refuses)
          copy.background = JSON.parse(JSON.stringify(here.background)) as Page['background']
          if (here.backgroundImage)
            copy.backgroundImage = JSON.parse(JSON.stringify(here.backgroundImage)) as NonNullable<
              Page['backgroundImage']
            >
          else delete copy.backgroundImage
        }
        const layout = pastedLayout(copy.layout, slides, d, mode)
        if (layout) copy.layout = layout
        else delete copy.layout
        // the background graphics of its layout here, else those of slide `i`
        if (mode === 'theme')
          copy.elements = [
            ...((layout ? masterGraphicsFor(d, layout) : undefined) ??
              here.elements.filter((e) => e.master).map((e) => cloneElement(e))),
            ...copy.elements.filter((e) => !e.master),
          ]
        return copy
      })
      d.pages.splice(i + 1, 0, ...pages)
    })
    this.pageIndex = i + 1
    this.selection = []
    return true
  }

  duplicatePage(i: number) {
    this.duplicatePages([i])
  }

  deletePage(i: number) {
    this.deletePages([i])
  }

  movePage(from: number, to: number) {
    const n = this.doc.pages.length
    if (from === to || from < 0 || to < 0 || from >= n || to >= n || this.masterView) return
    this.#mutate((d) => movePageIn(d, from, to))
    this.pageIndex = to
  }

  /**
   * Move the pages at `indexes` together, in their order, to `slot` (0 before the first
   * page): one undo step; the chosen pages and the page on show stay the same pages.
   * False when that changes nothing.
   */
  movePages(indexes: number[], slot: number): boolean {
    if (this.masterView) return false
    const shown = this.doc.pages[this.pageIndex]?.id
    const before = this.doc
    this.#mutate((d) => void movePagesIn(d, indexes, slot))
    if (this.doc === before) return false
    this.pageIndex = Math.max(
      0,
      this.doc.pages.findIndex((p) => p.id === shown),
    )
    return true
  }

  /** a slide's speaker notes; empty notes are removed */
  setPageNotes(text: string, index = this.pageIndex) {
    this.#mutate((d) => {
      const page = d.pages[index]
      if (!page) return
      if (text) page.notes = text
      else delete page.notes
    })
  }

  /** a hidden slide is skipped when presenting (schema 3) */
  setPageHidden(index: number, hidden: boolean) {
    this.setPagesHidden(hidden, [index])
  }

  setPageBackground(fill: Fill, opts?: UpdateOpts) {
    this.#mutate((d) => setBackgroundFill(d.pages[this.pageIndex]!, fill), opts)
  }

  /** the page's background picture, or none (Format Background) */
  setPageBackgroundImage(image: BackgroundImage | undefined, opts?: UpdateOpts) {
    this.#mutate((d) => setBackgroundPicture(d.pages[this.pageIndex]!, image), opts)
  }

  /** Hide background graphics: the shapes a PowerPoint master or layout drew */
  setBackgroundGraphicsHidden(hidden: boolean) {
    this.#mutate((d) => hideBackgroundGraphics(d.pages[this.pageIndex]!, hidden))
  }

  /** The page's background music, replacing any it had, as one undo step (Background music) */
  setBackgroundMusic(music: MediaElement) {
    this.#mutate((d) => {
      const page = d.pages[this.pageIndex]!
      page.elements = withBackgroundMusic(page.elements, music)
    })
    this.selection = [music.id]
  }

  /** Reset background: white, no picture, background graphics shown */
  resetPageBackground() {
    this.#mutate((d) => resetBackground(d.pages[this.pageIndex]!))
  }

  /** Apply to all: every page gets this page's background, picture and graphics setting */
  applyBackgroundToAll() {
    this.#mutate((d) => {
      const from = d.pages[this.pageIndex]!
      for (const page of d.pages) copyBackground(from, page)
    })
  }

  /** explicit z-order (topmost last) of the page's top level, or of group `parentId`'s
   *  children, for the layers panel */
  setElementOrder(ids: string[], parentId?: string) {
    const page = this.doc.pages[this.pageIndex]
    if (parentId && findElement(page, parentId)?.type !== 'group') return
    this.#mutate((d) => {
      const page = d.pages[this.pageIndex]
      const parent = parentId ? (findElement(page, parentId) as GroupElement) : null
      const list = parent ? parent.children : page.elements
      const byId = new Map(list.map((e) => [e.id, e]))
      const next: CanvasElement[] = []
      for (const id of ids) {
        const el = byId.get(id)
        if (el) {
          next.push(el)
          byId.delete(id)
        }
      }
      // anything missing from ids keeps its place at the bottom
      if (parent) parent.children = [...byId.values(), ...next]
      else page.elements = [...byId.values(), ...next]
    })
  }

  // ───────────────────────── viewport

  setViewport(zoom: number, pan: { x: number; y: number }) {
    this.#pendingFit = null
    this.zoom = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
    this.pan = pan
  }

  /**
   * Fit the page to the viewport. 'auto' (a page or document coming up): all of it, but a
   * long web page fits its width, from the top; 'page' (Fit width & height): all of it;
   * 'width': its width, from the top. Slides come up as 'page'. `shown` is the size drawn on
   * the canvas when it is not the stored page's (a preview width). A canvas with no size yet
   * (a restored tab mounting hidden) keeps the fit pending: it counts as fitted, so the
   * first resize that gives it a size fits it.
   */
  fit(
    mode: FitMode = 'auto',
    shown = { width: this.doc.width, height: pageHeight(this.doc, this.page) },
  ) {
    if (mode === 'auto' && resolveKind(this.doc) === 'deck') mode = 'page'
    const { width: vw, height: vh } = this.viewportSize
    if (!vw || !vh) {
      this.#pendingFit = mode
      return
    }
    this.#pendingFit = null
    const { width, height } = shown
    // a video's frame above its timeline always shows whole, as large as the preview
    // stage draws it (docs/spec/video.md, 3)
    const video = isVideo(this.doc)
    const m = video ? VIDEO_FIT_MARGIN : FIT_MARGIN
    const long =
      mode === 'width' ||
      (mode === 'auto' && !video && height / width > ((vh - m * 2) / (vw - m * 2)) * 1.6)
    const z = clamp(
      long
        ? (vw - m * 2) / width
        : video
          ? Math.min((vw - m * 2) / width, (vh - m * 2) / height)
          : fitAllZoom(vw, vh, width, height),
      0.05,
      2,
    )
    this.zoom = z
    this.pan = { x: (vw - width * z) / 2, y: long ? m : (vh - height * z) / 2 }
    this.#fitted = { zoom: z, ...this.pan, mode }
  }

  /** the zoom and pan the last fit gave */
  #fitted: { zoom: number; x: number; y: number; mode: FitMode } | null = null

  /**
   * Another slide comes up (a deck keeps one view for all its slides, like PowerPoint): a
   * fitted canvas fits it the same way; else the zoom stays and the slide is centred, or
   * shown from its top left (less the fit margin) on an axis where it is larger than the
   * canvas. No pan is remembered per slide.
   */
  showPage() {
    if (this.isFitted()) return this.fit(this.fitMode)
    const { width: vw, height: vh } = this.viewportSize
    if (!vw || !vh) return
    const place = (view: number, size: number) =>
      size * this.zoom <= view - FIT_MARGIN * 2 ? (view - size * this.zoom) / 2 : FIT_MARGIN
    this.pan = {
      x: place(vw, this.doc.width),
      y: place(vh, pageHeight(this.doc, this.page)),
    }
  }

  /** a fit asked for while the canvas had no size, done when it gets one */
  #pendingFit: FitMode | null = null

  /** the kind of the last fit, which a canvas that is still fitted keeps as it resizes */
  get fitMode(): FitMode {
    return this.#pendingFit ?? this.#fitted?.mode ?? 'auto'
  }

  /** whether the canvas still shows the last fit: nothing has zoomed, scrolled or panned it */
  isFitted(): boolean {
    if (this.#pendingFit) return true
    const f = this.#fitted
    const near = (a: number, b: number) => Math.abs(a - b) < 0.5
    return !!f && f.zoom === this.zoom && near(f.x, this.pan.x) && near(f.y, this.pan.y)
  }

  /** zoom by `factor` about a viewport point (default: its center) */
  zoomBy(factor: number, at?: { x: number; y: number }) {
    this.zoomTo(this.zoom * factor, at)
  }

  /** zoom to `zoom` (clamped) about a viewport point (default: its center) */
  zoomTo(zoom: number, at = { x: this.viewportSize.width / 2, y: this.viewportSize.height / 2 }) {
    const nz = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
    const k = nz / this.zoom
    this.setViewport(nz, { x: at.x - (at.x - this.pan.x) * k, y: at.y - (at.y - this.pan.y) * k })
  }

  // ───────────────────────── modes

  /** text edit session = one undo step; empty text deletes the element, except a
   *  placeholder, which shows its prompt again */
  startTextEdit(id: string) {
    // a calculated result's text is its formula's value, never typed
    if (isResult(findElement(this.page, id))) return
    this.beginGesture()
    // a table cell edits inside its table, which stays the selection
    const cell = parseCellId(id)
    this.selection = [cell ? cell.tableId : id]
    if (cell) this.tableCell = cell
    this.croppingId = null
    this.textSelection = null
    this.editingTextId = id
    this.#clearTextHistory()
  }

  stopTextEdit() {
    const id = this.editingTextId
    if (!id) return
    this.editingTextId = null
    this.textSelection = null
    this.#clearTextHistory()
    const el = findElement(this.page, id)
    this.endGesture()
    if (el?.type === 'text' && !el.placeholder && !el.text.trim()) this.deleteElements([id])
  }

  startCrop(id: string) {
    this.beginGesture()
    this.selection = [id]
    this.editingTextId = null
    this.croppingId = id
  }

  stopCrop(cancel = false /* back as it was when cropping began, no undo step */) {
    if (!this.croppingId) return
    this.croppingId = null
    if (cancel && this.#gestureStart) this.doc = this.#gestureStart
    this.endGesture()
  }

  /** Edit Points: the shape's outline becomes its own path of absolute commands */
  startEditPoints(id: string) {
    const el = findElement(this.page, id)
    if (el?.type !== 'shape') return
    this.beginGesture()
    this.selection = [id]
    this.editingTextId = null
    this.croppingId = null
    this.pointsId = id
    this.updateElements([id], (e) => {
      if (e.type === 'shape') e.path = commandsPath(absoluteCommands(shapeGeometry(e).d))
    })
  }

  /** move one vertex of the shape's path (page px are the caller's business: viewBox units) */
  moveShapeVertex(id: string, index: number, x: number, y: number) {
    this.updateElements(
      [id],
      (e) => {
        if (e.type === 'shape' && e.path)
          e.path = commandsPath(moveVertex(absoluteCommands(e.path), index, x, y))
      },
      { transient: true },
    )
  }

  // ───────────────────────── ruler guides (docs/spec/editors.md, Slides rail and views)

  /** Guides shown in a deck without any: PowerPoint's vertical and horizontal centre */
  showGuides() {
    if (this.doc.guides?.length) return
    this.#mutate((d) => {
      d.guides = [
        { orient: 'v', pos: d.width / 2 },
        { orient: 'h', pos: d.height / 2 },
      ]
    })
  }

  /** Add Vertical or Horizontal Guide: one more, at the centre */
  addGuide(orient: 'v' | 'h') {
    this.#mutate((d) => {
      ;(d.guides ??= []).push({ orient, pos: orient === 'v' ? d.width / 2 : d.height / 2 })
    })
  }

  /** a guide on its way (inside a drag gesture) */
  moveGuide(i: number, pos: number) {
    this.#mutate(
      (d) => {
        const g = d.guides?.[i]
        if (g) g.pos = Math.round(pos * 4) / 4
      },
      { transient: true },
    )
  }

  /** a guide let go: where it is, or gone when it left the slide */
  dropGuide(i: number, pos: number) {
    this.#mutate((d) => {
      const g = d.guides?.[i]
      if (!g) return
      const size = g.orient === 'v' ? d.width : pageHeight(d, d.pages[this.pageIndex]!)
      if (pos < 0 || pos > size) d.guides!.splice(i, 1)
      else g.pos = Math.round(pos * 4) / 4
    })
  }

  stopEditPoints() {
    if (!this.pointsId) return
    this.pointsId = null
    this.endGesture()
  }
}

/** deleted slides drop out of every custom show */
function dropFromShows(d: ArtboardDocument, gone: Set<string | undefined>) {
  for (const show of d.customShows ?? []) show.pages = show.pages.filter((id) => !gone.has(id))
}

/**
 * The layout of this deck a pasted slide is on. Layout ids belong to their deck (an
 * imported deck's are its part paths, which unrelated decks share): in its own deck a
 * slide keeps its layout; from another deck, Paste puts it on this deck's layout of the
 * same name, and Keep Source Formatting on none, as nothing here is its layout.
 */
function pastedLayout(
  id: string | undefined,
  from: CopiedSlides,
  d: ArtboardDocument,
  mode: 'theme' | 'source',
): string | undefined {
  const ours = layoutsOf(d)
  if (from.deck === d.id) return ours.some((l) => l.id === id) ? id : undefined
  if (mode === 'source') return undefined
  const name = from.layouts?.find((l) => l.id === id)?.name
  if (name === undefined) return undefined
  const named = ours.filter((l) => l.name === name)
  return (named.find((l) => l.id === id) ?? named[0])?.id
}

export const editor = new EditorStore()
