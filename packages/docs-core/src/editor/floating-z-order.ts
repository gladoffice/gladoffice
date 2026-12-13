// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { ImageWrap, TextboxDisplay } from '@gladoffice/docx-engine'
import {
  placeAttrs,
  selectedPicture,
  setPictureAttrs,
  type PlaceH,
  type PlaceV,
} from './run-picture'

const EMU_PER_PX = 9525

// ---- shape box-model mapping (pure, unit-tested) ----

/** The wrap mode a shape's box represents, as the Wrap Text dropdown spells it. */
export function shapeWrapOf(box: TextboxDisplay): ImageWrap | null {
  if (box.behind) return 'behind'
  // a centred box floats at its centre on one side for display, but its wrap is
  // Word's plain Square, which the dropdown has no side for
  if (box.wrapSide === 'left' && !box.wrapCentered) return 'square-left'
  if (box.wrapSide === 'right' && !box.wrapCentered) return 'square-right'
  if (box.bandBottomPx != null || box.pageBandYPx !== undefined) return 'topBottom'
  // a page-relative top-and-bottom box floats without a flow band (the parser
  // floats one lying in a page margin): it is neither no-wrap nor side-wrapped
  if (box.floating && box.pageRelV && !box.noWrap && !box.wrapSides) return 'topBottom'
  if (box.floating) return 'front'
  return null
}

/** Wrap is the only thing this edits: geometry, position, text and fill stay untouched. */
function withWrapFields(box: TextboxDisplay, wrap: ImageWrap | null): TextboxDisplay {
  const next: TextboxDisplay = { ...box }
  delete next.floating
  delete next.behind
  delete next.noWrap
  delete next.wrapSides
  delete next.wrapSide
  delete next.wrapCentered
  delete next.wrapEdgePx
  delete next.wrapGapPx
  delete next.bandTopPx
  delete next.bandBottomPx
  delete next.bandOverflow
  delete next.bandBeside
  delete next.pageBandYPx
  if (wrap === 'front') return { ...next, floating: true, noWrap: true }
  if (wrap === 'behind') return { ...next, floating: true, behind: true, noWrap: true }
  if (wrap === 'square-left' || wrap === 'square-right') {
    return {
      ...next,
      wrapSides: true,
      wrapSide: wrap === 'square-left' ? 'left' : 'right',
      wrapEdgePx: box.wrapEdgePx ?? 0,
      wrapGapPx: box.wrapGapPx ?? 12,
    }
  }
  if (wrap === 'topBottom') {
    // a page-relative box keeps its page placement: over the body the layout
    // bands it from its page Y; elsewhere it floats without a band until the
    // saved file is reopened (a band from the page offset, counted from the
    // anchor paragraph, pushed the body text down by the whole offset)
    if (box.pageRelV) {
      return box.pageBandYPx !== undefined
        ? { ...next, pageBandYPx: box.pageBandYPx }
        : { ...next, floating: true }
    }
    const top = box.bandTopPx ?? Math.round((box.offsetYEmu ?? 0) / EMU_PER_PX)
    const bottom = box.bandBottomPx ?? top + (box.heightPx ?? 0)
    return { ...next, floating: true, bandTopPx: top, bandBottomPx: bottom }
  }
  return next
}

/** Apply a rank to a shape box; an in-flow box floats in front first so the rank is visible (Word parity). */
export function boxWithZ(box: TextboxDisplay, z: number): TextboxDisplay {
  const next = { ...box, z }
  // a banded box already floats; a side-wrapped one keeps its CSS float, so
  // its rank only paints once the box is front/behind (Word keeps the wrap)
  if (box.wrapSides || box.bandBottomPx != null || box.pageBandYPx !== undefined) return next
  if (!box.floating) return { ...next, floating: true, behind: false, noWrap: true }
  return next
}

// ---- commands ----

function selectedShapeBoxes(editor: Editor): TextboxDisplay[] | null {
  const boxes = editor.getAttributes('docProtected').textboxes as TextboxDisplay[] | null
  return Array.isArray(boxes) && boxes.length > 0 ? boxes : null
}

/** Write the first box back, mirroring the mode on the node attrs (dropdown + save-path compatibility). */
function writeFirstBox(editor: Editor, box: TextboxDisplay, mirror: Record<string, unknown>): void {
  const boxes = selectedShapeBoxes(editor)!
  editor
    .chain()
    .focus()
    .updateAttributes('docProtected', { ...mirror, textboxes: [box, ...boxes.slice(1)] })
    .run()
}

/** tight/through have no box representation: the nearest renderable mode keeps text beside the shape. */
function normalizedShapeWrap(wrap: string | null): ImageWrap | null | undefined {
  if (
    wrap === null ||
    wrap === 'front' ||
    wrap === 'behind' ||
    wrap === 'topBottom' ||
    wrap === 'square-left' ||
    wrap === 'square-right'
  )
    return wrap
  if (wrap === 'tight-left' || wrap === 'through-left') return 'square-left'
  if (wrap === 'tight-right' || wrap === 'through-right') return 'square-right'
  return undefined
}

/** Wrap Text on the selection: the shape's box model for a shape, the anchor attrs for an image. */
export function setFloatingWrap(editor: Editor, wrap: string | null): void {
  const boxes = selectedShapeBoxes(editor)
  if (boxes) {
    const mode = normalizedShapeWrap(wrap)
    if (mode === undefined) return
    writeFirstBox(editor, withWrapFields(boxes[0], mode), { imageWrap: mode })
    return
  }
  const picture = selectedPicture(editor.state)
  if (picture?.node.type.name === 'docInlineImage') {
    editor.view.dispatch(
      setPictureAttrs(editor.state.tr, picture.pos, picture.node, { imageWrap: wrap }),
    )
    editor.view.focus()
    return
  }
  // an inline image drops its floating-position attrs (the existing image behaviour)
  const cleared =
    wrap === null
      ? { imagePosH: null, imagePosV: null, imageOffsetXEmu: null, imageOffsetYEmu: null }
      : {}
  editor
    .chain()
    .focus()
    .updateAttributes('docProtected', { imageWrap: wrap, ...cleared })
    .run()
}

/** a Position gallery place on the selected picture, block or run, as one undo step */
export function setPicturePlace(editor: Editor, h: PlaceH, v: PlaceV): void {
  const picture = selectedPicture(editor.state)
  if (!picture) return
  editor.view.dispatch(
    setPictureAttrs(editor.state.tr, picture.pos, picture.node, placeAttrs(h, v)),
  )
  editor.view.focus()
}

const shapeBoxesOf = (attrs: Record<string, unknown>): TextboxDisplay[] | null =>
  Array.isArray(attrs.textboxes) && attrs.textboxes.length > 0
    ? (attrs.textboxes as TextboxDisplay[])
    : null

/** Rank of an anchor: the shape's box rank, or imageZOrder for an image anchor. */
function zOrderOf(attrs: Record<string, unknown>): number {
  const boxes = shapeBoxesOf(attrs)
  return Number((boxes ? boxes[0]!.z : attrs.imageZOrder) ?? 0)
}

/** Ranks of every anchor in the document plus this one's; Word's to-front/to-back are document-global. */
function documentZOrders(doc: PmNode, rank: number): number[] {
  const zs: number[] = [rank]
  doc.descendants((n) => {
    if (n.type.name === 'docInlineImage' && (n.attrs.wrap === 'front' || n.attrs.wrap === 'behind'))
      zs.push(Number(n.attrs.z ?? 0))
    if (n.type.name !== 'docProtected') return
    const boxes = n.attrs.textboxes as TextboxDisplay[] | undefined
    if (Array.isArray(boxes) && boxes.length > 0) {
      const box = boxes[0]
      if (
        box.floating ||
        box.wrapSides ||
        box.bandBottomPx != null ||
        box.pageBandYPx !== undefined
      )
        zs.push(Number(box.z ?? 0))
      return
    }
    if (n.attrs.imageWrap === 'front' || n.attrs.imageWrap === 'behind')
      zs.push(Number(n.attrs.imageZOrder ?? 0))
  })
  return zs
}

export const Z_ORDER_STEPS = ['front', 'forward', 'backward', 'back'] as const
export type ZOrderStep = (typeof Z_ORDER_STEPS)[number]

/**
 * The attrs Arrange writes on a picture or shape anchor of `doc` (the ribbon, the context
 * menu and the arrangeObject op): a shape's first box takes the rank, and an inline
 * picture becomes a front float so the new order shows.
 */
export function zOrderAttrs(
  doc: PmNode,
  attrs: Record<string, unknown>,
  step: ZOrderStep,
): Record<string, unknown> {
  const rank = zOrderOf(attrs)
  const zs = documentZOrders(doc, rank)
  // forward and backward pass the nearest object above or below, whatever the gap; with
  // none, one step still passes an object of the same rank (a new picture starts at 0)
  const above = zs.filter((z) => z > rank)
  const below = zs.filter((z) => z < rank)
  const z =
    step === 'front'
      ? Math.max(...zs) + 1
      : step === 'back'
        ? Math.min(...zs) - 1
        : step === 'forward'
          ? above.length
            ? Math.min(...above) + 1
            : rank + 1
          : below.length
            ? Math.max(...below) - 1
            : rank - 1
  const boxes = shapeBoxesOf(attrs)
  if (boxes) {
    const next = boxWithZ(boxes[0]!, z)
    return { imageWrap: shapeWrapOf(next), imageZOrder: z, textboxes: [next, ...boxes.slice(1)] }
  }
  const wrap = attrs.imageWrap
  return wrap === 'front' || wrap === 'behind'
    ? { imageZOrder: z }
    : { imageZOrder: z, imageWrap: 'front' }
}

function arrange(editor: Editor, step: ZOrderStep): void {
  const picture = selectedPicture(editor.state)
  if (picture?.node.type.name === 'docInlineImage') {
    const { doc, tr } = editor.state
    editor.view.dispatch(
      setPictureAttrs(tr, picture.pos, picture.node, zOrderAttrs(doc, picture.attrs, step)),
    )
    editor.view.focus()
    return
  }
  const attrs = editor.getAttributes('docProtected')
  editor
    .chain()
    .focus()
    .updateAttributes('docProtected', zOrderAttrs(editor.state.doc, attrs, step))
    .run()
}

export const bringToFront = (editor: Editor): void => arrange(editor, 'front')
export const bringForward = (editor: Editor): void => arrange(editor, 'forward')
export const sendBackward = (editor: Editor): void => arrange(editor, 'backward')
export const sendToBack = (editor: Editor): void => arrange(editor, 'back')
