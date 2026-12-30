// SPDX-License-Identifier: Apache-2.0
import type { Node } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { addBookmark } from './bookmarks'

/** the end of a caption's number, its first SEQ field that shows; 0 in any other paragraph */
function numberEnd(paragraph: Node): number {
  let end = 0
  let field: unknown = null
  paragraph.forEach((child, offset) => {
    const { instr = '', fieldId } =
      child.marks.find((mark) => mark.type.name === 'instrField')?.attrs ?? {}
    const id = fieldId ?? instr
    if (end ? id === field : /^\s*SEQ\b(?!.*\\h\b)/i.test(instr)) {
      field = id
      end = offset + child.nodeSize
    } else if (end) field = null
  })
  return end
}

/**
 * A new bookmark on the selected words, or on the whole paragraph of a caret; in a caption then on
 * its label and number, as Word's own caption bookmarks, so that a REF field shows those.
 */
export function newBookmark(tr: Transaction, from: number, to: number, name: string): void {
  const at = tr.doc.resolve(from)
  const end = from === to ? numberEnd(at.parent) : 0
  if (end) addBookmark(tr, at.start(), at.start() + end, name)
  else addBookmark(tr, from, to, name)
}
