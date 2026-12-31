// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { pastePayload } from '@gladoffice/docs-core/editor/paste-actions'
import {
  beginForeignPaste,
  defaultPasteMode,
  setDefaultPasteMode,
  takePastePayload,
} from '@gladoffice/docs-core/editor/paste-options'
import PasteOptions from '../src/web-svelte/PasteOptions.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { makePasteEditor, caretIntoEmptyParagraph, runFonts } from './helpers/paste-editor'
import { mockClipboard } from './helpers/clipboard'

vi.mock('react', () => {
  throw new Error('Svelte paste options must not load React')
})
const payload = {
  html: '<p><strong><span style="font-family: Arial">Clipboard text</span></strong></p>',
  text: 'Clipboard text',
  image: null,
}
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  beginForeignPaste('')
  takePastePayload()
  document.body.replaceChildren()
})
function setup() {
  mockClipboard(async () => {
    throw new Error('Changing paste format must not reread the clipboard')
  })
  const editor = makePasteEditor()
  document.body.appendChild(editor.view.dom.parentElement!)
  disposers.push(() => editor.destroy())
  caretIntoEmptyParagraph(editor)
  const before = editor.getJSON()
  const coords = vi
    .spyOn(editor.view, 'coordsAtPos')
    .mockReturnValue({ left: 10, right: 20, top: 20, bottom: 40 })
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps<ComponentProps<typeof PasteOptions>>({ editor, lang: 'en' })
  const component = mount(PasteOptions, { target, props })
  let mounted = true
  const dispose = async () => {
    if (!mounted) return
    mounted = false
    await unmount(component)
    target.remove()
  }
  disposers.push(dispose)
  flushSync()
  const chip = () => target.querySelector<HTMLElement>('[data-testid="paste-options-chip"]')
  const trigger = () => target.querySelector<HTMLButtonElement>('.paste-chip-btn')!
  const items = () => [...target.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')]
  const remember = () => target.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  const paste = async () => {
    expect(pastePayload(editor, payload, 'source')).toBe(true)
    await tick()
    expect(chip()).not.toBeNull()
  }
  const open = async () => {
    trigger().click()
    await tick()
  }
  return {
    editor,
    before,
    target,
    props,
    chip,
    trigger,
    items,
    remember,
    paste,
    open,
    coords,
    dispose,
  }
}

it('Docs Svelte paste options preserve captured content, defaults and undo', async () => {
  const ui = setup()
  expect(ui.chip()).toBeNull()
  await ui.paste()
  expect(runFonts(ui.editor)).toEqual(['host:Calibri', 'Clipboard text:Arial'])
  const source = ui.editor.getJSON()
  await ui.open()
  expect(ui.items()).toHaveLength(3)
  expect(ui.items()[0]!.getAttribute('aria-checked')).toBe('true')
  ui.items()[2]!.click()
  await tick()
  expect(runFonts(ui.editor)).toEqual(['host:Calibri', 'Clipboard text:Calibri'])
  expect(ui.editor.getHTML()).not.toContain('<strong>')
  expect(ui.items()).toHaveLength(0)
  await ui.open()
  expect(ui.remember().checked).toBe(false)
  ui.remember().click()
  await tick()
  expect(defaultPasteMode()).toBe('text')
  expect(ui.remember().checked).toBe(true)
  expect(ui.editor.commands.undo()).toBe(true)
  await tick()
  expect(ui.editor.getJSON()).toEqual(source)
  expect(ui.chip()).toBeNull()
  expect(ui.editor.commands.undo()).toBe(true)
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Svelte paste options merge emphasis and restore source formatting', async () => {
  const ui = setup()
  await ui.paste()
  await ui.open()
  ui.items()[1]!.click()
  await tick()
  expect(runFonts(ui.editor)).toEqual(['host:Calibri', 'Clipboard text:Calibri'])
  expect(ui.editor.getHTML()).toContain('<strong>')
  await ui.open()
  ui.items()[0]!.click()
  await tick()
  expect(runFonts(ui.editor)).toEqual(['host:Calibri', 'Clipboard text:Arial'])
})

it('Docs Svelte paste options keep the current format without adding an undo event', async () => {
  const ui = setup()
  await ui.paste()
  await ui.open()
  ui.items()[0]!.click()
  await tick()
  expect(ui.editor.commands.undo()).toBe(true)
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Svelte paste defaults can return to source and reflect preference changes', async () => {
  const ui = setup()
  await ui.paste()
  await ui.open()
  expect(ui.remember().checked).toBe(true)
  ui.remember().click()
  await tick()
  expect(defaultPasteMode()).toBe('source')
  expect(ui.remember().checked).toBe(true)
  ui.trigger().click()
  await tick()
  setDefaultPasteMode('text')
  await ui.open()
  expect(ui.remember().checked).toBe(false)
})

it('Docs Svelte paste options cancel edits when the editor becomes read-only', async () => {
  const ui = setup()
  await ui.paste()
  await ui.open()
  const before = ui.editor.getJSON()
  const text = ui.items()[2]!
  ui.editor.setEditable(false)
  text.click()
  await tick()
  expect(ui.editor.getJSON()).toEqual(before)
  expect(ui.items()).toHaveLength(3)
  expect(ui.items().every((item) => item.disabled)).toBe(true)
})

it('Docs Svelte paste options close the menu on outside press and dismiss in two Escape steps', async () => {
  const ui = setup()
  await ui.paste()
  await ui.open()
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  await tick()
  expect(ui.chip()).not.toBeNull()
  expect(ui.items()).toHaveLength(0)
  await ui.open()
  ui.items()[1]!.focus()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await tick()
  expect(ui.items()).toHaveLength(0)
  expect(document.activeElement).toBe(ui.trigger())
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await tick()
  expect(ui.chip()).toBeNull()
  await vi.waitFor(() => expect(document.activeElement).toBe(ui.editor.view.dom))
})

it('Docs Svelte paste options follow scrolling and clamp to the viewport', async () => {
  const ui = setup()
  await ui.paste()
  expect(ui.chip()!.style.left).toBe('26px')
  expect(ui.chip()!.style.top).toBe('46px')
  ui.coords.mockReturnValue({ left: 10, right: 5000, top: 20, bottom: 5000 })
  window.dispatchEvent(new Event('scroll'))
  await tick()
  expect(ui.chip()!.style.left).toBe(`${window.innerWidth - 40}px`)
  expect(ui.chip()!.style.top).toBe(`${window.innerHeight - 40}px`)
  ui.coords.mockReturnValue({ left: -100, right: -100, top: -100, bottom: -100 })
  window.dispatchEvent(new Event('resize'))
  await tick()
  expect(ui.chip()!.style.left).toBe('8px')
  expect(ui.chip()!.style.top).toBe('8px')
})

it('Docs Svelte paste options retain the selected mode and control across all languages', async () => {
  const ui = setup()
  await ui.paste()
  await ui.open()
  const item = ui.items()[1]!
  item.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.trigger().getAttribute('aria-label')).toBe(translate(lang, 'appPasteOptions'))
    expect(ui.items()[1]).toBe(item)
    expect(document.activeElement).toBe(item)
    expect(ui.items()[0]!.getAttribute('aria-checked')).toBe('true')
  }
})

it.each(['edit', 'destroy', 'switch'])(
  'Docs Svelte paste options discard stale state on editor %s',
  async (action) => {
    const ui = setup()
    await ui.paste()
    if (action === 'edit') ui.editor.commands.insertContent(' later edit')
    if (action === 'destroy') ui.editor.destroy()
    if (action === 'switch') {
      const next = makePasteEditor()
      disposers.push(() => next.destroy())
      ui.props.editor = next
    }
    await tick()
    expect(ui.chip()).toBeNull()
  },
)

it('Docs Svelte paste options dispose editor and window listeners', async () => {
  const ui = setup()
  const off = vi.spyOn(ui.editor, 'off')
  const remove = vi.spyOn(window, 'removeEventListener')
  await ui.paste()
  await ui.open()
  await ui.dispose()
  for (const name of ['beforeTransaction', 'transaction', 'update', 'destroy'])
    expect(off.mock.calls.some(([event]) => event === name)).toBe(true)
  for (const name of ['scroll', 'resize', 'keydown', 'mousedown'])
    expect(remove.mock.calls.some(([event]) => event === name)).toBe(true)
  expect(() => ui.editor.commands.insertContent(' after disposal')).not.toThrow()
})

it('the Paste Options menu opens with an arrow key and the arrows reach its check box', async () => {
  const ui = setup()
  await ui.paste()
  const press = async (key: string) => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    )
    await tick()
    await tick()
  }
  ui.trigger().focus()
  await press('ArrowDown')
  expect(document.activeElement).toBe(ui.items()[0])
  await press('ArrowUp')
  expect(document.activeElement).toBe(ui.remember())
  await press('ArrowDown')
  expect(document.activeElement).toBe(ui.items()[0])
  await press('Escape')
  expect(ui.items()).toHaveLength(0)
  expect(ui.chip()).not.toBeNull()
  expect(document.activeElement).toBe(ui.trigger())
})
