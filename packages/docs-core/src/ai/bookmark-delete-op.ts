// SPDX-License-Identifier: Apache-2.0
// deleteBookmark (docs/spec/docs-shared-agent.md, Editor commands as tools): Insert › Bookmark ›
// Delete. Loaded on use with the other more-ops (more-op-catalog.ts).
import type { MoreOpRun } from './more-op-catalog'
import { validateShape } from './ops/validate'
import { markChanged } from './ops/targets'
import { deleteBookmark, userBookmarks } from '../editor/bookmarks'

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
    const pos = deleteBookmark(tr, name)
    if (pos === undefined) {
      const known = userBookmarks(tr.doc)
      throw new Error(
        `deleteBookmark: no bookmark named "${name}"${known.length ? `; bookmarks in the document: ${known.slice(0, 20).join(', ')}` : '; the document has no bookmarks'}`,
      )
    }
    markChanged(tr, pos, env.ctx)
    return { op: 'deleteBookmark', matched: 1, changed: 1, skippedProtected: 0, detail: name }
  },
}
