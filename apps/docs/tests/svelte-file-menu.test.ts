// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { createDocumentCommands } from '../src/renderer/document-commands'
import DocumentMenu from '../src/web-svelte/DocumentMenu.svelte'
import FileMenu from '@gladoffice/ui/FileMenu.svelte'
import type {} from '@gladoffice/ui/file-menu-host'

const dispose: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of dispose.splice(0)) await cleanup()
  document.body.replaceChildren()
  globalThis.gladofficeFileMenu = undefined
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
  const open = target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1]!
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
  expect(document.activeElement?.textContent).toContain('New')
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
  expect(document.activeElement?.textContent).toContain('New')
  await press('Escape')
  expect(document.activeElement).toBe(trigger)
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  await press('ArrowUp')
  expect(document.activeElement?.textContent).toContain('Checked option')
  await press('Home')
  expect(document.activeElement?.textContent).toContain('New')
  await press('ArrowDown')
  ;(document.activeElement as HTMLButtonElement).click()
  await tick()
  expect(onOpen).toHaveBeenCalledOnce()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(trigger)
})

/** the File menu, opened, with its items' labels (shortcut text included) */
async function openMenu(props: Record<string, unknown> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(FileMenu, {
    target,
    props: { lang: 'en', onOpen: vi.fn(), onSave: vi.fn(), onSaveAs: vi.fn(), ...props },
  })
  dispose.push(() => unmount(component))
  flushSync()
  target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
  await tick()
  const items = () => [
    ...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"], [role="menuitemcheckbox"]'),
  ]
  const label = (el: HTMLElement) =>
    el.querySelector('.gladoffice-file-menu-label')?.textContent?.trim()
  return {
    target,
    items,
    labels: () => items().map(label),
    item: (text: string) => items().find((el) => label(el) === text)!,
  }
}

it('File starts with New, and New from template in the template editors', async () => {
  const requests: string[] = []
  const listen = (type: string) => {
    const listener = (event: Event) =>
      requests.push(`${type}:${JSON.stringify((event as CustomEvent).detail ?? null)}`)
    window.addEventListener(type, listener)
    dispose.push(async () => window.removeEventListener(type, listener))
  }
  listen('gladoffice-new-request')
  listen('gladoffice-new-template-request')
  let menu = await openMenu()
  expect(menu.labels()).toEqual(['New', 'Open…', 'Save', 'Save As…', 'Rename…', 'Version history…'])
  menu.item('New').click()
  await tick()
  expect(requests).toEqual(['gladoffice-new-request:null'])
  for (const cleanup of dispose.splice(0)) await cleanup()
  listen('gladoffice-new-request')
  listen('gladoffice-new-template-request')
  globalThis.gladofficeFileMenu = { app: false, fromTemplate: true, openWith: [] }
  menu = await openMenu()
  expect(menu.labels().slice(0, 3)).toEqual(['New', 'New from template…', 'Open…'])
  menu.item('New from template…').click()
  await tick()
  expect(requests.at(-1)).toBe('gladoffice-new-template-request:null')
  // an editor with its own New (PDF) keeps the shared item and runs its own command
  for (const cleanup of dispose.splice(0)) await cleanup()
  const onNew = vi.fn()
  menu = await openMenu({ onNew, canNew: false })
  expect(menu.labels().filter((text) => text === 'New')).toHaveLength(1)
  expect(menu.item('New').disabled).toBe(true)
})

it('File lists the New key only in the app', async () => {
  let menu = await openMenu()
  expect(menu.item('New').textContent).not.toMatch(/Ctrl|⌘/)
  for (const cleanup of dispose.splice(0)) await cleanup()
  globalThis.gladofficeFileMenu = { app: true, fromTemplate: false, openWith: [] }
  menu = await openMenu()
  expect(menu.item('New').textContent).toMatch(/Ctrl\+N|⌘N/)
})

it("Open with lists the format's editors and asks the shell for the one chosen", async () => {
  let menu = await openMenu()
  expect(menu.labels()).not.toContain('Open with')
  for (const cleanup of dispose.splice(0)) await cleanup()
  const kinds: string[] = []
  const listener = (event: Event) =>
    kinds.push((event as CustomEvent<{ kind: string }>).detail.kind)
  window.addEventListener('gladoffice-open-with-request', listener)
  dispose.push(async () => window.removeEventListener('gladoffice-open-with-request', listener))
  globalThis.gladofficeFileMenu = {
    app: false,
    fromTemplate: false,
    openWith: [
      { kind: 'sheets', label: 'Spreadsheet', current: true },
      { kind: 'code', label: 'Code & Text', current: false },
    ],
  }
  menu = await openMenu()
  const labels = menu.labels()
  expect(labels.indexOf('Open with')).toBe(labels.indexOf('Open…') + 1)
  menu.item('Open with').click()
  await tick()
  const children = [
    ...menu.target.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]'),
  ].filter((el) => !el.dataset.submenu)
  expect(children.map((el) => el.textContent?.trim())).toEqual(['✓Spreadsheet', 'Code & Text'])
  expect(children.map((el) => el.getAttribute('aria-checked'))).toEqual(['true', 'false'])
  children[1]!.click()
  await tick()
  expect(kinds).toEqual(['code'])
})
