// SPDX-License-Identifier: Apache-2.0
// The commands of the shell's menus, which load Google Drive's part on the first use.
import type { Tab } from '../lib/workspace/state.svelte'
import { cloudHere } from './here'

export async function openFromCloud(): Promise<void> {
  if (cloudHere) await (await import('./shell')).openFromCloud()
}
export async function saveToCloud(tab: Tab): Promise<void> {
  if (cloudHere) await (await import('./shell')).saveToCloud(tab)
}

/** What a save asks and reads when its file changed in Drive; named here for the dead-code check. */
export const changedInCloud = () =>
  import('./shell').then(({ askChangedInCloud, askPlace, replacedInCloud }) => ({
    askChangedInCloud,
    askPlace,
    replacedInCloud,
  }))
