// SPDX-License-Identifier: Apache-2.0
// Google Drive in the shell's own menus (docs/spec/cloud-storage.md, 2).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'

const f = vi.hoisted(() => ({ openFromCloud: vi.fn(), saveToCloud: vi.fn() }))
vi.mock('../../src/cloud/here', () => ({ cloudHere: {} }))
vi.mock('../../src/cloud/commands', () => f)
vi.mock('../../src/lib/workspace.svelte', async () => {
  const shell = await import('./fake-shell.svelte')
  return {
    workspace: shell.workspace,
    ai: shell.ai,
    activeTab: shell.activeTab,
    activate: vi.fn(),
    createTab: vi.fn(),
    openFiles: vi.fn(),
    openFilesIn: vi.fn(),
    requestSave: vi.fn(),
  }
})
vi.mock('../../src/lib/theme.svelte', async () => ({
  theme: (await import('./fake-shell.svelte')).theme,
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/new-link.svelte', () => ({ createNew: vi.fn() }))

import PaletteHarness from './PaletteHarness.svelte'
import NewTabMenu from '../../src/components/NewTabMenu.svelte'
import { FakeTab, workspace } from './fake-shell.svelte'

let component: ReturnType<typeof mount> | undefined
const added: [object, string][] = []
function stub(target: object, name: string, value: () => void): void {
  if (name in target) return
  Object.defineProperty(target, name, { configurable: true, value })
  added.push([target, name])
}

beforeEach(() => {
  vi.clearAllMocks()
  stub(HTMLDialogElement.prototype, 'showModal', function (this: HTMLDialogElement) {
    this.open = true
  })
  stub(HTMLDialogElement.prototype, 'close', function (this: HTMLDialogElement) {
    this.open = false
    this.dispatchEvent(new Event('close'))
  })
  for (const name of ['showPopover', 'hidePopover', 'scrollIntoView'])
    stub(HTMLElement.prototype, name, () => {})
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  workspace.tabs = []
  workspace.active = 'home'
  for (const [target, name] of added.splice(0)) Reflect.deleteProperty(target, name)
})

it('the + menu and the palette open from and save to Google Drive', async () => {
  const page = within(document.body)
  component = mount(NewTabMenu, { target: document.body })
  flushSync()
  fireEvent.click(document.querySelector('#bar-open-button')!)
  flushSync()
  fireEvent.click(page.getByRole('menuitem', { name: 'Open from Google Drive…', hidden: true }))
  expect(f.openFromCloud).toHaveBeenCalledTimes(1)
  await unmount(component)

  const report = new FakeTab('report', 'docs', 'a')
  workspace.tabs = [report]
  workspace.active = 'report'
  component = mount(PaletteHarness, { target: document.body })
  for (const id of ['open-from-cloud', 'save-to-cloud']) {
    flushSync()
    fireEvent.click(page.getByRole('button', { name: 'Open commands' }))
    flushSync()
    fireEvent.click(document.getElementById(`command-${id}`)!)
  }
  expect(f.openFromCloud).toHaveBeenCalledTimes(2)
  expect(f.saveToCloud).toHaveBeenCalledExactlyOnceWith(workspace.tabs[0])
})
