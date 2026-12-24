// SPDX-License-Identifier: Apache-2.0
// What an export hands to a reader (docs/spec/docs-export-lifecycle.md, What an export leaves
// out), shared by Docs and the CLI.
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { NoteKind } from './note-format'

interface ContentNode {
  type?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: ContentNode[]
}

/** Text Word hides (w:vanish, its style's included). */
const isHidden = (node: ContentNode): boolean =>
  !!node.marks?.some((mark) => mark.type === 'docTextStyle' && mark.attrs?.vanish)

const isDeleted = (node: ContentNode): boolean =>
  !!node.marks?.some((mark) => mark.type === 'del') ||
  ['blockRevision', 'rowRevision', 'cellRevision'].some(
    (key) => (node.attrs?.[key] as { kind?: string } | null | undefined)?.kind === 'del',
  ) ||
  (node.type === 'docTable' && !!node.content?.length && node.content.every(isDeleted))

export const hasHiddenText = (node: ContentNode): boolean =>
  isHidden(node) || !!node.content?.some(hasHiddenText)

/** The node's content as a reader gets it: without tracked deletions and hidden text. */
export function readerContent<T extends ContentNode>(node: T): T {
  if (!node.content) return node
  return {
    ...node,
    content: node.content
      .filter((child) => !isHidden(child) && !isDeleted(child))
      .map(readerContent),
  }
}

/** The document's notes, whose text stands outside its content. */
export type DocumentNotes = Partial<Record<NoteKind, { id: string; text: string }[]>>

/** The notes whose marks stand in the content, as `kind:id`. */
const noteKeys = (node: ContentNode): string[] =>
  node.type === 'docNoteRef'
    ? [`${node.attrs?.kind}:${node.attrs?.id}`]
    : (node.content ?? []).flatMap(noteKeys)

/** The notes an export leaves out with their marks, as `kind:id`. */
export function notesLeftOut(document: ContentNode): Set<string> {
  const shown = new Set(noteKeys(readerContent(document)))
  return new Set(noteKeys(document).filter((key) => !shown.has(key)))
}

/**
 * The notes as an HTML list after the body, each linked back to its reference mark
 * (`ref-<anchor>`); the anchor is the label unless labels can repeat.
 */
export function notesHtml(notes: { label: string; anchor?: string; text: string }[]): string {
  if (notes.length === 0) return ''
  const items = notes.map(({ label, anchor = label, text }) => {
    const key = escapeMarkup(anchor)
    return (
      `<li id="note-${key}"><a href="#ref-${key}">${escapeMarkup(label)}</a>. ` +
      `${escapeMarkup(text).replace(/\n/g, '<br>')}</li>`
    )
  })
  return `\n<hr>\n<ol class="notes" style="list-style:none;padding-left:0">\n${items.join('\n')}\n</ol>`
}
