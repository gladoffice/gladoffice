// SPDX-License-Identifier: Apache-2.0
import { getContext, setContext } from 'svelte'
import type { SheetsChrome } from './store.svelte'

const KEY = Symbol('sheets-chrome')

/** Shares the editor's chrome store with every component below the frame. */
export function setChrome(chrome: SheetsChrome): void {
  setContext(KEY, chrome)
}

/** The same context for `mount(…, { context })`, for components mounted on their own. */
export function chromeContext(chrome: SheetsChrome): Map<unknown, unknown> {
  return new Map([[KEY, chrome]])
}

export function getChrome(): SheetsChrome {
  return getContext<SheetsChrome>(KEY)
}
