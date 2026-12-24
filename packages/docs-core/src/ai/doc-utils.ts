// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

/** ProseMirror positions of a top-level child index range */
export function blockRangePositions(
  editor: Editor,
  startIndex: number,
  endIndex: number,
): { from: number; to: number } {
  const doc = editor.state.doc
  let from = 0
  let to = 0
  let index = 0
  doc.forEach((node, offset) => {
    if (index === startIndex) from = offset
    if (index === endIndex) to = offset + node.nodeSize
    index++
  })
  return { from, to }
}

// ---- tracked deletions (pending revisions are not current content) ----

const hasDelMark = (node: ProseMirrorNode) => node.marks.some((m) => m.type.name === 'del')

/** block text as it reads once pending tracked deletions are applied (textContent minus del runs) */
export function liveText(node: ProseMirrorNode): string {
  if ((node.attrs?.blockRevision as { kind?: string } | null)?.kind === 'del') return ''
  let out = ''
  const walk = (child: ProseMirrorNode): void => {
    if (hasDelMark(child)) return
    if (child.isText) out += child.text ?? ''
    else if (child.isLeaf) out += child.type.spec.leafText?.(child) ?? ''
    else child.forEach(walk)
  }
  node.forEach(walk)
  return out
}

/** length-preserving lowercase: chars whose lowercase grows ('İ' → 'i̇') stay as-is so match offsets never shift */
export function foldCase(s: string): string {
  let out = ''
  for (const ch of s) {
    const lower = ch.toLowerCase()
    out += lower.length === ch.length ? lower : ch
  }
  return out
}

/** A paragraph's live text with each character's offset in it; -1 for an inline object's stand-in text. */
export function liveChars(block: ProseMirrorNode): { text: string; at: number[] } {
  let text = ''
  const at: number[] = []
  block.descendants((child, pos) => {
    if (hasDelMark(child)) return false
    const part = child.isText
      ? (child.text ?? '')
      : child.isLeaf
        ? (child.type.spec.leafText?.(child) ?? '')
        : ''
    for (let i = 0; i < part.length; i++) at.push(child.isText ? pos + i : -1)
    text += part
    return true
  })
  return { text, at }
}

/**
 * Where `needle` stands in a paragraph's live text: what an `occurrence` counts, for find_text,
 * setLink and add_comment alike. Offsets in the paragraph; -1 where it overlaps an inline object.
 */
export function liveMatches(
  block: ProseMirrorNode,
  needle: string,
  matchCase = true,
): Array<{ from: number; to: number }> {
  const { text, at } = liveChars(block)
  const fold = matchCase ? (s: string) => s : foldCase
  const [hay, wanted] = [fold(text), fold(needle)]
  const found: Array<{ from: number; to: number }> = []
  for (let i = hay.indexOf(wanted); i !== -1; i = hay.indexOf(wanted, i + wanted.length)) {
    const places = at.slice(i, i + wanted.length)
    found.push(
      places.includes(-1) ? { from: -1, to: -1 } : { from: places[0]!, to: places.at(-1)! + 1 },
    )
  }
  return found
}

/**
 * The whole block is a pending deletion revision (struck through in the editor).
 * Checked structurally, not by text length: atom leaves (inline formulas, ruby)
 * carry no textContent, so a live formula must still count as live content.
 */
export function isTrackedDeleted(node: ProseMirrorNode): boolean {
  if ((node.attrs?.blockRevision as { kind?: string } | null)?.kind === 'del') return true
  let hasContent = false
  let hasLive = false
  node.descendants((child) => {
    if (child.isText || (child.isInline && child.isLeaf)) {
      hasContent = true
      if (!hasDelMark(child)) hasLive = true
    }
  })
  return !hasLive && (hasContent || !!node.attrs?.paraMarkDel)
}
