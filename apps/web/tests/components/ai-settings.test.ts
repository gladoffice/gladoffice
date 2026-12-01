// SPDX-License-Identifier: Apache-2.0
// The dock's AI settings (docs/spec/shell.md, Agent dock): the form loads after the dock opens,
// so an open's focus request reaches the provider menu only while the focus is still where it
// was; and the Instructions section follows the active tab's editor.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

const panel = vi.hoisted(() => ({
  resolve: undefined as undefined | (() => void),
  focus: vi.fn(),
  setEditor: vi.fn(),
  setOpen: vi.fn(),
}))
vi.mock('@gladoffice/ai-web', () => ({
  mountAiPanel: () =>
    new Promise((resolve) => {
      panel.resolve = () =>
        resolve({
          dispose() {},
          setOpen: panel.setOpen,
          open: true,
          focus: panel.focus,
          setEditor: panel.setEditor,
        })
    }),
}))
vi.mock('../../src/lib/workspace.svelte', async () => {
  const shell = await import('./fake-shell.svelte')
  return { workspace: shell.workspace, activeTab: shell.activeTab }
})
vi.mock('../../src/i18n/runtime.svelte', () => ({
  currentLang: () => 'en',
  t: (key: string) => key,
}))

const { default: AiSettings } = await import('../../src/components/AiSettings.svelte')
const { FakeTab, workspace } = await import('./fake-shell.svelte')

let component: ReturnType<typeof mount> | undefined
let outside: HTMLButtonElement
beforeEach(() => {
  vi.clearAllMocks()
  panel.resolve = undefined
  workspace.tabs = [new FakeTab('a', 'docs', 's-a'), new FakeTab('b', 'sheets', 's-b')]
  workspace.active = 'a'
  outside = document.body.appendChild(document.createElement('button'))
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

async function render() {
  outside.focus()
  component = mount(AiSettings, {
    target: document.body.appendChild(document.createElement('div')),
    props: { expanded: true, focusRequest: 1 },
  })
  flushSync()
  await vi.waitFor(() => expect(panel.resolve).toBeTypeOf('function'))
}

it('an open focuses the provider menu when the form arrives, unless the user moved on', async () => {
  await render()
  panel.resolve!()
  await vi.waitFor(() => expect(panel.focus).toHaveBeenCalledTimes(1))
  await unmount(component!)
  component = undefined
  panel.resolve = undefined
  await render()
  // the user goes elsewhere while the form loads
  document.body.appendChild(document.createElement('input')).focus()
  panel.resolve!()
  await vi.waitFor(() => expect(panel.setEditor).toHaveBeenCalled())
  expect(panel.focus).toHaveBeenCalledTimes(1)
})

it('the Instructions follow the active tab with the dock open', async () => {
  await render()
  panel.resolve!()
  await vi.waitFor(() => expect(panel.setEditor).toHaveBeenLastCalledWith('docs'))
  workspace.active = 'b'
  flushSync()
  expect(panel.setEditor).toHaveBeenLastCalledWith('sheets')
})
