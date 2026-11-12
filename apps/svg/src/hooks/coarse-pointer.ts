// SPDX-License-Identifier: Apache-2.0
import { MediaQuery } from 'svelte/reactivity'

/**
 * Whether the primary pointer is coarse (touch), live: hit areas grow to 44 px then
 * (docs/spec/svg-editor.md, Look). False where there is no `matchMedia` (tests).
 */
export function coarsePointer(): { readonly current: boolean } {
  return typeof matchMedia === 'function'
    ? new MediaQuery('(pointer: coarse)', false)
    : { current: false }
}
