// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'svelte'
import type PasteOptions from './PasteOptions.svelte'

/** Live props shared by the transitional React adapter and direct Svelte mounts. */
export function createPasteOptionsProps(initial: ComponentProps<typeof PasteOptions>) {
  const props = $state(initial)
  return props
}
