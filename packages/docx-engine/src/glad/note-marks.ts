// SPDX-License-Identifier: Apache-2.0
// A note reference with a mark of its own (w:customMarkFollows) keeps that mark as it was read:
// Word's Insert Symbol writes a w:sym there, which upstream's text of the mark cannot hold, and
// inside a tracked deletion the mark's text is w:delText.
import type { Run } from '../types'
import { attrsOf, childrenOf, nameOf, serializeXNode, type XNode } from '../xml-utils'
import { plainText } from '../parse-xml-text'

/** what the editor shows for the mark after `ref` in its run, and the mark itself, held as live
 * text, when it is more than its text */
export function ownNoteMark(run: XNode, ref: XNode): Pick<Run, 'text' | 'noteMark'> {
  const nodes = childrenOf(run)
  const mark = nodes.slice(nodes.indexOf(ref) + 1)
  const noteMark = mark
    .map(serializeXNode)
    .join('')
    .replace(/(<\/?w:)delText\b/g, '$1t')
  const text = plainText(noteMark)
  if (mark.every((node) => nameOf(node) === 'w:t')) return { text }
  return { text: text || '*', noteMark }
}

/** the mark to write: as read, else `made` from its text */
export function ownNoteMarkXml(run: Run, made: string): string {
  const mark = run.noteMark ?? made
  return run.del && !run.del.move ? mark.replace(/(<\/?w:)t(?=[\s/>])/g, '$1delText') : mark
}

/** the properties of a mark the file did not have */
export const newMarkRPr = ({ hidden }: NonNullable<Run['noteRef']>): string =>
  `<w:rPr>${hidden ? '<w:vanish/>' : ''}<w:vertAlign w:val="superscript"/></w:rPr>`

const isNoteMark = (node: XNode) => /^w:(?:foot|end)noteReference$/.test(nameOf(node) ?? '')

export const holdsNoteMark = (run: XNode): boolean => childrenOf(run).some(isNoteMark)

/** Run.noteRef stands for a whole run: a run with more in it is cut, each mark alone with the text
 * of its own that follows it */
export function splitNoteRun(run: XNode): XNode[] {
  const rPr = childrenOf(run).filter((node) => nameOf(node) === 'w:rPr')
  const parts: XNode[][] = [[]]
  let ended = false
  for (const node of childrenOf(run)) {
    if (nameOf(node) === 'w:rPr') continue
    const mark = isNoteMark(node)
    if (mark || ended) parts.push([])
    parts.at(-1)!.push(node)
    if (mark || ended)
      ended = mark && !/^(?:1|true|on)$/.test(attrsOf(node)['w:customMarkFollows'] ?? '')
  }
  return parts
    .filter((nodes) => nodes.length > 0)
    .map((nodes) => ({ ...run, 'w:r': [...rPr, ...nodes] }))
}
