// SPDX-License-Identifier: Apache-2.0
// Moving a floating run picture by drag or arrow keys (docs-picture-tab-ui.md): the drop is
// measured on the page and written as offsets from the drawing's own bases (run-picture.ts).
// Loaded on first use (run-picture-plugin.ts).
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { drawingRunImage } from '@gladoffice/docx-engine'
import { DISPLAY_FIELDS, selectedPicture, type Attrs } from '../run-picture'
import { EMU_PER_PX } from './pictures'
import { floatingRunPicture, imgAt, zoomOf } from './run-picture-plugin'

export interface PictureAxis {
  relativeFrom: string
  offsetEmu: number
}

/** a floating picture's position bases, as its drawing names them */
export function runPictureBases(xml: string): { h?: string; v?: string } {
  const of = (tag: string) => new RegExp(`<${tag}\\b[^>]*relativeFrom="([^"]+)"`).exec(xml)?.[1]
  return { h: of('wp:positionH'), v: of('wp:positionV') }
}

/** the run picture at a new place: only its wp:positionH and wp:positionV change */
export function runPictureMoved(attrs: Attrs, h: PictureAxis, v: PictureAxis): Attrs {
  let xml = String(attrs.xml)
  for (const [tag, axis] of [
    ['wp:positionH', h],
    ['wp:positionV', v],
  ] as const)
    xml = xml.replace(
      new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`),
      `<${tag} relativeFrom="${axis.relativeFrom}"><wp:posOffset>${Math.round(axis.offsetEmu)}</wp:posOffset></${tag}>`,
    )
  return { ...attrs, ...DISPLAY_FIELDS, ...drawingRunImage(xml, String(attrs.dataUrl)), xml }
}

/** the selected floating run picture moved by (dx, dy) screen pixels, in one transaction */
export function moveBy(view: EditorView, dx: number, dy: number): boolean {
  const picture = selectedPicture(view.state)
  const node = picture?.node
  const img = picture && imgAt(view, picture.pos)
  const para = img?.closest<HTMLElement>('p, h1, h2, h3, h4, h5, h6, li')
  if (!picture || !node || !floatingRunPicture(node) || !img || !para) return false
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
  let v: PictureAxis
  let anchor: number | null = null
  if ((bases.v === 'page' || bases.v === 'margin') && pageOffset !== undefined) {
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
  const tr = view.state.tr
  let at = picture.pos
  if (anchor !== null && anchor !== view.state.doc.resolve(picture.pos).before()) {
    tr.delete(picture.pos, picture.pos + 1)
    at = tr.mapping.map(anchor) + 1
    tr.insert(at, node.type.create(attrs, null, node.marks))
  } else tr.setNodeMarkup(at, undefined, attrs)
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)))
  return true
}
