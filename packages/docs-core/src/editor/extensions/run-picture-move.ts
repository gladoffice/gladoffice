// SPDX-License-Identifier: Apache-2.0
// Moving a floating run picture by drag or arrow keys (docs-picture-tab-ui.md): the drop is
// measured on the page and written as offsets from the drawing's own bases (run-picture.ts).
// Loaded on first use (run-picture-plugin.ts).
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { drawingRunImage } from '@gladoffice/docx-engine'
import { DISPLAY_FIELDS, PICTURE_MOVED, selectedPicture, type Attrs } from '../run-picture'
import { ownSpaceBeforePt } from './block-attrs'
import { EMU_PER_PX, zoomOf } from './pictures'
import { floatFlowChangedMeta } from '../pagination-gaps/gap-plugins'
import { floatingRunPicture, imgAt } from './run-picture-plugin'

export interface PictureAxis {
  relativeFrom: string
  offsetEmu: number
}

/** a floating picture's position bases, as its drawing names them */
export function runPictureBases(xml: string): { h?: string; v?: string } {
  const of = (tag: string) => new RegExp(`<${tag}\\b[^>]*relativeFrom="([^"]+)"`).exec(xml)?.[1]
  return { h: of('wp:positionH'), v: of('wp:positionV') }
}

/** the run picture at a new place: only its wp:positionH and wp:positionV (when given) change */
export function runPictureMoved(attrs: Attrs, h: PictureAxis, v: PictureAxis | null): Attrs {
  let xml = String(attrs.xml)
  for (const [tag, axis] of [
    ['wp:positionH', h],
    ['wp:positionV', v],
  ] as const)
    if (axis)
      xml = xml.replace(
        new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`),
        `<${tag} relativeFrom="${axis.relativeFrom}"><wp:posOffset>${Math.round(axis.offsetEmu)}</wp:posOffset></${tag}>`,
      )
  return { ...attrs, ...DISPLAY_FIELDS, ...drawingRunImage(xml, String(attrs.dataUrl)), xml }
}

// a text box's, header's or footer's paragraph in its own editor too
const PARAGRAPH = 'p, h1, h2, h3, h4, h5, h6, .doc-li, .doc-textbox-para'

/** the page's left edge on screen: a page narrower than a shared paper is centred on it */
function pageLeft(paper: Element, para: Element, zoom: number) {
  const cx = parseFloat(getComputedStyle(para).getPropertyValue('--page-cx')) || 0
  return paper.getBoundingClientRect().left + cx * zoom
}

/** a floating run picture's paragraph indents, which its drawing takes off (inline-nodes.ts),
 *  so column and margin positions count from the column as in Word: read after layout, since
 *  a direct indent, a style's and a list's geometry each set it their own way. With them the
 *  distance from the page's edge to the paragraph's column, which a page-edge X takes off: a
 *  later text column is translated there by the column layout. `opened`: the first pass,
 *  after this code has loaded, when no redraw follows to lay the pages out again */
export function syncIndents(view: EditorView, opened = false): void {
  let wrote = false
  for (const img of view.dom.querySelectorAll<HTMLElement>(
    '[class*=doc-inline-img--wrap-],.doc-inline-img-anchor>img',
  )) {
    const para = img.closest<HTMLElement>(PARAGRAPH)
    if (!para) continue
    const cs = getComputedStyle(para)
    const n = (v: string) => parseFloat(v) || 0
    // an overlay is placed in the paragraph's padding box, a float in its content box
    const left =
      n(cs.marginLeft) +
      n(cs.borderLeftWidth) +
      (img.matches('.doc-inline-img-anchor>img') ? 0 : n(cs.paddingLeft))
    const box = img.closest<HTMLElement>('.doc-inline-img-band') ?? img
    const paper = img.closest('.page-wrap')
    const zoom = zoomOf(img)
    const values: [string, number][] = [
      ['--pic-ind', left],
      ['--pic-ind-r', n(cs.marginRight) + n(cs.borderRightWidth) + n(cs.paddingRight)],
    ]
    if (paper)
      values.push([
        '--pic-page',
        Math.round(((columnOf(para, zoom).left - pageLeft(paper, para, zoom)) / zoom) * 100) / 100,
      ])
    for (const [name, value] of values)
      // unchanged values (no indent is the default) stay unwritten, so a pass that redraws
      // nothing writes nothing
      if ((box.style.getPropertyValue(name) || '0px') !== `${value}px`) {
        box.style.setProperty(name, `${value}px`)
        wrote = true
      }
  }
  if (wrote && opened)
    view.dispatch(view.state.tr.setMeta(floatFlowChangedMeta, true).setMeta('addToHistory', false))
}

/** the column's edges on screen: the paragraph's box without its indent margins (a list's
 *  padding is inside the box) */
function columnOf(para: HTMLElement, zoom: number) {
  const box = para.getBoundingClientRect()
  const cs = getComputedStyle(para)
  return {
    left: box.left - (parseFloat(cs.marginLeft) || 0) * zoom,
    right: box.right + (parseFloat(cs.marginRight) || 0) * zoom,
  }
}

/** a floating run picture moved by (dx, dy) screen pixels, in one transaction: `target` as it
 *  was when the drag or nudge began (nothing when the document has changed it since), else the
 *  selected one; `keepV` keeps its vertical position and anchor as written (an alignment) */
export function moveBy(
  view: EditorView,
  dx: number,
  dy: number,
  keepV = false,
  target?: { pos: number; node: PmNode },
): boolean {
  if (target && view.state.doc.nodeAt(target.pos) !== target.node) return false
  const picture = target ?? selectedPicture(view.state)
  const node = picture?.node
  const img = picture && imgAt(view, picture.pos)
  const para = img?.closest<HTMLElement>(PARAGRAPH)
  if (!picture || !node || !floatingRunPicture(node) || !img || !para) return false
  const zoom = zoomOf(img)
  const box = img.getBoundingClientRect()
  const [left, top] = [box.left + dx, box.top + dy]
  const emu = (px: number) => (px / zoom) * EMU_PER_PX
  const xml = String(node.attrs.xml)
  const bases = runPictureBases(xml)
  const hFrom = bases.h === 'page' || bases.h === 'margin' ? bases.h : 'column'
  const pageOffset = /<wp:positionV\b[^>]*>\s*<wp:posOffset>(-?\d+)</.exec(xml)?.[1]
  let v: PictureAxis | null
  let anchor: number | null = null
  // the paragraph the picture lands in, whose column (another table cell's) its X counts from
  let host = para
  if (keepV) v = null
  else if ((bases.v === 'page' || bases.v === 'margin') && pageOffset !== undefined) {
    v = { relativeFrom: bases.v, offsetEmu: Number(pageOffset) + emu(dy) }
  } else {
    // Word re-anchors a paragraph-relative picture to the paragraph it is dropped beside; a
    // header's or footer's keeps its picture-only paragraph, the one its save writes it in
    const strip = view.dom.matches('.page-hf-editor')
    const hit = strip
      ? null
      : view.posAtCoords({ left: left + box.width / 2, top: top + box.height / 2 })
    const $hit = hit ? view.state.doc.resolve(hit.pos) : null
    anchor = $hit && $hit.depth > 0 && $hit.parent.isTextblock ? $hit.before() : null
    const target = anchor !== null ? view.nodeDOM(anchor) : null
    if (target instanceof HTMLElement) host = target
    const landed =
      anchor !== null ? view.state.doc.nodeAt(anchor) : view.state.doc.resolve(picture.pos).parent
    // a wrapped picture is drawn from the paragraph's first line on, and at the top of a page
    // the space before is gone (styles-canvas.css)
    const overlays =
      (node.attrs.wrap === 'front' || node.attrs.wrap === 'behind') &&
      !host.closest('.page-break-lead')
    const above = overlays ? (ownSpaceBeforePt(landed?.attrs ?? {}) * 96) / 72 : 0
    const offset = (top - host.getBoundingClientRect().top) / zoom + above
    v = { relativeFrom: 'paragraph', offsetEmu: offset * EMU_PER_PX }
  }
  const paper = img.closest('.page-wrap')
  const hBase = hFrom === 'page' && paper ? pageLeft(paper, host, zoom) : columnOf(host, zoom).left
  const h: PictureAxis = { relativeFrom: hFrom, offsetEmu: emu(left - hBase) }
  const attrs = runPictureMoved(node.attrs, h, v)
  const tr = closeHistory(view.state.tr)
  let at = picture.pos
  if (anchor !== null && anchor !== view.state.doc.resolve(picture.pos).before()) {
    tr.delete(picture.pos, picture.pos + 1)
    at = tr.mapping.map(anchor) + 1
    tr.insert(at, node.type.create(attrs, null, node.marks))
    tr.setMeta(PICTURE_MOVED, { from: picture.pos, to: at })
  } else tr.setNodeMarkup(at, undefined, attrs)
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)))
  return true
}

export type RunPictureAlign = 'left' | 'center' | 'right'

/** the screen x each alignment puts the selected floating run picture at, and where it is */
function alignPlaces(view: EditorView) {
  const picture = selectedPicture(view.state)
  const img = picture && floatingRunPicture(picture.node) ? imgAt(view, picture.pos) : null
  const para = img?.closest<HTMLElement>(PARAGRAPH)
  if (!img || !para) return null
  const box = img.getBoundingClientRect()
  const column = columnOf(para, zoomOf(img))
  const places: Record<RunPictureAlign, number> = {
    left: column.left,
    center: (column.left + column.right - box.width) / 2,
    right: column.right - box.width,
  }
  return { left: box.left, places }
}

/** Align Left, Center or Right on the selected floating run picture (docs-picture-tab-ui.md) */
export function alignRunPicture(view: EditorView, value: RunPictureAlign): boolean {
  const at = alignPlaces(view)
  return !!at && moveBy(view, at.places[value] - at.left, 0, true)
}

/** the alignment the selected floating run picture sits at, if any */
export function runPictureAlignment(view: EditorView): RunPictureAlign | null {
  const at = alignPlaces(view)
  if (!at) return null
  const value = (Object.keys(at.places) as RunPictureAlign[]).find(
    (key) => Math.abs(at.places[key] - at.left) < 1,
  )
  return value ?? null
}
