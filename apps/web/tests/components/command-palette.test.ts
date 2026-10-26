// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('../../src/lib/workspace.svelte', async () => {
  const shell = await import('./fake-shell.svelte')
  return {
    workspace: shell.workspace,
    ai: shell.ai,
    activeTab: shell.activeTab,
    activate: vi.fn(),
    createTab: vi.fn(),
    openFiles: vi.fn(),
    saveTab: vi.fn(),
  }
})
vi.mock('../../src/lib/theme.svelte', async () => ({
  theme: (await import('./fake-shell.svelte')).theme,
  toggleTheme: vi.fn(),
}))

import PaletteHarness from './PaletteHarness.svelte'
import { ui } from '../../src/lib/ui.svelte'

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  ui.aboutOpen = false
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

it('the command palette builds commands when opened and runs the chosen command', () => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
        this.dispatchEvent(new Event('close'))
      },
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value() {},
  })
  component = mount(PaletteHarness, { target: document.body })
  flushSync()
  const view = within(document.body)
  expect(document.querySelector('#command-palette')).toBeNull()
  fireEvent.click(view.getByRole('button', { name: 'Open commands' }))
  flushSync()
  const search = view.getByRole('searchbox', { name: 'Type a command' })
  fireEvent.input(search, { target: { value: 'About GladOffice' } })
  flushSync()
  expect(view.getAllByRole('option')).toHaveLength(1)
  fireEvent.keyDown(search, { key: 'Enter' })
  flushSync()
  expect(ui.aboutOpen).toBe(true)
  expect(document.querySelector('#command-palette')).toBeNull()
})
