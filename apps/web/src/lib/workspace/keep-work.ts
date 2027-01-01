// SPDX-License-Identifier: Apache-2.0
// Before an editor runs a file's own script, which may hang the page and every tab with it
// (docs/spec/quality.md, Recovery copies).
import { t } from '../../i18n/runtime.svelte'
import { notify } from '../notices.svelte'
import { copyHidden, unsavedEdit } from './save'
import { scheduleSession, workspace } from './state.svelte'

/** Every tab's unsaved work in its recovery copy, stored; false, with a notice, when one's is not. */
export async function keepWork(): Promise<boolean> {
  const kept = await Promise.all(
    workspace.tabs.map(async (tab) => {
      // a failure told before is told again: it is why the script does not run
      tab.lastAutosaveError = undefined
      await copyHidden(tab)
      // the copy of a file edited in another window is that window's
      if (tab.closed || tab.openElsewhere || !unsavedEdit(tab)) return true
      if (!tab.lastAutosaveError)
        notify(() => t('recoveryFailed', { name: tab.title, error: t('editorNotReady') }), true)
      return false
    }),
  )
  await scheduleSession(true)
  return kept.every(Boolean)
}
