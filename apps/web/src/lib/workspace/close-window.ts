// SPDX-License-Identifier: Apache-2.0
// The desktop window's close (docs/spec/desktop-electron.md, Unsaved changes on close): loaded
// only when the window is asked to close, so the web app's first open carries none of it.
import { askConfirm } from '../dialogs.svelte'
import { t } from '../../i18n/runtime.svelte'
import { closeTab } from './tabs'
import { findTab, prepareReload, workspace, type Tab } from './state.svelte'

/** A save writing this long without ending asks before the close goes on (A save that never ends). */
const SAVE_WAIT_MS = 10_000

/**
 * Each tab with unsaved changes asks as its own close does; Cancel, or a save that did not
 * happen, keeps the window. Then the tab list is stored as the window leaves it.
 */
export async function closeUnsavedTabs(): Promise<boolean> {
  for (const tab of workspace.tabs.filter((tab) => tab.dirty)) {
    // closeTab refuses a tab whose save is running, without a word: the close would do nothing
    if (!(await untilSaveEnds(tab, () => !tab.saveRunning))) return closeWhileSaving(tab)
    if (!tab.dirty) continue
    const closing = closeTab(tab)
    let settled = false
    const settle = () => (settled = true)
    closing.then(settle, settle)
    if (!(await untilSaveEnds(tab, () => settled))) return closeWhileSaving(tab)
    await closing
    if (findTab(tab.id)) return false
  }
  await prepareReload()
  return true
}

/**
 * True once `done()` holds; false once the tab has been writing for SAVE_WAIT_MS in a row.
 * Only `saving` counts: a Save As dialog or file picker open (`saveOpen`) waits for the user.
 */
async function untilSaveEnds(tab: Tab, done: () => boolean): Promise<boolean> {
  let since = Date.now()
  while (!done()) {
    if (!tab.saving) since = Date.now()
    else if (Date.now() - since >= SAVE_WAIT_MS) return false
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return true
}

async function closeWhileSaving(tab: Tab): Promise<boolean> {
  const close = await askConfirm({
    message: t('closeWindowSaveStuck', { name: tab.title }),
    confirm: t('linkedCloseAnyway'),
  })
  if (close) await prepareReload()
  return close
}
