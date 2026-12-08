// SPDX-License-Identifier: Apache-2.0
// deleteBookmark (docs/spec/docs-shared-agent.md, Editor commands as tools): Insert › Bookmark ›
// Delete. Loaded on use with the other more-ops (more-op-catalog.ts).
import type { MoreOpRun } from './more-op-catalog'
import { validateShape } from './ops/validate'
import { markChanged } from './ops/targets'
import { bookmarkNames, userBookmarks, type BookmarkHit } from './field-ops'

export const DELETE_BOOKMARK_SIGNATURE =
  '{ op: "deleteBookmark", name }  // Insert › Bookmark › Delete: removes the bookmark (an unknown name lists the document\'s bookmarks); REF / PAGEREF fields that point at it keep their last text, as in Word'

/** the name leaves its paragraph; a REF to it stays, as in Word */
export const DELETE_BOOKMARK_RUN: MoreOpRun = {
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (typeof op.name !== 'string' || !op.name) return `${where}: name must be the bookmark's name`
    return null
  },
  apply(op, env) {
    const { tr } = env
    const name = String(op.name)
    let hit: BookmarkHit | null = null
    tr.doc.descendants((node, pos) => {
      if (!hit && bookmarkNames(node, 'bookmarks').includes(name)) hit = { node, pos }
      return !hit
    })
    if (!hit) {
      const known = userBookmarks(tr.doc)
      throw new Error(
        `deleteBookmark: no bookmark named "${name}"${known.length ? `; bookmarks in the document: ${known.slice(0, 20).join(', ')}` : '; the document has no bookmarks'}`,
      )
    }
    const { node, pos } = hit as BookmarkHit
    const rest = bookmarkNames(node, 'bookmarks').filter((n) => n !== name)
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, bookmarks: rest.length ? rest : null })
    markChanged(tr, pos, env.ctx)
    return { op: 'deleteBookmark', matched: 1, changed: 1, skippedProtected: 0, detail: name }
  },
}
