// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { editor, findElement, type FitMode } from '../store/editorStore.svelte'
import type { CanvasElement, DocKind, TextElement } from '../types'
import { layoutsOf, nextLayout } from '../layouts/layouts'
import { parseCellId } from '../utils/table'
import { shapeById } from '../data/shapes'
import { t } from '../i18n'
import { clamp, elementAabb, unionRects } from '../utils/geometry'
import { errorToast, toast } from './overlays.svelte'
import { pickPicture } from './picture'
import { designScaleOf, pageHeight } from '../utils/pages'
import { ui } from './uiState.svelte'
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { beginPresenter, dropPresenter } from './show/presenter-launch'
import { keepInk } from './show/keep-ink'
import { lazyParts } from './lazy-parts'
import { preview } from './responsive/preview.svelte'
import { isVideo, videoFull } from '../video/model'
import { resolveKind } from '../export/html/kind'
import { shapeTextOf, wrapShapeText } from '../utils/shape-text'
import { luminance } from '../utils/color'
import { createText } from '../utils/factory'
import { fitTextColour } from '../form/colours'

/**
 * User-level actions shared by the toolbar, keyboard shortcuts, the context
 * menu and the command palette, so each behaves identically everywhere.
 */

const CASCADE = 24

/** Size factor for defaults (type size, shape size) relative to a 1080px design */
export function designScale(): number {
  return designScaleOf(editor.doc)
}

/**
 * A new text's size: `design` px on a 1080 px page, or `video` px in a video (read on a
 * phone: docs/spec/video.md, 1, Text sizes), both scaled with the page's short side.
 */
export function textSize(design: number, video: number): number {
  return Math.round((isVideo(editor.doc) ? video : design) * designScale())
}

/**
 * A new text box's width: `design` px on a 1080 px page, never past 0.7 of the page; in a
 * video 0.8 of the frame, so its larger text keeps whole words (docs/spec/video.md, 1, Text sizes).
 */
export function textBoxWidth(design: number): number {
  const { doc } = editor
  if (isVideo(doc)) return Math.round(doc.width * 0.8)
  return Math.round(Math.min(design * designScale(), doc.width * 0.7))
}

/** A new shape's side: a third of a 1080 px page's height, never past the page. */
export function shapeSize(): number {
  const { doc } = editor
  return Math.round(Math.min(300 * designScale(), doc.width * 0.4, doc.height * 0.8))
}

/** A new picture's width: a third of a 1080 px page, at most 60 % of it. */
export function pictureWidth(): number {
  return Math.round(Math.min(480 * designScale(), editor.doc.width * 0.6))
}

/** Center of the part of the page currently visible on screen (page coords). */
export function visibleCenter(): { x: number; y: number } {
  const { doc, page, zoom, pan, viewportSize } = editor
  const height = pageHeight(doc, page)
  if (!viewportSize.width || !zoom) return { x: doc.width / 2, y: height / 2 }
  const x0 = clamp(-pan.x / zoom, 0, doc.width)
  const y0 = clamp(-pan.y / zoom, 0, height)
  const x1 = clamp((viewportSize.width - pan.x) / zoom, 0, doc.width)
  const y1 = clamp((viewportSize.height - pan.y) / zoom, 0, height)
  if (x1 - x0 < 1 || y1 - y0 < 1) return { x: doc.width / 2, y: height / 2 }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
}

/** The page an insertion that takes time is started on, and what is seen of it then
 * (docs/spec/quality.md, Late results) */
export const startedHere = () => ({ page: editor.page.id, center: visibleCenter() })
export type Started = ReturnType<typeof startedHere>

/**
 * Position freshly created elements (as a unit) on the visible part of the
 * page, stepping diagonally until they no longer land exactly on top of an
 * element that is already there — repeated inserts cascade instead of stacking.
 */
function placeNew<T extends CanvasElement>(els: T[], from?: Started): T[] {
  // A light field already fills its page, even when the view is zoomed or another field is there.
  if (!els.length || (els.length === 1 && els[0].type === 'lightfield')) return els
  const box = unionRects(els.map(elementAabb))
  const page = from ? editor.doc.pages[editor.landing(from.page)]! : editor.page
  let c = from && page !== editor.page ? from.center : visibleCenter()
  const { width } = editor.doc
  const height = pageHeight(editor.doc, page)
  // the page was made smaller since
  if (c.x > width || c.y > height) c = { x: width / 2, y: height / 2 }
  let dx = c.x - (box.x + box.width / 2)
  let dy = c.y - (box.y + box.height / 2)
  const taken = page.elements.map(elementAabb)
  for (let i = 0; i < 30; i++) {
    const x = box.x + dx
    const y = box.y + dy
    if (!taken.some((r) => Math.abs(r.x - x) < 2 && Math.abs(r.y - y) < 2)) break
    dx += CASCADE * designScale()
    dy += CASCADE * designScale()
  }
  for (const el of els) {
    el.x = Math.round(el.x + dx)
    el.y = Math.round(el.y + dy)
  }
  return els
}

/** a new shape in the document's default look (Set as Default Shape) */
export function withDefaultShape<T extends CanvasElement>(el: T): T {
  const look = editor.doc.defaultShape
  if (el.type !== 'shape' || !look) return el
  // a line-like preset (brackets, arcs) keeps its outline look: no fill
  const line = shapeById(el.shapeId).outline
  return { ...el, ...structuredClone(look), ...(line ? { fill: el.fill } : {}) }
}

/** Add elements at a sensible spot; text can open straight into editing. */
export function insertElements(
  els: CanvasElement[],
  { edit, from }: { edit?: boolean; from?: Started } = {},
) {
  const pageId = from?.page ?? editor.page.id
  const page = editor.doc.pages[editor.landing(pageId)]!
  const placed = placeNew(els.map(withDefaultShape), from)
  editor.addLate(
    placed.map((el) => fitTextColour(editor.doc, page, el)),
    pageId,
  )
  if (edit && els.length === 1 && els[0].type === 'text') editor.startTextEdit(els[0].id)
}

/** The toast of the change just made, with an Undo that only ever takes back that change. */
export function toastWithUndo(message: string, duration?: number) {
  const target = editor.undoTarget
  toast(message, {
    action: { label: t('Undo'), onClick: () => editor.undo() },
    stale: () => editor.undoTarget !== target,
    ...(duration ? { duration } : {}),
  })
}

/** whether every element of `ids` is locked; says so, as nothing is deleted or cut then */
export function saysLocked(ids: string[]): boolean {
  if (!ids.length || editor.unlocked(ids).length) return false
  toast(t('Locked — unlock to edit'))
  return true
}

/** Delete with an "Undo" affordance in the toast. */
export function deleteWithUndo(ids: string[]) {
  if (saysLocked(ids)) return
  const count = editor.unlocked(ids).filter((id) => findElement(editor.page, id)).length
  if (!count) return
  editor.deleteElements(ids)
  toastWithUndo(count === 1 ? t('Element deleted') : t('{count} elements deleted', { count }))
}

export function copyStyleAction() {
  if (editor.copyStyle()) toast(t('Style copied — select elements and paste style'))
}

export function pasteStyleAction() {
  if (!editor.copiedStyle) {
    toast(t('Copy a style first'))
    return
  }
  editor.pasteStyle()
}

/** Reset design (docs/spec/editors.md, Changing design items): one undo step */
export function resetDesignAction() {
  editor.resetDesign().catch((error) => errorToast(t('The design could not be changed.'), error))
}

export function deletePageWithUndo(index: number) {
  if (editor.doc.pages.length <= 1) return
  const scene = isVideo(editor.doc)
  editor.deletePage(index)
  toastWithUndo(scene ? t('Scene deleted') : t('Page deleted'))
}

/** Format Background from a menu: the page toolbar's own popover (nothing selected) */
export function clickFormatBackground() {
  document.querySelector<HTMLElement>('[data-format-background]')?.click()
}

/** Change Background Picture: a picture file, filling the page it was chosen for (Fill) */
export function pickBackgroundPicture() {
  const { id } = editor.page
  pickPicture((src) => {
    const at = editor.landing(id)
    const image = editor.doc.pages[at]!.backgroundImage
    const transparency = image?.transparency ? { transparency: image.transparency } : {}
    editor.setPageBackgroundImage({ src, mode: 'fill', ...transparency }, at)
  })
}

/**
 * PowerPoint for Windows' Ctrl+Enter: start typing in the slide's next placeholder (top
 * to bottom, then left to right) after `from` (the edited or selected box); from the
 * last one, a new slide with the same layout. From another box, or none, the first
 * placeholder. False when the slide has none, or in a table cell, so the key is left alone.
 */
export function nextPlaceholder(
  from = editor.editingTextId ?? (editor.selection.length === 1 ? editor.selection[0] : null),
): boolean {
  // a table cell keeps Ctrl+Enter to itself
  if (editor.masterView || (from && parseCellId(from))) return false
  const holders = editor.page.elements
    .filter((e): e is TextElement => e.type === 'text' && !!e.placeholder && !e.locked)
    .sort((a, b) => a.y - b.y || a.x - b.x)
  if (!holders.length) return false
  const at = holders.findIndex((e) => e.id === from)
  editor.stopTextEdit()
  let next: TextElement | undefined = holders[at + 1]
  if (!next) {
    // the layout New Slide gives: the slide's own, Title and Content after a title slide
    editor.addPage(editor.pageIndex, nextLayout(layoutsOf(editor.doc), editor.page.layout))
    next = editor.page.elements.find((e): e is TextElement => e.type === 'text' && !!e.placeholder)
    if (!next) return true
  }
  editor.select([next.id])
  editor.startTextEdit(next.id)
  return true
}

/**
 * Fit width, Fit viewport or Fit page (the status bar, Ctrl/⌘+0, the command palette). At a
 * Website & App preview width the canvas shows the preview: its width and its laid-out
 * page. Fit viewport fits the width switch's screen: the preview's width × its frame's
 * height (the design height without a frame); a design without one fits its page.
 */
export function fitCanvas(mode: FitMode): void {
  if (mode === 'viewport' && preview.offered)
    return editor.fit(mode, {
      width: preview.width,
      height: preview.height ?? preview.designHeight,
    })
  if (!preview.active) return editor.fit(mode)
  const height = preview.layout?.height ?? pageHeight(editor.doc, editor.page)
  editor.fit(mode, { width: preview.width, height })
}

/** the fit each kind comes up with (docs/spec/editors/design-editing.md, The fit a document
 * comes up with) */
const OPENING_FIT: Record<DocKind, FitMode> = {
  design: 'page',
  deck: 'page',
  video: 'page',
  site: 'viewport',
  app: 'viewport',
}

/** the kind's fit (OPENING_FIT) */
export function fitOnOpen(): void {
  fitCanvas(OPENING_FIT[resolveKind(editor.doc)])
}

/** the key of the canvas's last fit: `editor.opened`, the page shown, the page size */
let shown = { opened: -1, page: '', size: '' }

/**
 * The canvas shows `page` of a document `size` (width × height) after `editor.opened` whole
 * documents. Derived, whatever caused the change (docs/spec/editors/design-editing.md, When):
 * a whole document that came in drops the old preview size and comes up with its kind's
 * fit; so does another page size (Resize, undone or redone too, an AI run undone) and
 * another page of a design, a website or an app, at a preview width as well; another slide
 * of the same size keeps the deck's view (editor.showPage). The same key again (the canvas
 * mounted anew: Slide Sorter or Outline back to Normal, an edit, an undo) keeps the view.
 */
export function comeUp(page: string, size: string): void {
  const sameDoc = shown.opened === editor.opened
  if (sameDoc && shown.page === page && shown.size === size) return
  const anotherSlide = sameDoc && shown.size === size
  shown = { opened: editor.opened, page, size }
  if (!sameDoc) preview.reset()
  if (anotherSlide && resolveKind(editor.doc) === 'deck') editor.showPage()
  else fitOnOpen()
}

/** Slide Show › From Beginning or From Current Slide (the menu, F5, Shift+F5, ⌘Return…). */
export function startShow(from: 'beginning' | 'current'): void {
  if (from === 'beginning') editor.setPageIndex(0)
  ui.presenting = true
}

/**
 * A show starts (Present, presenter view): the editor's focused field (the speaker notes, a
 * text being edited) lets the keys go and the show's page takes them, so they move the show
 * and never type into the document under it (docs/spec/editors/presentation.md, Presenter view).
 */
export function focusShow(root: HTMLElement | undefined): void {
  editor.stopTextEdit()
  const active = document.activeElement
  if (active instanceof HTMLElement && active !== root && isEditableTarget(active)) active.blur()
  root?.focus({ preventScroll: true })
}

/**
 * A show's page goes full screen. A show ended before the browser was ready finds no full screen
 * to leave, and the one that comes after it would cover the editor: that one is left at once.
 */
export function showFullScreen(root: HTMLElement): void {
  void root.requestFullscreen?.()?.then(leaveEndedShow, () => undefined)
}
export function leaveEndedShow(): void {
  if (!ui.presenting && !ui.presenter && document.fullscreenElement)
    void document.exitFullscreen?.()?.catch(() => undefined)
}

/**
 * Presenter view (the Present menu, Alt+F5; docs/spec/editors/presentation.md, Presenter
 * view): the gesture opens the presenter window before the view's code loads; the page goes
 * full screen on its next click. Code that fails to load switches the view off again.
 */
export function startPresenter(): void {
  beginPresenter()
  ui.presenter = true
  lazyParts.presenter.load().catch(() => {
    ui.presenter = false
    ui.customShow = null
    dropPresenter()
    void keepInk(ui.showInk)
    ui.showInk = {}
    // Alt+F5 from Present handed its full screen over: the editor never stays full screen
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
  })
}

/**
 * Enter, F2 or a double-click on a shape (docs/spec/editors/design-editing.md, Typing in a
 * shape): edits the text of a shape that has one, else groups a new centred text box with
 * the shape and edits it (left empty, the edit takes it off again). False for anything else.
 */
export function typeInShape(id: string): boolean {
  const had = shapeTextOf(editor.page, id)
  if (had) {
    editor.startTextEdit(had.id)
    return true
  }
  const shape = findElement(editor.page, id)
  if (shape?.type !== 'shape' || shape.locked || shape.ink) return false
  const k = designScale()
  const fill = typeof shape.fill === 'string' ? shape.fill : ''
  const text = createText({
    text: '',
    fontSize: textSize(36, 72),
    align: 'center',
    verticalAlign: 'middle',
    autoHeight: false,
    insets: {
      l: Math.round(14 * k),
      t: Math.round(7 * k),
      r: Math.round(14 * k),
      b: Math.round(7 * k),
    },
    // light type on a dark fill, dark type on a light, clear or gradient one
    color: /^(#|rgb|hsl)/.test(fill) && luminance(fill) < 0.55 ? '#ffffff' : '#1f232d',
  })
  // one step with the typing: the group and the text come in the edit's own gesture
  editor.beginGesture()
  editor.mapDocument((d) => void wrapShapeText(d.pages[editor.pageIndex]!, id, text))
  editor.startTextEdit(text.id)
  return true
}

/**
 * New page after page `after` (the rail's button, the canvas menu, Ctrl/⌘+M, Enter on a
 * thumbnail): a deck's slide takes the layout New Slide gives, a video's scene keeps the
 * video within 30 minutes.
 */
export function newPageAfter(after = editor.pageIndex): void {
  if (resolveKind(editor.doc) !== 'deck') return void addScene(after)
  editor.addPage(after, nextLayout(layoutsOf(editor.doc), editor.doc.pages[after]?.layout))
}

/**
 * Add a page after `after`; in a video, a scene, unless the video is already 30 minutes
 * long (docs/spec/video.md, 3), which a plain toast says. False when nothing was added.
 */
export function addScene(after = editor.pageIndex): boolean {
  if (videoFull(editor.doc)) {
    toast(t('A video is at most 30 minutes long.'))
    return false
  }
  editor.addPage(after)
  return true
}
