// SPDX-License-Identifier: Apache-2.0
// The desktop window's close (docs/spec/desktop-electron.md, Unsaved changes on close): loaded
// only when the window is asked to close, so the web app's first open carries none of it.
import { anyOpen, askConfirmAnswer, dialogs } from '../dialogs.svelte'
import { t } from '../../i18n/runtime.svelte'
import '../../i18n/en-late'
import { closeTab } from './tabs'
import { findTab, prepareReload, workspace, type Tab } from './state.svelte'

/** How long a save may work unwatched before the close asks (A save that never ends). */
const SAVE_WAIT_MS = 10_000

/**
 * Each tab with unsaved changes or a running action asks as its own close does; Cancel, or a
 * save that did not happen, keeps the window. Then the tab list is stored as the window leaves it.
 */
export async function closeUnsavedTabs(): Promise<boolean> {
  for (const tab of workspace.tabs.filter((tab) => tab.dirty || tab.busy)) {
    // closeTab refuses a tab whose save is running, without a word: the close would do nothing
    const before = await waitForSave(tab, () => !tab.saveRunning)
    if (before === 'cancel') return false
    if (before === 'skip' || !(tab.dirty || tab.busy)) continue
    let given = false
    let settled = false
    const closing = closeTab(tab, { canClose: () => !given })
    const settle = () => (settled = true)
    closing.then(settle, settle)
    const during = await waitForSave(tab, () => settled)
    if (during !== 'done') {
      // a save that ends after the user answered never closes the tab behind their back
      given = true
      if (during === 'cancel') return false
      continue
    }
    await closing
    if (findTab(tab.id)) return false
  }
  await prepareReload()
  return true
}

/**
 * Until `done()`: 'done'. A save that has worked SAVE_WAIT_MS with no dialog of ours open and
 * the window focused (a native file picker takes the focus) asks; Close anyway is 'skip', no
 * is 'cancel', and a save that ends first takes the question back.
 */
async function waitForSave(tab: Tab, done: () => boolean): Promise<'done' | 'skip' | 'cancel'> {
  let since = Date.now()
  let question: { answer?: boolean; withdraw(): void } | undefined
  while (!done()) {
    if (question?.answer !== undefined) return question.answer ? 'skip' : 'cancel'
    if (!question && (!tab.saveRunning || anyOpen() || !document.hasFocus())) since = Date.now()
    else if (!question && Date.now() - since >= SAVE_WAIT_MS) question = askCloseWhileSaving(tab)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  question?.withdraw()
  return 'done'
}

function askCloseWhileSaving(tab: Tab): { answer?: boolean; withdraw(): void } {
  const question: { answer?: boolean; withdraw(): void } = { withdraw: () => {} }
  void askConfirmAnswer({
    message: t('closeWindowSaveStuck', { name: tab.title }),
    confirm: t('linkedCloseAnyway'),
  }).then((answer) => (question.answer = answer === true))
  const shown = dialogs.confirm?.answer
  question.withdraw = () => {
    if (shown && dialogs.confirm?.answer === shown) shown(undefined)
  }
  return question
}
