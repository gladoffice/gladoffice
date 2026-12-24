// SPDX-License-Identifier: Apache-2.0
// The floating text boxes of a header or footer table's row, shown at their anchors after it.
import { textboxParagraphs } from '../parse'
import type { HfParagraph } from '../types'
import { childrenOf, nameOf, type XNode } from '../xml-utils'

export function hfRowBoxes(
  row: XNode,
  ctx: Parameters<typeof textboxParagraphs>[1],
): HfParagraph[] {
  const out: HfParagraph[] = []
  const visit = (node: XNode): void => {
    if (nameOf(node) === 'w:p') out.push(...textboxParagraphs(node, ctx))
    else for (const child of childrenOf(node)) visit(child)
  }
  visit(row)
  return out.filter((p) => p.boxAnchored)
}

/** adds a table's rows to the strip, each box tied to the row it follows */
export function pushHfRows(out: HfParagraph[], rows: readonly HfParagraph[]): void {
  let rowIndex = out.length
  for (const para of rows) {
    if (para.box) para.box.anchorPara = rowIndex
    else rowIndex = out.length
    out.push(para)
  }
}
