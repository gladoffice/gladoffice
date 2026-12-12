// SPDX-License-Identifier: Apache-2.0
import type { PictureDoc } from './doc'

/** Reach the clicked history position within a single document command. */
export function jump(doc: PictureDoc, revision: number): void {
  if (!doc.mayWrite()) return
  const history = doc.history
  const target =
    revision === history.baseRevision
      ? 0
      : history.steps.findIndex((step) => history.revisionOf(step) === revision) + 1
  if (!target && revision !== history.baseRevision) return
  while (doc.history.position > target) doc.undo()
  while (doc.history.position < target) doc.redo()
}
