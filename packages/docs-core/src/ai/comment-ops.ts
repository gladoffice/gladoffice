// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Anchor resolution for the add_comment tool: a block index plus an optional
 * exact text match inside that block, turned into a document range the
 * comment mark can cover. Matching runs over the same live text the block
 * list shows (pending tracked deletions skipped), so a span copied from
 * read_blocks resolves to the visible run.
 */
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { CommentInfo } from '@gladoffice/docx-engine'
import { blockNumber } from './block-numbers'
import { liveChars, liveMatches, liveText } from './doc-utils'

export interface CommentAnchorInput {
  blockIndex: unknown
  text?: unknown
  occurrence?: unknown
}

export type AnchorResolution = { from: number; to: number; excerpt: string } | { error: string }

/** first paragraph inside a container block that still has live text; its content start position */
function firstTextParagraph(
  block: ProseMirrorNode,
  blockStart: number,
): { node: ProseMirrorNode; start: number } | null {
  let found: { node: ProseMirrorNode; start: number } | null = null
  block.descendants((child, pos) => {
    if (found) return false
    if (child.isTextblock) {
      if (liveChars(child).at.some((at) => at >= 0)) {
        found = { node: child, start: blockStart + pos + 1 }
      }
      return false
    }
    return true
  })
  return found
}

export function resolveCommentAnchor(editor: Editor, input: CommentAnchorInput): AnchorResolution {
  const doc = editor.state.doc
  const count = doc.childCount
  const index = Number(input.blockIndex)
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    return {
      error: `blockIndex must be an integer between 0 and ${count - 1} (the document has ${count} blocks)`,
    }
  }
  const block = doc.child(index)
  const number = blockNumber(doc, index)
  const blockStart = doc.resolve(0).posAtIndex(index) + 1
  const noText = input.text === undefined || input.text === null || input.text === ''
  // a table or other container anchors to its first paragraph: one range per id,
  // Word keeps only one commentRangeStart/End pair per comment
  const anchorBlock = block.isTextblock
    ? { node: block, start: blockStart }
    : firstTextParagraph(block, blockStart)
  const chars = anchorBlock ? liveChars(anchorBlock.node).at.filter((at) => at >= 0) : []
  if (!anchorBlock || !chars.length) {
    return {
      error: `block ${number} (${block.type.name}) has no text to anchor a comment to; pick a block with text`,
    }
  }
  if (noText) {
    return {
      from: anchorBlock.start + chars[0]!,
      to: anchorBlock.start + chars.at(-1)! + 1,
      excerpt: liveText(anchorBlock.node),
    }
  }
  if (typeof input.text !== 'string') return { error: 'text must be a string' }
  if (!block.isTextblock) {
    return {
      error: `block ${number} is a ${block.type.name}; omit text to anchor the comment to its first paragraph`,
    }
  }
  const needle = input.text
  const hits = liveMatches(block, needle)
  if (hits.length === 0) {
    const holders: number[] = []
    doc.forEach((other, _, i) => {
      if (other.isTextblock && liveMatches(other, needle).length) holders.push(blockNumber(doc, i))
    })
    const where = holders.length
      ? `; it is in block ${holders.slice(0, 5).join(', ')}${holders.length > 5 ? ', …' : ''}`
      : '; text must match exactly'
    return { error: `block ${number} does not contain "${clipText(needle)}"${where}` }
  }
  const occurrence = input.occurrence === undefined ? undefined : Number(input.occurrence)
  if (occurrence !== undefined && (!Number.isInteger(occurrence) || occurrence < 1)) {
    return { error: 'occurrence must be a positive integer (1 = first match)' }
  }
  if (hits.length > 1 && occurrence === undefined) {
    return {
      error: `"${clipText(needle)}" occurs ${hits.length} times in block ${number}; set occurrence (1-${hits.length}) to pick one`,
    }
  }
  const pick = occurrence ?? 1
  if (pick > hits.length) {
    return {
      error: `occurrence ${pick} is out of range: "${clipText(needle)}" occurs ${hits.length} time(s) in block ${number}`,
    }
  }
  const { from, to } = hits[pick - 1]!
  if (from < 0) {
    return {
      error: `"${clipText(needle)}" overlaps an inline object (formula or ruby); anchor to plain text`,
    }
  }
  return { from: blockStart + from, to: blockStart + to, excerpt: needle }
}

/** Replies of a thread root, in file order. */
export function repliesOf(comments: CommentInfo[], id: string): CommentInfo[] {
  return comments.filter((c) => c.parentId === id)
}

function clipText(s: string, max = 60): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

export const clipExcerpt = (text: string): string => clipText(text.replace(/\s+/g, ' ').trim(), 80)
