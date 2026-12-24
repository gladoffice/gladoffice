// SPDX-License-Identifier: Apache-2.0
import { changedParts } from '@gladoffice/platform/agent-surface'
import type { editor } from '../store/editorStore.svelte'
import { editStamp } from '../store/edit-stamp'
import { withoutGenerated } from '../site/standard'
import type { ArtboardDocument } from '../types'

type Store = typeof editor

/** what the design holds, for the gate of the AI's edits (docs/spec/agent-rpc.md, Places) */
export const designContent = (store: Store) => [store.opened, editStamp(store.doc)]

/**
 * The pages that changed since the edit of `stamp`, as the reads show them; '' when that state
 * left the history, or when more than the pages changed.
 */
export function changedPages(
  store: Store,
  stamp: unknown,
  describe: (page: number) => unknown,
): string {
  const found = [...store.past, ...store.future].find((doc) => editStamp(doc) === stamp)
  if (!found) return ''
  const before = withoutGenerated(found)
  const now = store.documentNow
  const rest = (doc: ArtboardDocument) => ({ ...doc, pages: null, updatedAt: 0 })
  const [was, is] = [rest(before), rest(now)] as Record<string, unknown>[]
  if (Object.keys({ ...was, ...is }).some((key) => was![key] !== is![key])) return ''
  return changedParts(before.pages, now.pages, (page) => {
    const index = now.pages.indexOf(page)
    return index < 0 ? `page ${page.id}` : JSON.stringify(describe(index))
  })
}
