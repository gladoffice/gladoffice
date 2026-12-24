// SPDX-License-Identifier: Apache-2.0
import { documentEdits, type DocumentEdits } from '@gladoffice/platform/document-edits'
import type { SceneDoc } from './doc'

/** The scene's changes: every history step, an undo and a redo included, by its nodes. */
export function sceneEdits(
  doc: Pick<SceneDoc, 'stepId' | 'onChange'>,
  ...context: Parameters<typeof documentEdits>
): DocumentEdits {
  const edits = documentEdits(...context)
  let at = doc.stepId
  doc.onChange(({ ids }) => {
    // a step's id is higher than those before it
    const undone = doc.stepId < at ? 'undone: ' : ''
    at = doc.stepId
    edits.changed(undone + (ids.join(', ') || 'the scene'))
  })
  return edits
}
