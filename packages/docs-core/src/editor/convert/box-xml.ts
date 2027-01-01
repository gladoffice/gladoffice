// SPDX-License-Identifier: Apache-2.0
// The edits of a text box written into its drawing: a locked block's paragraph (save-plan.ts), or
// the run of a box among a paragraph's words (docs-page-pieces.md, Words beside a text box).
import {
  applyImageWrap,
  applyShapeZOrderAt,
  patchShapeStyles,
  patchTextboxSizes,
  textboxBlock,
  type Block,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import type { PmNode } from '../convert'
import { shapeWrapOf } from '../floating-z-order'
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

/** the paragraph with the edits of the text box among its words in that box's drawing */
export function withBoxXml(paragraph: PmNode): PmNode {
  const edited = paragraph.content?.map((node): PmNode => {
    const [box] = (node.attrs?.textboxes ?? []) as TextboxDisplay[]
    const read = node.attrs?.boxRead as TextboxDisplay | null
    if (node.type !== 'docInlineImage' || !box || !read) return node
    const opened = {
      originalXml: HEAD + String(node.attrs!.xml) + TAIL,
      textboxes: [read],
    } as Block
    const texts = textboxParasPatch(node, opened)
    let xml = boxLooksXml(node, opened, true)
    if (box.offsetXEmu !== read.offsetXEmu || box.offsetYEmu !== read.offsetYEmu) {
      const at = { x: box.offsetXEmu ?? 0, y: box.offsetYEmu ?? 0 }
      xml = applyImageWrap(xml ?? opened.originalXml!, shapeWrapOf(box), at, undefined, box.z)
    }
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
  return edited?.some((node, i) => node !== paragraph.content![i])
    ? { ...paragraph, content: edited }
    : paragraph
}
