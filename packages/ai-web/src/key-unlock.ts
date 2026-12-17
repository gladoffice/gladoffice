// SPDX-License-Identifier: Apache-2.0
// The passphrase dialog of a sealed key (docs/spec/ai.md, Encrypt the API key with a
// passphrase), loaded on the first keyed request that needs it, in the shell only.
import { mount, unmount } from 'svelte'
import { normalizeLang } from '@gladoffice/i18n'
import { aiSettingsStrings } from './provider-problems'
import KeyUnlockDialog from './KeyUnlockDialog.svelte'

/**
 * Shows the dialog until `check` accepts a passphrase (true) or the user cancels (false).
 * A wrong passphrase keeps it open and says so.
 */
export async function askPassphrase(
  check: (passphrase: string) => Promise<boolean>,
): Promise<boolean> {
  const strings = await aiSettingsStrings(normalizeLang(document.documentElement.lang))
  return new Promise((resolve) => {
    const dialog = mount(KeyUnlockDialog, {
      target: document.body,
      props: {
        strings,
        check,
        done: (unlocked: boolean) => {
          void unmount(dialog)
          resolve(unlocked)
        },
      },
    })
  })
}
