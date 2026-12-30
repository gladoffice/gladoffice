// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The colour field on a slow first load (docs/spec/shell.md, Colours are the shared picker):
// a palette the user gave up on before it arrived never opens.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import ColorDropdown from '../src/svelte/ColorDropdown.svelte'

const gate = vi.hoisted(() => {
  let release!: () => void
  const wait = new Promise<void>((resolve) => (release = resolve))
  return { wait, release }
})
vi.mock('../src/strings-color-picker', async (original) => {
  await gate.wait
  return original()
})

let app: ReturnType<typeof mount> | null = null
afterEach(() => {
  if (app) void unmount(app)
  app = null
  document.body.innerHTML = ''
})

it('a palette still loading when the user pressed Escape or clicked away does not open', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  app = mount(ColorDropdown, { target, props: { label: 'Fill', value: '#ff0000', onPick() {} } })
  flushSync()
  const well = target.querySelector<HTMLButtonElement>('.color-well')!
  const settle = async () => {
    await Promise.all([
      import('../src/svelte/ColorPicker.svelte'),
      import('../src/strings-color-picker'),
    ])
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    flushSync()
  }
  // Escape while it loads
  well.click()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  // a press elsewhere while it loads
  well.click()
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  gate.release()
  await settle()
  expect(target.querySelector('.gcp-palette')).toBeNull()
  expect(well.getAttribute('aria-expanded')).toBe('false')
  // loaded now: a press opens it
  well.click()
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('.gcp-palette')).not.toBeNull()
  })
})
