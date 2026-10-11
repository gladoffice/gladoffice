// SPDX-License-Identifier: Apache-2.0
import { getContext } from 'svelte'
import type { SheetsChrome } from './store.svelte'

const KEY = Symbol('sheets-chrome')

/** The chrome store as a context for `mount(…, { context })`. */
export function chromeContext(chrome: SheetsChrome): Map<unknown, unknown> {
  return new Map([[KEY, chrome]])
}

export function getChrome(): SheetsChrome {
  return getContext<SheetsChrome>(KEY)
}
