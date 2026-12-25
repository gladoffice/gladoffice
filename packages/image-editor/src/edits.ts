// SPDX-License-Identifier: Apache-2.0
import { documentEdits, type DocumentEdits } from '@gladoffice/platform/document-edits'
import type { PictureDoc } from './doc'
import { en } from './i18n'

/**
 * The changes of a picture (docs/spec/agent-rpc.md, Places): each move of its history, an undo and
 * a redo included, and none for a change no saved byte holds. The function looks at the history
 * first, so it is called on every change.
 */
export function pictureEdits(
  doc: PictureDoc,
  ...context: Parameters<typeof documentEdits>
): () => DocumentEdits {
  const { history } = doc
  const edits = documentEdits(...context)
  let at = history.savedRevision
  let { position } = history
  return () => {
    const undone = history.position < position ? history.steps[history.position] : undefined
    position = history.position
    if (history.savedRevision === at) return edits
    at = history.savedRevision
    const step = undone ?? history.steps[position - 1]
    const what = step ? `${en[step.label]}, layer "${step.layer}"` : 'the picture, started again'
    edits.changed(undone ? `undone: ${what}` : what)
    return edits
  }
}
