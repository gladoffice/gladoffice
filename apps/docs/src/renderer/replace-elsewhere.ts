// SPDX-License-Identifier: Apache-2.0
/** Replace All outside the body, loaded on use. */
import { replaceOutside, type FindHits } from '@gladoffice/docx-engine'
import { opHits } from '@gladoffice/docs-core/ai/find-replace-op'
import type { Op } from '@gladoffice/docs-core/ai/ops'
import { t } from '@gladoffice/docs-core/i18n/locale'
import type { FileActionContext } from './file-actions'
import { currentDocGeneration } from './file-load'
import { asOneStep, rewriteElsewhere } from './settle-elsewhere'

export const replaceElsewhere = (file: FileActionContext, hits: FindHits, author?: string) =>
  rewriteElsewhere(file, null, (bytes, kept) => replaceOutside(bytes, hits, author, kept))

/** The Find panel's Replace All outside the body. */
export async function replaceAllElsewhere(
  file: () => FileActionContext,
  op: Omit<Op, 'op'>,
  joins: boolean,
): Promise<number> {
  const editor = file().editor!
  const { enabled, author } = editor.storage.trackChanges
  const generation = currentDocGeneration(editor)
  const { doc } = editor.state
  const hits = opHits({ op: 'findReplace', ...op }, editor.schema)
  let count = 0
  try {
    const tr = await asOneStep(file, async (draft) => {
      const done = await replaceElsewhere(draft, hits, enabled ? author : undefined)
      count = done?.count ?? 0
      return done && done.tr
    })
    if (!tr || !editor.isEditable || generation !== currentDocGeneration(editor)) return 0
    if (joins && tr.before === doc) tr.setMeta('appendedTransaction', tr)
    editor.view.dispatch(tr)
    return count
  } catch (error) {
    file().setStatus(t('appOpenFailed', { error: (error as Error).message }))
    return 0
  }
}
