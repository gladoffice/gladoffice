// SPDX-License-Identifier: Apache-2.0
import { flushSync, mount, unmount } from 'svelte'
import type { Lang } from '@gladoffice/i18n'
import Chrome from './Chrome.svelte'
import { chromeContext } from './context'
import { installKeyboard } from './keyboard'
import { SheetsChrome } from './store.svelte'

export interface MountedChrome {
  readonly chrome: SheetsChrome
  destroy(): void
}

/**
 * Mounts the Svelte frame synchronously, so #univer-container exists and the
 * keyboard listeners precede Univer's before the controller starts it.
 */
export function mountChrome(target: HTMLElement, lang: Lang): MountedChrome {
  const chrome = new SheetsChrome(lang)
  const removeKeys = installKeyboard(chrome)
  const app = mount(Chrome, { target, context: chromeContext(chrome) })
  flushSync()
  if (!target.querySelector('.sheet-body')) throw new Error('The Sheets frame did not render.')
  return {
    chrome,
    destroy() {
      removeKeys()
      void unmount(app)
    },
  }
}
