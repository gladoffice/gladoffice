// SPDX-License-Identifier: Apache-2.0
// An assistant's batch as one undo step (docs/spec/image-editor.md, The selection is part of the
// history): undo and redo bring back the selection, active layer and paint target from around the
// whole batch, not from around its last part.
import type { PictureDoc } from '../doc'
import { group } from '../doc-steps'
import type { Key } from '../i18n'

export async function batchStep(
  doc: PictureDoc,
  label: Key,
  change: () => Promise<void>,
  commit?: (write: () => void) => void,
) {
  const place = () => ({
    selection: doc.selection,
    active: doc.active,
    target: doc.target,
    chosen: doc.chosen,
  })
  let before = place()
  // taken again once what was pending is applied
  const run = () => ((before = place()), change())
  const step = await group(doc, label, run, 'AI', commit) // M: move to the dictionary
  if (step) {
    const { undo, redo } = step
    const after = place()
    step.undo = () => (undo(), Object.assign(doc, before))
    step.redo = () => (redo(), Object.assign(doc, after))
  }
  // a selection made alone is no step: the next step's undo comes back to it
  else doc.recordedSelection = doc.selection
  return step
}
