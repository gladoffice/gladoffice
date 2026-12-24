// SPDX-License-Identifier: Apache-2.0
// The dialog that names what a save would lose, loaded with the first such save.
import { mount, unmount } from 'svelte'
import { withBeat } from '@gladoffice/platform/with-beat'
import type { Strings } from './i18n'
import LossDialog from './LossDialog.svelte'

export async function askLosses(
  target: HTMLElement,
  say: (key: keyof Strings) => string,
  what: { title: string; losses: readonly string[]; action: string },
  /** the shell's capture waits for the answer: the dialog keeps it alive */
  onProgress?: () => void,
): Promise<boolean> {
  let view: ReturnType<typeof mount> | undefined
  try {
    return await withBeat(
      onProgress,
      () =>
        new Promise<boolean>((done) => {
          view = mount(LossDialog, {
            target,
            props: {
              ...what,
              intro: say('losesIntro'),
              closeLabel: say('close'),
              cancel: say('cancel'),
              done,
            },
          })
        }),
    )
  } finally {
    if (view) void unmount(view)
  }
}
