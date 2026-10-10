// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'svelte'
import type PasteSpecial from './PasteSpecial.svelte'

/** Transitional React adapter and Svelte parents update the same live props. */
export function createPasteSpecialProps(initial: ComponentProps<typeof PasteSpecial>) {
  const props = $state(initial)
  return props
}
