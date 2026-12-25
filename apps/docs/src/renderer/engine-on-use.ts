// SPDX-License-Identifier: Apache-2.0
/**
 * The engine functions the page needs only on use, as one lazy module: a parse the worker
 * cannot do (it has a copy of its own), the preview of changed styles, and Replace All outside
 * the body.
 */
import { replaceOutside, type FindHits } from '@gladoffice/docx-engine'
import { opHits } from '@gladoffice/docs-core/ai/find-replace-op'
import type { Op } from '@gladoffice/docs-core/ai/ops'
import { t } from '@gladoffice/docs-core/i18n/locale'
import type { FileActionContext } from './file-actions'
import { currentDocGeneration } from './file-load'
import { asOneStep, rewriteElsewhere } from './settle-elsewhere'

export {
  buildBlankDocx,
  parseDocx,
  previewFontSettings,
  setAltChunkHtmlConverter,
  settleOutside,
} from '@gladoffice/docx-engine'

export async function replaceElsewhere(file: FileActionContext, hits: FindHits, author?: string) {
  let count = 0
  const tr = await rewriteElsewhere(file, async (bytes, kept) => {
    const done = await replaceOutside(bytes, hits, author, kept)
    count = done?.count ?? 0
    return done && done.bytes
  })
  return { tr, count }
}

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
      count = done.count
      return done.tr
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
