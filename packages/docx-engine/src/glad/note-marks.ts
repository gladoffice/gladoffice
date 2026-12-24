// SPDX-License-Identifier: Apache-2.0
// A note reference with a mark of its own (w:customMarkFollows) keeps that mark as it was read:
// Word's Insert Symbol writes a w:sym there, which upstream's text of the mark cannot hold, and
// inside a tracked deletion the mark's text is w:delText.
import type { Run } from '../types'
import { childrenOf, serializeXNode, type XNode } from '../xml-utils'
import { plainText } from '../parse-xml-text'

/** the mark after `ref` in its run, held as live text, and what the editor shows for it */
export function ownNoteMark(run: XNode, ref: XNode): Pick<Run, 'text' | 'noteMark'> {
  const nodes = childrenOf(run)
  const noteMark = nodes
    .slice(nodes.indexOf(ref) + 1)
    .map(serializeXNode)
    .join('')
    .replace(/(<\/?w:)delText\b/g, '$1t')
  return { text: plainText(noteMark) || (noteMark && '*'), noteMark }
}

/** the mark to write: as read, else `made` from its text */
export function ownNoteMarkXml(run: Run, made: string): string {
  const mark = run.noteMark ?? made
  return run.del && !run.del.move ? mark.replace(/(<\/?w:)t(?=[\s/>])/g, '$1delText') : mark
}
