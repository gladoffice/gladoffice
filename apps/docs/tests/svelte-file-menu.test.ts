// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { createDocumentCommands } from '../src/renderer/document-commands'
import DocumentMenu from '../src/web-svelte/DocumentMenu.svelte'

const dispose: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of dispose.splice(0)) await cleanup()
  document.body.replaceChildren()
})

it.each([true, false])(
  'Docs Svelte File menu dispatches the shared document commands (loaded=%s)',
  async (loaded) => {
    const actions = {
      hasDocument: () => loaded,
      print: vi.fn(),
      exportHtml: vi.fn(async () => {}),
      preferences: vi.fn(),
      shortcuts: vi.fn(),
      zoom: vi.fn(),
      canIndent: () => loaded,
      hangingIndent: vi.fn(),
    }
    const target = document.body.appendChild(document.createElement('div'))
    const onSave = vi.fn()
    const component = mount(DocumentMenu, {
      target,
      props: {
        commands: createDocumentCommands(actions),
        lang: 'en',
        canSave: loaded,
        onOpen: vi.fn(),
        onSave,
        onSaveAs: vi.fn(),
        onError: vi.fn(),
      },
    })
    dispose.push(() => unmount(component))
    flushSync()
    const open = async () => {
      target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
      await tick()
      return [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    }
    let items = await open()
    expect(items.map((item) => item.disabled)).toEqual([
      false,
      !loaded,
      !loaded,
      !loaded,
      !loaded,
      false,
      false,
    ])
    items[3]!.click()
    await tick()
    expect(actions.print).toHaveBeenCalledTimes(loaded ? 1 : 0)
    if (loaded) items = await open()
    items[5]!.click()
    await tick()
    expect(actions.preferences).toHaveBeenCalledOnce()
    expect(target.querySelector('[role="menu"]')).toBeNull()
    items = await open()
    items[4]!.click()
    await tick()
    expect(actions.exportHtml).toHaveBeenCalledTimes(loaded ? 1 : 0)
    expect(onSave).not.toHaveBeenCalled()
  },
)
