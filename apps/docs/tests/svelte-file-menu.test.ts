// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { createDocumentCommands } from '../src/renderer/document-commands'
import DocumentMenu from '../src/web-svelte/DocumentMenu.svelte'
import FileMenu from '@gladoffice/ui/FileMenu.svelte'

const dispose: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of dispose.splice(0)) await cleanup()
  document.body.replaceChildren()
})

it('File preserves the Docs plain text trigger and opens its document commands', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  const onOpen = vi.fn()
  const component = mount(FileMenu, {
    target,
    props: { lang: 'en', onOpen, onSave: vi.fn(), onSaveAs: vi.fn() },
  })
  dispose.push(() => unmount(component))
  flushSync()
  const trigger = target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!
  expect(trigger.textContent).toBe('File')
  expect(trigger.querySelector('svg')).toBeNull()
  trigger.click()
  await tick()
  const open = target.querySelector<HTMLButtonElement>('[role="menuitem"]')!
  expect(open.textContent).toContain('Open…')
  open.click()
  await tick()
  expect(onOpen).toHaveBeenCalledOnce()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
})

it.each([true, false])(
  'Docs File Export offers both HTML formats and dispatches the chosen format: loaded=%s',
  async (loaded) => {
    const formats: string[] = []
    const actions = {
      hasDocument: () => loaded,
      print: vi.fn(),
      exportHtml: vi.fn(async (format?: 'single' | 'folder') => {
        formats.push(format!)
      }),
      preferences: vi.fn(),
      shortcuts: vi.fn(),
      zoom: vi.fn(),
      canIndent: () => loaded,
      hangingIndent: vi.fn(),
    }
    const target = document.body.appendChild(document.createElement('div'))
    const component = mount(DocumentMenu, {
      target,
      props: {
        commands: createDocumentCommands(actions),
        lang: 'en',
        canSave: loaded,
        onOpen: vi.fn(),
        onSave: vi.fn(),
        onSaveAs: vi.fn(),
        onError: vi.fn(),
      },
    })
    dispose.push(() => unmount(component))
    flushSync()
    const item = (label: string) =>
      [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
        (el) => el.textContent?.trim() === label,
      )!
    for (const [label, format] of [
      ['HTML (single file)', 'single'],
      ['HTML (website folder .zip)', 'folder'],
    ] as const) {
      target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
      await tick()
      expect(item('Export').disabled).toBe(!loaded)
      item('Export').click()
      await tick()
      if (loaded) {
        item(label).click()
        await tick()
        expect(actions.exportHtml).toHaveBeenLastCalledWith(format)
        expect(target.querySelector('[role="menu"]')).toBeNull()
      } else {
        expect(item(label)).toBeUndefined()
        target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
        await tick()
      }
    }
    expect(formats).toEqual(loaded ? ['single', 'folder'] : [])
  },
)

it('Docs File Export submenu supports keyboard entry, return and format selection', async () => {
  const actions = {
    hasDocument: () => true,
    print: vi.fn(),
    exportHtml: vi.fn(async (_format?: 'single' | 'folder') => {}),
    preferences: vi.fn(),
    shortcuts: vi.fn(),
    zoom: vi.fn(),
    canIndent: () => true,
    hangingIndent: vi.fn(),
  }
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(DocumentMenu, {
    target,
    props: {
      commands: createDocumentCommands(actions),
      lang: 'en',
      canSave: true,
      onOpen: vi.fn(),
      onSave: vi.fn(),
      onSaveAs: vi.fn(),
      onError: vi.fn(),
    },
  })
  dispose.push(() => unmount(component))
  flushSync()
  target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
  await tick()
  const parent = [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === 'Export',
  )!
  const press = async (key: string) => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    )
    await tick()
  }
  parent.focus()
  await press('ArrowRight')
  expect(document.activeElement?.textContent?.trim()).toBe('HTML (single file)')
  await press('Escape')
  expect(document.activeElement).toBe(parent)
  await press('ArrowRight')
  await press('ArrowLeft')
  expect(document.activeElement).toBe(parent)
  await press('ArrowRight')
  await press('ArrowDown')
  ;(document.activeElement as HTMLButtonElement).click()
  await tick()
  expect(actions.exportHtml).toHaveBeenCalledExactlyOnceWith('folder')
  expect(target.querySelector('[role="menu"]')).toBeNull()
})

it('File keyboard navigation skips disabled items and returns focus to the trigger', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  const onOpen = vi.fn()
  const component = mount(FileMenu, {
    target,
    props: {
      lang: 'en',
      onOpen,
      onSave: vi.fn(),
      onSaveAs: vi.fn(),
      canSave: false,
      extraItems: [{ label: 'Checked option', checked: true, onSelect: vi.fn() }],
    },
  })
  dispose.push(() => unmount(component))
  flushSync()
  const trigger = target.querySelector<HTMLButtonElement>('button')!
  const press = async (key: string) => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await tick()
  }
  trigger.focus()
  await press('ArrowDown')
  expect(document.activeElement?.textContent).toContain('Open')
  await press('ArrowDown')
  expect(document.activeElement?.textContent).toContain('Save As')
  // A grid controller may refocus its hidden input after the menu opens.
  const editorInput = document.body.appendChild(document.createElement('input'))
  editorInput.focus()
  await press('End')
  expect(document.activeElement?.getAttribute('aria-checked')).toBe('true')
  await press('ArrowDown')
  expect(document.activeElement?.textContent).toContain('Open')
  await press('Escape')
  expect(document.activeElement).toBe(trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  await press('ArrowUp')
  expect(document.activeElement?.textContent).toContain('Checked option')
  await press('Home')
  expect(document.activeElement?.textContent).toContain('Open')
  ;(document.activeElement as HTMLButtonElement).click()
  await tick()
  expect(onOpen).toHaveBeenCalledOnce()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(trigger)
})
