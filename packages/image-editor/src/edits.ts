// SPDX-License-Identifier: Apache-2.0
import { documentEdits, type DocumentEdits } from '@gladoffice/platform/document-edits'
import type { PictureDoc } from './doc'
import type { Step } from './history'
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
  const place = ({ label, layer }: Step) => `${en[label]}, layer "${layer}"`
  const steps = () =>
    new Map(
      history.steps
        .slice(0, history.position)
        .filter((step) => !step.noPixels)
        .map((step) => [history.revisionOf(step), step]),
    )
  let at = history.savedRevision
  let known = steps()
  return () => {
    if (history.savedRevision === at) return edits
    at = history.savedRevision
    const [was, is] = [known, (known = steps())]
    const missing = (all: typeof was, from: typeof was) =>
      [...all].flatMap(([revision, step]) => (from.has(revision) ? [] : place(step)))
    const came = missing(is, was)
    const said = came.length ? came : missing(was, is).map((gone) => `undone: ${gone}`)
    edits.changed(said.join('; ') || 'the picture, started again')
    return edits
  }
}
