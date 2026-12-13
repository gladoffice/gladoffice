// SPDX-License-Identifier: Apache-2.0
// A Position gallery place on a picture (docs-picture-tab-ui.md). Loaded on use: the Layout
// tab's gallery and setImageProperties `position`, so Docs first open does not carry it.
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, type Transaction } from '@tiptap/pm/state'
import { drawingRunImage } from '@gladoffice/docx-engine'
import { DISPLAY_FIELDS, runPictureAttrs, selectedPicture, type Attrs } from './run-picture'

export type PlaceH = 'left' | 'center' | 'right'
export type PlaceV = 'top' | 'center' | 'bottom'

/** the place in the block picture's attribute names: square wrapping, on the right for the
 *  right-hand places, and the place aligned in the margin */
const placeAttrs = (h: PlaceH, v: PlaceV): Attrs => ({
  imageWrap: h === 'right' ? 'square-right' : 'square-left',
  imagePosH: h,
  imagePosV: v,
  imageOffsetXEmu: null,
  imageOffsetYEmu: null,
})

const aligned = (xml: string, tag: string, align: string) =>
  xml.replace(
    new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`),
    `<${tag} relativeFrom="margin"><wp:align>${align}</wp:align></${tag}>`,
  )

/** the picture's attrs at the place; a run picture's drawing takes the wrap (its distances and
 *  stacking kept) and both positions aligned in the margin */
export function placedPictureAttrs(node: PmNode, h: PlaceH, v: PlaceV): Attrs {
  if (node.type.name !== 'docInlineImage') return { ...node.attrs, ...placeAttrs(h, v) }
  const wrapped = runPictureAttrs(node.attrs, { imageWrap: placeAttrs(h, v).imageWrap })
  const xml = aligned(aligned(String(wrapped.xml), 'wp:positionH', h), 'wp:positionV', v)
  return {
    ...wrapped,
    ...DISPLAY_FIELDS,
    ...drawingRunImage(xml, String(wrapped.dataUrl)),
    z: wrapped.z,
    zNormalized: wrapped.zNormalized,
    xml,
  }
}

/** setImageProperties' `position`, `${vertical}-${horizontal}` */
const PLACES = ['top', 'center', 'bottom'].flatMap((v) =>
  ['left', 'center', 'right'].map((h) => `${v}-${h}`),
)

export const placeError = (value: unknown, where: string): string | null =>
  PLACES.includes(String(value)) ? null : `${where}: position must be one of ${PLACES.join(', ')}`

/** setImageProperties' `position` on the picture at `pos`, its selection kept */
export function placeAt(tr: Transaction, pos: number, value: string): void {
  const [v, h] = value.split('-') as [PlaceV, PlaceH]
  const selected = tr.selection instanceof NodeSelection && tr.selection.from === pos
  tr.setNodeMarkup(pos, undefined, placedPictureAttrs(tr.doc.nodeAt(pos)!, h, v))
  if (selected) tr.setSelection(NodeSelection.create(tr.doc, pos))
}

/** the place on the selected picture, block or run, as one undo step */
export function setPicturePlace(editor: Editor, h: PlaceH, v: PlaceV): void {
  const picture = selectedPicture(editor.state)
  if (!picture) return
  const tr = editor.state.tr.setNodeMarkup(
    picture.pos,
    undefined,
    placedPictureAttrs(picture.node, h, v),
  )
  editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, picture.pos)))
  editor.view.focus()
}
