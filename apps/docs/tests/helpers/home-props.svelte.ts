// SPDX-License-Identifier: Apache-2.0
import type { ComponentProps } from 'svelte'
import type Home from '../../src/web-svelte/Home.svelte'

export function homeProps(initial: ComponentProps<typeof Home>): ComponentProps<typeof Home> {
  const props = $state(initial)
  return props
}
