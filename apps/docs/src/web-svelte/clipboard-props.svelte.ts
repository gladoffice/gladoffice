// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'svelte'
import type Clipboard from './Clipboard.svelte'

export function createClipboardProps(initial: ComponentProps<typeof Clipboard>) {
  const props = $state({ ...initial })
  return props
}
