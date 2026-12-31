// SPDX-License-Identifier: Apache-2.0
import { isFiniteNumber } from '../export/glad-strict'
import type { CanvasElement, Page } from '../types'
import { uid } from './id'

/** a review comment on a page (docs/spec/editors.md, Comments) */
export interface PageComment {
  id: string
  author: string
  text: string
  /** ISO time */
  at: string
  /** where its badge sits, page px */
  x: number
  y: number
  /** a reply: the id of its thread's first comment (it sits at that comment's place) */
  parent?: string
  /** a thread's first comment: the thread is resolved */
  resolved?: true
  /** of a PowerPoint 365 thread, which the .pptx keeps in a part of its own that a save leaves as
   * it is; not in a `.glad`, where the comment is an ordinary one */
  readOnly?: true
}

/**
 * Comment threads (docs/spec/editors/design-formatting.md, Comments › Threads): a reply names
 * its thread's first comment as `parent`. Shared by the pane, the store and the agent's
 * comment ops, so a thread is deleted the same way everywhere.
 */

/** a page's threads in order: each first comment with its replies */
export function commentThreads(
  comments: readonly PageComment[],
): { root: PageComment; replies: PageComment[] }[] {
  const ids = new Set(comments.map((c) => c.id))
  // a reply whose thread is gone shows as a thread of its own
  const roots = comments.filter((c) => !c.parent || !ids.has(c.parent))
  return roots.map((root) => ({
    root,
    replies: comments.filter((c) => c !== root && c.parent === root.id),
  }))
}

/** the first comment of `comment`'s thread */
export function threadRoot(comments: readonly PageComment[], comment: PageComment): PageComment {
  return (comment.parent && comments.find((c) => c.id === comment.parent)) || comment
}

/** A page's comments as the `.glad` reader keeps them (mutates `p`, a page's raw JSON). */
export function sanitizeComments(p: Record<string, unknown>): void {
  if (p.comments === undefined) return
  if (!Array.isArray(p.comments)) return void delete p.comments
  const ok = (c: Record<string, unknown>) =>
    !!c &&
    typeof c.id === 'string' &&
    typeof c.author === 'string' &&
    typeof c.text === 'string' &&
    typeof c.at === 'string' &&
    isFiniteNumber(c.x) &&
    isFiniteNumber(c.y) &&
    Math.abs(c.x) <= 50000 &&
    Math.abs(c.y) <= 50000
  const kept = (p.comments as Record<string, unknown>[]).filter(ok)
  // a reply names its thread; a resolved thread is true only
  for (const c of kept) {
    if (c.parent !== undefined && typeof c.parent !== 'string') delete c.parent
    if (c.resolved !== undefined && c.resolved !== true) delete c.resolved
    delete c.readOnly
  }
  if (kept.length) p.comments = kept
  else delete p.comments
}

/** Deletes a comment from `page`, a thread's first comment with its replies (mutates `page`). */
export function deleteComment(page: Page, id: string): void {
  const rest = (page.comments ?? []).filter((c) => c.id !== id && c.parent !== id)
  if (rest.length) page.comments = rest
  else delete page.comments
}

/** Posts a comment at the corner of `by`, else staggered from the page's corner (mutates `page`). */
export function addComment(page: Page, author: string, text: string, by?: CanvasElement): void {
  const n = page.comments?.length ?? 0
  const at = by ? { x: by.x + by.width, y: by.y } : { x: 20 + (n % 8) * 24, y: 20 + (n % 8) * 24 }
  page.comments = [
    ...(page.comments ?? []),
    { id: uid(), author, text, at: new Date().toISOString(), ...at },
  ]
}
