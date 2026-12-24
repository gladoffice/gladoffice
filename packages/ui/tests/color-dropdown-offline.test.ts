// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The colour field whose palette cannot load (docs/spec/shell.md, Colours are the shared picker);
// a file of its own, as a mocked module that failed once stays failed.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import ColorDropdown from '../src/svelte/ColorDropdown.svelte'

vi.mock('../src/strings-color-picker', () => {
  throw new Error('offline')
})

let app: ReturnType<typeof mount> | null = null
afterEach(() => {
  if (app) void unmount(app)
  app = null
  document.body.innerHTML = ''
})

it('a palette that failed to load is asked for again by the next press', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  app = mount(ColorDropdown, { target, props: { label: 'Fill', value: '#ff0000', onPick() {} } })
  flushSync()
  const well = target.querySelector<HTMLButtonElement>('.color-well')!
  // each load listens for Escape on the window until it ends
  const added = vi.spyOn(window, 'addEventListener')
  const removed = vi.spyOn(window, 'removeEventListener')
  const keys = (calls: unknown[][]) => calls.filter(([type]) => type === 'keydown').length
  well.click()
  expect(keys(added.mock.calls)).toBe(1)
  await vi.waitFor(() => expect(keys(removed.mock.calls)).toBeGreaterThan(0))
  well.click()
  expect(keys(added.mock.calls)).toBe(2)
})
