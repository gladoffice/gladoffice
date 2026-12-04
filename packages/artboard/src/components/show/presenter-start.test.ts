// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Presenter view whose code fails to load (docs/spec/editors/presentation.md, Presenter view):
// it is switched off and its window closed, so the editor is back and it can start again.
import { afterEach, describe, expect, it, vi } from 'vitest'

const loads = vi.hoisted(() => ({ fail: true }))
vi.mock('../lazy-parts', () => ({
  lazyParts: {
    presenter: {
      load: () =>
        loads.fail ? Promise.reject(new Error('offline')) : Promise.resolve(() => undefined),
    },
  },
}))

import { startPresenter } from '../actions'
import { ui } from '../uiState.svelte'

afterEach(() => {
  vi.restoreAllMocks()
  ui.presenter = false
})

describe('presenter view loading', () => {
  it('a presenter view that fails to load switches presenter view off and closes its window', async () => {
    const close = vi.fn()
    vi.spyOn(window, 'open').mockReturnValue({ close, closed: false } as unknown as Window)
    startPresenter()
    expect(ui.presenter).toBe(true)
    await vi.waitFor(() => expect(ui.presenter).toBe(false))
    expect(close).toHaveBeenCalledTimes(1)
    // chosen again, it starts again
    loads.fail = false
    startPresenter()
    await Promise.resolve()
    await Promise.resolve()
    expect(ui.presenter).toBe(true)
  })
})
