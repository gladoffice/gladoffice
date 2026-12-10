// SPDX-License-Identifier: Apache-2.0
// When the desktop app's two update questions show (docs/spec/desktop-electron.md, First run
// and Ask me); their dialogs load on use.
import { asksFirstRun, listenForUpdates, updateInfo } from './desktop-updates'
import { workspace } from './workspace.svelte'

export const updatePrompts = $state<{
  /** the first-run question waits to be asked in this run */
  firstRun: boolean
  /** the version an Ask me check found */
  ready: string | undefined
}>({ firstRun: false, ready: undefined })

export const firstRunDue = () => updatePrompts.firstRun && workspace.active === 'home'

export async function askFirstRunIfUnanswered(): Promise<void> {
  if (asksFirstRun(await updateInfo())) updatePrompts.firstRun = true
}

export const followUpdates = (show: Parameters<typeof listenForUpdates>[0]) =>
  listenForUpdates(show, (version) => (updatePrompts.ready = version))
