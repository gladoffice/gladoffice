// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import {
  beginForeignPaste,
  setDefaultPasteMode,
  takePastePayload,
} from '@gladoffice/docs-core/editor/paste-options'
import Clipboard from '../src/web-svelte/Clipboard.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { makePasteEditor, caretIntoEmptyParagraph, runFonts } from './helpers/paste-editor'
import { mockClipboard } from './helpers/clipboard'

vi.mock('react', () => {
  throw new Error('Svelte Clipboard must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
  beginForeignPaste('')
  takePastePayload()
  document.body.replaceChildren()
  delete (document as unknown as Record<string, unknown>).execCommand
})
function setup() {
  const read = vi.fn(async () => ({
    html: '<p><strong><span style="font-family: Arial">Clipboard text</span></strong></p>',
    text: 'Clipboard text',
    image: null,
  }))
  mockClipboard(read)
  const editor = makePasteEditor()
  disposers.push(() => editor.destroy())
  document.body.append(editor.view.dom.parentElement!)
  caretIntoEmptyParagraph(editor)
  const before = editor.getJSON()
  const target = document.body.appendChild(document.createElement('div'))
  target.className = 'ribbon-group'
  const defaults = vi.fn()
  const paint = vi.fn()
  const lock = vi.fn()
  const props = createComponentProps<ComponentProps<typeof Clipboard>>({
    editor,
    lang: 'en',
    hasDoc: true,
    canEdit: true,
    painter: null,
    painterAllowed: true,
    onPainterClick: paint,
    onPainterDoubleClick: lock,
    open: false,
    onOpen: (open: boolean) => {
      props.open = open
    },
    onPasteDefaults: defaults,
  })
  const component = mount(Clipboard, { target, props })
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  flushSync()
  const trigger = () =>
    target.querySelector<HTMLButtonElement>('[data-testid="ribbon-paste-menu"]')!
  const button = (key: Parameters<typeof translate>[1]) =>
    target.querySelector<HTMLButtonElement>(`[aria-label="${translate(props.lang, key)}"]`)!
  const items = () => [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
  const open = async () => {
    trigger().click()
    await tick()
  }
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
  return {
    editor,
    before,
    target,
    props,
    read,
    defaults,
    paint,
    lock,
    dispose,
    trigger,
    button,
    items,
    open,
    dialog,
  }
}

it.each(['source', 'merge', 'text'] as const)(
  'Docs Svelte Clipboard preserves %s paste and Undo',
  async (mode) => {
    const ui = setup()
    await ui.open()
    ui.items()[['source', 'merge', 'text'].indexOf(mode)]!.click()
    await vi.waitFor(() => expect(ui.editor.getText()).toContain('Clipboard text'))
    expect(ui.read).toHaveBeenCalledTimes(1)
    expect(runFonts(ui.editor)).toEqual([
      'host:Calibri',
      `Clipboard text:${mode === 'source' ? 'Arial' : 'Calibri'}`,
    ])
    expect(ui.editor.getHTML().includes('<strong>')).toBe(mode !== 'text')
    expect(ui.items()).toHaveLength(0)
    expect(ui.editor.commands.undo()).toBe(true)
    expect(ui.editor.getJSON()).toEqual(ui.before)
  },
)

it('Docs Svelte Clipboard preserves the default paste choice and opens its preferences', async () => {
  const ui = setup()
  setDefaultPasteMode('text')
  ui.button('ribbonPaste').click()
  await vi.waitFor(() => expect(ui.editor.getText()).toContain('Clipboard text'))
  expect(ui.editor.getHTML()).not.toContain('<strong>')
  await ui.open()
  ui.items().at(-1)!.click()
  await tick()
  expect(ui.defaults).toHaveBeenCalledTimes(1)
  expect(ui.items()).toHaveLength(0)
})

it('Docs Svelte Clipboard closes its paste menu with Escape and restores trigger focus', async () => {
  const ui = setup()
  await ui.open()
  ui.editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      keyCode: 27,
      bubbles: true,
      cancelable: true,
    }),
  )
  await tick()
  expect(ui.items()).toHaveLength(0)
  expect(document.activeElement).toBe(ui.trigger())
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Svelte Clipboard routes Cut and Copy through the native selection and respects read-only state', async () => {
  const ui = setup()
  const command = vi.fn(() => true)
  Object.defineProperty(document, 'execCommand', { configurable: true, value: command })
  ui.editor.commands.setTextSelection({ from: 1, to: 5 })
  ui.button('ribbonCopyTip').click()
  ui.button('ribbonCutTip').click()
  expect(command.mock.calls).toEqual([['copy'], ['cut']])
  ui.editor.setEditable(false)
  await tick()
  expect(ui.button('ribbonCutTip').disabled).toBe(true)
  expect(ui.button('ribbonPaste').disabled).toBe(true)
  expect(ui.button('ribbonPainterTip').disabled).toBe(true)
  expect(ui.button('ribbonCopyTip').disabled).toBe(false)
  ui.button('ribbonCutTip').click()
  ui.button('ribbonPaste').click()
  ui.button('ribbonCopyTip').click()
  expect(command.mock.calls).toEqual([['copy'], ['cut'], ['copy']])
  expect(ui.read).not.toHaveBeenCalled()
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Svelte Clipboard follows the active editor and painter state', async () => {
  const ui = setup()
  ui.button('ribbonPainterTip').click()
  ui.button('ribbonPainterTip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  expect(ui.paint).toHaveBeenCalledTimes(1)
  expect(ui.lock).toHaveBeenCalledTimes(1)
  ui.props.painter = { locked: true }
  await tick()
  expect(ui.button('ribbonPainterActiveTip').getAttribute('aria-pressed')).toBe('true')
  const other = makePasteEditor()
  disposers.push(() => other.destroy())
  caretIntoEmptyParagraph(other)
  ui.props.editor = other
  ui.props.painterAllowed = false
  await tick()
  expect(ui.button('ribbonPainterActiveTip').disabled).toBe(true)
  ui.button('ribbonPaste').click()
  await vi.waitFor(() => expect(other.getText()).toContain('Clipboard text'))
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Svelte Clipboard retains menu and dialog focus across all languages', async () => {
  const ui = setup()
  await ui.open()
  const trigger = ui.trigger()
  trigger.focus()
  for (const code of LANGS) {
    ui.props.lang = code
    await tick()
    expect(ui.trigger()).toBe(trigger)
    expect(document.activeElement).toBe(trigger)
    expect(ui.items()[0]!.textContent).toContain(translate(code, 'appPasteKeepSource'))
  }
  ui.items()[3]!.click()
  await vi.waitFor(() => expect(ui.dialog()?.querySelectorAll('input')).toHaveLength(2))
  const radio = ui.dialog()!.querySelectorAll<HTMLInputElement>('input')[1]!
  radio.click()
  radio.focus()
  for (const code of LANGS) {
    ui.props.lang = code
    await tick()
    expect(radio.checked).toBe(true)
    expect(document.activeElement).toBe(radio)
    expect(ui.dialog()!.getAttribute('aria-label')).toBe(translate(code, 'ribbonPasteSpecialTitle'))
  }
  radio.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(ui.dialog()).toBeNull()
  expect(document.activeElement).toBe(trigger)
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it.each(['editor', 'dispose'] as const)(
  'Docs Svelte Clipboard removes its dialog on %s change',
  async (change) => {
    const ui = setup()
    await ui.open()
    ui.items()[3]!.click()
    await vi.waitFor(() => expect(ui.dialog()).not.toBeNull())
    expect(ui.target.contains(ui.dialog())).toBe(false)
    if (change === 'dispose') await ui.dispose()
    else {
      const other = makePasteEditor()
      disposers.push(() => other.destroy())
      ui.props.editor = other
      await tick()
    }
    expect(ui.dialog()).toBeNull()
  },
)

it('the Paste menu opens with an arrow key, moves with the arrows and gives the focus back', async () => {
  const ui = setup()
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
  await press('ArrowDown')
  expect(document.activeElement).toBe(ui.items()[1])
  await press('End')
  expect(document.activeElement).toBe(ui.items().at(-1))
  await press('ArrowDown')
  expect(document.activeElement).toBe(ui.items()[0])
  await press('Escape')
  expect(ui.items()).toHaveLength(0)
  expect(document.activeElement).toBe(ui.trigger())
  await press('ArrowUp')
  expect(document.activeElement).toBe(ui.items().at(-1))
  await press('Tab')
  expect(ui.items()).toHaveLength(0)
})
