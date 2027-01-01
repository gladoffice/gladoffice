// SPDX-License-Identifier: Apache-2.0
// The edits of a text box written into its drawing: a locked block's paragraph (save-plan.ts), or
// the run of a box among a paragraph's words (docs-page-pieces.md, Words beside a text box).
import {
  applyShapeZOrderAt,
  patchShapeStyles,
  patchTextboxSizes,
  textboxBlock,
  type Block,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'
import { applyShapeWrapForSaveAt } from '../shape-wrap-save'
import {
  shapeWrapPatchOf,
  textboxParasPatch,
  textboxSizesPatch,
  textboxStylesPatch,
} from './save-patches'

type Ranked = ReturnType<typeof shapeWrapPatchOf>

/** the re-ranked text boxes of a block whose own rank edits (`ranked`) are already written */
export const reRankBoxes = (xml: string, original: Block, ranked: Ranked): string =>
  (original.textboxes ?? []).reduceRight(
    (out, box, i) =>
      box.zNormalized && !ranked.some((c) => c.index === i && c.zChanged)
        ? applyShapeZOrderAt(
            out,
            { shapeId: box.shapeId, boxIndex: i, drawingIndex: box.drawingIndex },
            box.z ?? 0,
          )
        : out,
    xml,
  )

/** size, fill, outline, wrap and rank of the node's boxes; null when they are as opened */
export function boxLooksXml(
  node: PmNode,
  original: Block,
  harmonizeZOrders: boolean,
): string | null {
  const sizes = textboxSizesPatch(node, original)
  const styles = textboxStylesPatch(node, original)
  const wraps = shapeWrapPatchOf(node, original)
  let xml = original.originalXml
  if (!xml || !(sizes || styles || wraps.length)) return null
  if (sizes) xml = patchTextboxSizes(xml, sizes)
  if (styles) xml = patchShapeStyles(xml, styles)
  for (const change of [...wraps].sort((a, b) => b.index - a.index)) {
    const { shapeId, drawingIndex, index: boxIndex } = change
    const location = { shapeId, boxIndex, drawingIndex }
    if (change.wrapChanged) {
      const rank = change.zChanged ? change.z : undefined
      xml = applyShapeWrapForSaveAt(xml, location, change.wrap, rank)
    } else if (change.zChanged) {
      xml = applyShapeZOrderAt(xml, location, change.z ?? 0)
    }
  }
  return harmonizeZOrders ? reRankBoxes(xml, original, wraps) : xml
}

const [HEAD, TAIL] = ['<w:p><w:r>', '</w:r></w:p>']

/** the anchor's own position on one axis, replaced; without an offset the box stands at its side */
const place = (axis: 'H' | 'V', from: string, emu?: number, side = 'left'): [RegExp, string] => [
  new RegExp(`<wp:position${axis}\\b[^]*?</wp:position${axis}>`),
  `<wp:position${axis} relativeFrom="${from}">` +
    (emu === undefined
      ? `<wp:align>${axis === 'H' ? side : 'top'}</wp:align>`
      : `<wp:posOffset>${Math.round(emu)}</wp:posOffset>`) +
    `</wp:position${axis}>`,
]

/** the content of a paragraph with the edits of a text box among its words in that box's drawing */
export function withBoxXml(content: PmNode[]): PmNode[] {
  const boxOf = ({ type, attrs }: PmNode) =>
    type === 'docInlineImage' ? (attrs?.textboxes as TextboxDisplay[] | null)?.[0] : undefined
  if (!content.some(boxOf)) return content
  const edited = content.map((node): PmNode => {
    const box = boxOf(node)
    const read = node.attrs?.boxRead as TextboxDisplay | null
    if (!box || !read) return node
    const opened = {
      originalXml: HEAD + String(node.attrs!.xml) + TAIL,
      textboxes: [read],
    } as Block
    const texts = textboxParasPatch(node, opened)
    // where the other anchors are ranked anew, save-plan.ts has given this one its rank
    let xml = boxLooksXml(node, opened, false)
    const moved = [
      box.offsetXEmu !== read.offsetXEmu && place('H', 'column', box.offsetXEmu, box.wrapSide),
      box.offsetYEmu !== read.offsetYEmu && place('V', 'paragraph', box.offsetYEmu),
    ]
    for (const at of moved) if (at) xml = (xml ?? opened.originalXml!).replace(...at)
    if (!xml && !texts) return node
    const block = textboxBlock(xml ?? opened.originalXml!, texts)
    if (block.kind !== 'xml') return node
    const { retarget } = block as { retarget?: unknown[] }
    return {
      ...node,
      attrs: {
        ...node.attrs,
        xml: block.xml.slice(HEAD.length, -TAIL.length),
        ...(retarget?.length ? { retarget } : {}),
      },
    }
  })
  // a box that text runs round stands before the words, as it is read (glad/box-in-text.ts)
  const first = edited.findIndex((node) => {
    const box = boxOf(node)
    return box?.wrapSide || box?.bandBottomPx !== undefined
  })
  return first > 0 ? [edited[first]!, ...edited.filter((_, i) => i !== first)] : edited
}
