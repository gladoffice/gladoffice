// SPDX-License-Identifier: Apache-2.0
// The desktop window's close (docs/spec/desktop-electron.md, Unsaved changes on close): loaded
// only when the window is asked to close, so the web app's first open carries none of it.
import { closeTab } from './tabs'
import { findTab, prepareReload, workspace } from './state.svelte'

/**
 * Each tab with unsaved changes asks as its own close does; Cancel, or a save that did not
 * happen, keeps the window. Then the tab list is stored as the window leaves it.
 */
export async function closeUnsavedTabs(): Promise<boolean> {
  for (const tab of workspace.tabs.filter((tab) => tab.dirty)) {
    // closeTab refuses a tab whose save is running, without a word: the close would do nothing
    while (tab.saveRunning) await new Promise((resolve) => setTimeout(resolve, 100))
    if (!tab.dirty) continue
    await closeTab(tab)
    if (findTab(tab.id)) return false
  }
  await prepareReload()
  return true
}
