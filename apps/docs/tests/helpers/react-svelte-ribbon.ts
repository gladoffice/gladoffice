// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, vi } from 'vitest'
import { act as reactAct } from 'react'
import { flushSync } from 'svelte'

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => vi.unstubAllGlobals())

/** Flush both frameworks while the legacy document root mounts the Svelte ribbon. */
export function act(update: () => void) {
  reactAct(() => {
    update()
    flushSync()
  })
  flushSync()
}
