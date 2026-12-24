// SPDX-License-Identifier: Apache-2.0
// Numbering taken off a paragraph (w:numId 0): Word lays it at the margin, without its style's
// list indent; its own w:ind still counts (docs/spec/docs-list-dialogs-ui.md).
import { attrsOf, findChild, type XNode } from '../xml-utils'

export function withoutListIndent(pPr: XNode | undefined) {
  const numPr = pPr && findChild(pPr, 'w:numPr')
  const removed = numPr && attrsOf(findChild(numPr, 'w:numId') ?? {})['w:val'] === '0'
  return removed ? { indentLeft: 0, indentFirstLine: 0 } : {}
}
