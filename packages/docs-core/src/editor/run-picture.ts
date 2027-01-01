// SPDX-License-Identifier: Apache-2.0
// A picture in a paragraph's runs (docInlineImage: in a line of text, or anchored there) takes
// the block picture's commands (docs-picture-tab-ui.md). Its drawing XML stays the only truth:
// an edit rewrites the edited attributes in it at once and reads the display fields back, so
// saving writes the drawing as it stands and every other byte survives.
import type { Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import {
  applyImageWrap,
  applyImageZOrder,
  drawingRunImage,
  inlinePictureDrawingXml,
  patchImageParagraphXml,
  type ImageWrap,
  type InlinePictureXmlOptions,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { boxInTextAttrs } from './floating-z-order'

export type Attrs = Record<string, unknown>

export const DISPLAY_FIELDS = {
  widthPx: null,
  heightPx: null,
  wrap: null,
  offsetXEmu: null,
  offsetYEmu: null,
  relV: null,
  relH: null,
  posH: null,
  posV: null,
  wrapDistTopEmu: null,
  wrapDistBottomEmu: null,
  wrapDistLeftEmu: null,
  wrapDistRightEmu: null,
  border: null,
  lineCenterV: false,
  rotDeg: null,
  flipH: false,
  flipV: false,
}

const RELATIVE_HEIGHT_BASE = 251658240

/** the meta of a move that re-inserts a run picture elsewhere: `{ from, to }` (its old and new
 *  place), so whatever follows the picture (its linked tab) follows the move */
export const PICTURE_MOVED = 'gladofficePictureMoved'

/** a DrawingML picture run; VML pictures, shapes with a picture fill and rules stay display-only */
export function isEditableRunPicture(node: PmNode): boolean {
  const { xml, dataUrl, rule } = node.attrs
  const drawing = String(xml ?? '')
  return (
    node.type.name === 'docInlineImage' &&
    !rule &&
    !!dataUrl &&
    /^<w:drawing[\s>]/.test(drawing) &&
    /<pic:pic[\s>]/.test(drawing)
  )
}

/** the drawing of a new run picture, whose bytes are in `replace` until the save embeds them */
export function newRunPictureXml(
  image: Pick<InlinePictureXmlOptions, 'widthPx' | 'heightPx' | 'altText'>,
): string {
  const docPrId = Math.floor(Math.random() * 900000) + 100000
  return inlinePictureDrawingXml({ ...image, rId: '', docPrId })
}

/** a run picture in the block picture's attribute names, which the picture commands read */
export function runPictureView(attrs: Attrs): Attrs {
  return {
    runPicture: true,
    blockType: 'image',
    // an opened picture: a replacement is new bytes for its drawing (replacedPictureAttrs)
    docxIndex: 0,
    imageDataUrl: attrs.dataUrl,
    imageWidthPx: attrs.widthPx,
    imageHeightPx: attrs.heightPx,
    imageWrap: attrs.wrap ?? null,
    imageAlign: null,
    imageRotDeg: attrs.rotDeg ?? null,
    imageFlipH: !!attrs.flipH,
    imageFlipV: !!attrs.flipV,
    imageOffsetXEmu: attrs.offsetXEmu ?? null,
    imageOffsetYEmu: attrs.offsetYEmu ?? null,
    imagePosH: attrs.posH ?? null,
    imagePosV: attrs.posV ?? null,
    imageZOrder: attrs.z ?? null,
  }
}

const changed = (changes: Attrs, view: Attrs, key: string) =>
  key in changes && !Object.is(changes[key] ?? null, view[key] ?? null)

/** the run picture's attrs after block-picture `changes`, its drawing rewritten to match */
export function runPictureAttrs(attrs: Attrs, changes: Attrs): Attrs {
  const view = runPictureView(attrs)
  let xml = String(attrs.xml)
  const width = Number(changes.imageWidthPx ?? view.imageWidthPx)
  const height = Number(changes.imageHeightPx ?? view.imageHeightPx)
  const patch: Parameters<typeof patchImageParagraphXml>[1] = {}
  if (changed(changes, view, 'imageWidthPx') || changed(changes, view, 'imageHeightPx')) {
    patch.widthPx = width
    patch.heightPx = height
  }
  if (changed(changes, view, 'imageRotDeg')) patch.rotDeg = Number(changes.imageRotDeg) || 0
  if (changed(changes, view, 'imageFlipH')) patch.flipH = !!changes.imageFlipH
  if (changed(changes, view, 'imageFlipV')) patch.flipV = !!changes.imageFlipV
  if (changed(changes, view, 'imageOffsetXEmu') && changes.imageOffsetXEmu != null)
    patch.posOffsetX = Number(changes.imageOffsetXEmu)
  if (changed(changes, view, 'imageOffsetYEmu') && changes.imageOffsetYEmu != null)
    patch.posOffsetY = Number(changes.imageOffsetYEmu)
  if (Object.keys(patch).length) xml = patchImageParagraphXml(xml, patch)
  if (changed(changes, view, 'imageWrap'))
    xml = rewrap(xml, view.imageWrap as ImageWrap | null, changes.imageWrap as ImageWrap | null)
  const floating = /<wp:anchor\b/.test(xml)
  // a new anchor is written at Word's base, rank 0
  const anchoredNow = floating && !/<wp:anchor\b/.test(String(attrs.xml))
  const ranked =
    anchoredNow ||
    (floating && changed(changes, view, 'imageZOrder') && changes.imageZOrder != null)
  const rank = Number(changes.imageZOrder ?? 0)
  if (ranked) xml = applyImageZOrder(xml, rank)
  const next: Attrs = { ...attrs, xml }
  if ('imageDataUrl' in changes && changes.imageDataUrl !== attrs.dataUrl) {
    next.dataUrl = changes.imageDataUrl
    const bytes = changes.imageReplace as { base64: string; mime: string } | undefined
    next.replace = bytes ? { base64: bytes.base64, mime: bytes.mime } : null
  }
  // the rank is the one opening gave, as the XML may still hold a producer's own value
  const stack = !floating
    ? { z: null, zNormalized: null }
    : ranked
      ? { z: rank, zNormalized: false }
      : { z: attrs.z ?? null, zNormalized: attrs.zNormalized ?? null }
  return {
    ...next,
    ...DISPLAY_FIELDS,
    ...drawingRunImage(xml, String(next.dataUrl)),
    ...stack,
    xml,
  }
}

const side = (wrap: ImageWrap | null) => /-(left|right)$/.exec(wrap ?? '')?.[1]
const element = (xml: string, tag: string) =>
  new RegExp(`<${tag}\\b[^>]*/>|<${tag}\\b[\\s\\S]*?</${tag}>`).exec(xml)?.[0]
const WRAP_TAG = 'wp:wrap(?:None|Square|Tight|Through|TopAndBottom)'

/** a new wrap on a floating picture keeps its anchor's distances, stacking, vertical position
 *  and wrap element of the same kind; its horizontal position too, unless the new wrap names
 *  the other side (Square Left on a right-aligned picture) */
function rewrap(xml: string, was: ImageWrap | null, wrap: ImageWrap | null): string {
  const anchor = /<wp:anchor\b[^>]*>/.exec(xml)?.[0]
  const rank = Number(/relativeHeight="(\d+)"/.exec(anchor ?? '')?.[1] ?? RELATIVE_HEIGHT_BASE)
  let out = applyImageWrap(xml, wrap, undefined, undefined, rank - RELATIVE_HEIGHT_BASE)
  if (!anchor || !wrap) return out
  out = out.replace(/<wp:anchor\b[^>]*>/, () =>
    anchor.replace(/behindDoc="[^"]*"/, `behindDoc="${wrap === 'behind' ? 1 : 0}"`),
  )
  const keep = ['wp:simplePos', 'wp:positionV']
  if (!side(wrap) || side(wrap) === side(was)) keep.push('wp:positionH')
  const before = element(xml, WRAP_TAG)
  const after = element(out, WRAP_TAG)
  // a one-sided wrapText would put the picture back on the side it left
  if (before && after && /^<[\w:]+/.exec(before)![0] === /^<[\w:]+/.exec(after)![0])
    out = out.replace(after, () =>
      side(wrap) === side(was)
        ? before
        : before.replace(/(<wp:wrap\w+\b[^>]*?\bwrapText=")[^"]*"/, '$1bothSides"'),
    )
  for (const tag of keep) {
    const kept = element(xml, tag)
    const now = element(out, tag)
    if (kept && now) out = out.replace(now, () => kept)
  }
  return out
}

/** the editable run pictures (or the `wanted`) in a top-level block at `blockPos`, in document order */
export function runPicturesIn(
  block: PmNode,
  blockPos: number,
  wanted = isEditableRunPicture,
): { pos: number; node: PmNode }[] {
  const out: { pos: number; node: PmNode }[] = []
  block.descendants((node, offset) => {
    if (wanted(node)) out.push({ pos: blockPos + 1 + offset, node })
  })
  return out
}

/** the selected picture, block or run, with its attributes in the block picture's names */
export function selectedPicture(
  state: EditorState,
): { pos: number; node: PmNode; attrs: Attrs } | null {
  const { selection } = state
  if (!(selection instanceof NodeSelection)) return null
  const { node, from: pos } = selection
  if (node.type.name === 'docProtected' && node.attrs.blockType === 'image')
    return { pos, node, attrs: node.attrs }
  if (isBoxInText(node)) return { pos, node, attrs: { ...node.attrs, imageWrap: node.attrs.wrap } }
  return isEditableRunPicture(node) ? { pos, node, attrs: runPictureView(node.attrs) } : null
}

/** a text box among its paragraph's words (docs-page-pieces.md), which the shape commands edit */
export const isBoxInText = ({ type, attrs }: PmNode): boolean =>
  type.name === 'docInlineImage' && Array.isArray(attrs.textboxes)

/** a block picture without a place of its own: no alignment, no offset and no base to count one from */
export const NO_OWN_PLACE = {
  imagePosH: null,
  imagePosV: null,
  imageOffsetXEmu: null,
  imageOffsetYEmu: null,
  imageRelH: null,
  imageRelV: null,
}

/** write block-picture `changes` to the picture at `pos`: a run picture through its drawing, and
 *  one set in line with text gives up its place */
export function setPictureAttrs(
  tr: Transaction,
  pos: number,
  node: PmNode,
  changes: Attrs,
): Transaction {
  const selected = tr.selection instanceof NodeSelection && tr.selection.from === pos
  const box =
    isBoxInText(node) && changes.textboxes
      ? boxInTextAttrs(changes.textboxes as TextboxDisplay[])
      : null
  // a new rank or wrap has every other anchor of the file ranked anew (save-plan.ts)
  if (box && (box.wrap !== node.attrs.wrap || box.z !== node.attrs.z)) box.zNormalized = false
  tr.setNodeMarkup(
    pos,
    undefined,
    box
      ? { ...node.attrs, ...box }
      : node.type.name === 'docInlineImage'
        ? runPictureAttrs(node.attrs, changes)
        : { ...node.attrs, ...changes, ...(changes.imageWrap === null && NO_OWN_PLACE) },
  )
  // a leaf is replaced whole, which would drop the picture's selection
  return selected ? tr.setSelection(NodeSelection.create(tr.doc, pos)) : tr
}
