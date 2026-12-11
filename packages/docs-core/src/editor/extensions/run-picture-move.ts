// SPDX-License-Identifier: Apache-2.0
// Moving a floating run picture by drag or arrow keys (docs-picture-tab-ui.md): the drop is
// measured on the page and written as offsets from the drawing's own bases (run-picture.ts).
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import {
  isEditableRunPicture,
  runPictureBases,
  runPictureMoved,
  selectedPicture,
  type PictureAxis,
} from '../run-picture'
import { EMU_PER_PX, findFloatImageAt, runPicturePos } from './pictures'

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
// Word's nudge: a tenth of an inch, a pixel with Alt
const NUDGE_PX = 9.6

const floating = (node: PmNode | null | undefined) =>
  !!node && isEditableRunPicture(node) && !!node.attrs.wrap

const zoomOf = (el: Element) => {
  const zoomEl = el.closest('.doc-zoom')
  return zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
}

const imgAt = (view: EditorView, pos: number) => {
  const dom = view.nodeDOM(pos)
  if (!(dom instanceof HTMLElement)) return null
  return dom.matches('img') ? dom : dom.querySelector<HTMLElement>('img')
}

const PARAGRAPH = 'p, h1, h2, h3, h4, h5, h6, li'

/** the selected floating run picture moved by (dx, dy) screen pixels, in one transaction;
 *  `keepV` keeps its vertical position and anchor as written (an alignment) */
function moveBy(view: EditorView, dx: number, dy: number, keepV = false): boolean {
  const picture = selectedPicture(view.state)
  const node = picture?.node
  const img = picture && imgAt(view, picture.pos)
  const para = img?.closest<HTMLElement>(PARAGRAPH)
  if (!picture || !node || !floating(node) || !img || !para) return false
  const zoom = zoomOf(img)
  const box = img.getBoundingClientRect()
  const [left, top] = [box.left + dx, box.top + dy]
  const emu = (px: number) => (px / zoom) * EMU_PER_PX
  const xml = String(node.attrs.xml)
  const bases = runPictureBases(xml)
  const hFrom = bases.h === 'page' || bases.h === 'margin' ? bases.h : 'column'
  const paper = img.closest('.page-wrap') ?? para
  const hBase = (hFrom === 'page' ? paper : para).getBoundingClientRect().left
  const h: PictureAxis = { relativeFrom: hFrom, offsetEmu: emu(left - hBase) }
  const pageOffset = /<wp:positionV\b[^>]*>\s*<wp:posOffset>(-?\d+)</.exec(xml)?.[1]
  let v: PictureAxis | null
  let anchor: number | null = null
  if (keepV) v = null
  else if ((bases.v === 'page' || bases.v === 'margin') && pageOffset !== undefined) {
    v = { relativeFrom: bases.v, offsetEmu: Number(pageOffset) + emu(dy) }
  } else {
    // Word re-anchors a paragraph-relative picture to the paragraph it is dropped beside
    const hit = view.posAtCoords({ left: left + box.width / 2, top: top + box.height / 2 })
    const $hit = hit ? view.state.doc.resolve(hit.pos) : null
    anchor = $hit && $hit.depth > 0 && $hit.parent.isTextblock ? $hit.before() : null
    const target = anchor !== null ? view.nodeDOM(anchor) : null
    const base = (target instanceof HTMLElement ? target : para).getBoundingClientRect().top
    v = { relativeFrom: 'paragraph', offsetEmu: emu(top - base) }
  }
  const attrs = runPictureMoved(node.attrs, h, v)
  const tr = closeHistory(view.state.tr)
  let at = picture.pos
  if (anchor !== null && anchor !== view.state.doc.resolve(picture.pos).before()) {
    tr.delete(picture.pos, picture.pos + 1)
    at = tr.mapping.map(anchor) + 1
    tr.insert(at, node.type.create(attrs, null, node.marks))
  } else tr.setNodeMarkup(at, undefined, attrs)
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)))
  return true
}

export type RunPictureAlign = 'left' | 'center' | 'right'

/** the screen x each alignment puts the selected floating run picture at, and where it is */
function alignPlaces(view: EditorView) {
  const picture = selectedPicture(view.state)
  const img = picture && floating(picture.node) ? imgAt(view, picture.pos) : null
  const para = img?.closest<HTMLElement>(PARAGRAPH)
  if (!img || !para) return null
  const box = img.getBoundingClientRect()
  const column = para.getBoundingClientRect()
  const places: Record<RunPictureAlign, number> = {
    left: column.left,
    center: column.left + (column.width - box.width) / 2,
    right: column.left + column.width - box.width,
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

export function runPictureMovePlugin(): Plugin {
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        const step = ARROWS[event.key]
        if (!step || event.ctrlKey || event.metaKey || event.shiftKey) return false
        if (!floating(selectedPicture(view.state)?.node)) return false
        const px = (event.altKey ? 1 : NUDGE_PX) * zoomOf(view.dom)
        return moveBy(view, step[0] * px, step[1] * px)
      },
      handleDOMEvents: {
        mousedown(view, event) {
          if (event.button !== 0 || !view.editable) return false
          const target = event.target as HTMLElement
          const direct = target.closest<HTMLElement>('img.doc-inline-img')
          // a behind-text picture is grabbed where no glyph is hit
          const under = direct ? null : findFloatImageAt(event.clientX, event.clientY)
          const img = direct ?? (under?.matches('img') ? under : null)
          const pos = img ? runPicturePos(view, img) : -1
          if (!img || pos < 0) return false
          const node = view.state.doc.nodeAt(pos)
          // a picture in line with text keeps ProseMirror's own click
          if (direct && !floating(node)) return false
          event.preventDefault()
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)))
          view.focus()
          if (!floating(node)) return true
          const [x0, y0, zoom, prior] = [
            event.clientX,
            event.clientY,
            zoomOf(img),
            img.style.transform,
          ]
          const onMove = (e: MouseEvent) => {
            img.style.transform =
              `translate(${(e.clientX - x0) / zoom}px, ${(e.clientY - y0) / zoom}px) ${prior}`.trim()
          }
          const onUp = (e: MouseEvent) => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            img.style.transform = prior
            if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 3)
              moveBy(view, e.clientX - x0, e.clientY - y0)
          }
          window.addEventListener('mousemove', onMove)
          window.addEventListener('mouseup', onUp)
          return true
        },
      },
    },
  })
}
