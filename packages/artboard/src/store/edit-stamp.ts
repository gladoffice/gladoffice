// SPDX-License-Identifier: Apache-2.0
import { COMPARED, documentEdits, type DocumentEdits } from '@gladoffice/platform/document-edits'
import { produce } from 'immer'
import type { ArtboardDocument } from '../types'
import type { editor } from './editorStore.svelte'

/** the stamp of the edit a late part joined, by the document as the part left it */
const joined = new WeakMap<ArtboardDocument, number>()

/** the stamp of the last edit someone made: a late part of it is no edit of anybody's */
export const editStamp = (doc: ArtboardDocument) => joined.get(doc) ?? doc.updatedAt

/** `now` is `was` after a sync that is no edit (text measured): the late part stays none */
export function synced(was: ArtboardDocument, now: ArtboardDocument) {
  const stamp = joined.get(was)
  if (stamp !== undefined) joined.set(now, stamp)
}

/** `now`: `was` with a late part of an edit already made (template music, a page made by itself) */
export function amended(was: ArtboardDocument, now: ArtboardDocument): ArtboardDocument {
  const doc = produce(now, (d) => void (d.updatedAt = Math.max(Date.now(), was.updatedAt + 1)))
  joined.set(doc, editStamp(was))
  return doc
}

/**
 * The design's changes. Each call looks at the design first, so that a change counts before the
 * editor's effect has told of it.
 */
export function designEdits(
  store: Pick<typeof editor, 'doc' | 'dirty' | 'opened'>,
  ...context: Parameters<typeof documentEdits>
): () => DocumentEdits {
  const edits = documentEdits(...context)
  let { opened } = store
  let counted: number | undefined
  let made = editStamp(store.doc)
  return () => {
    const { doc, dirty } = store
    if (opened !== store.opened) edits.replaced()
    opened = store.opened
    // as it opened, and what joins it unedited (video.md, 1), is revision 0
    if (!dirty || doc.updatedAt === counted) return edits
    counted = doc.updatedAt
    const before = made
    made = editStamp(doc)
    if (made === before) edits.nobody('late template part')
    else edits.changed(COMPARED)
    return edits
  }
}
