// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createCommandRegistry } from '@gladoffice/docs-core/commands'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { homeCommandDefinitions } from '../src/renderer/home-commands'
import Home from '../src/web-svelte/Home.svelte'
import { homeProps } from './helpers/home-props.svelte'

vi.mock('react', () => {
  throw new Error('Svelte Home must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  document.body.replaceChildren()
})

function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    // JSDOM has no range geometry; browser tests exercise scrolling.
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            { type: 'text', text: 'Bold', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' plain' },
          ],
        },
      ],
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.setTextSelection({ from: 1, to: 5 })
  return editor
}

function setup() {
  const body = makeEditor()
  const find = vi.fn()
  const replace = vi.fn()
  let styles = false
  let marks = false
  const commands = createCommandRegistry(
    homeCommandDefinitions({
      editor: body,
      target: () => props.activeEditor ?? props.editor,
      hasDocument: () => true,
      find,
      replace,
      stylesVisible: () => styles,
      showStyles: (value) => {
        styles = value
      },
      marksVisible: () => marks,
      showMarks: (value) => {
        marks = value
      },
    }),
  )
  const props = homeProps({ editor: body, commands, lang: 'en', onError: vi.fn() })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Home, { target, props })
  const dispose = async () => {
    await unmount(component)
    target.remove()
  }
  disposers.push(dispose)
  flushSync()
  const button = (id: string) => target.querySelector<HTMLButtonElement>(`[data-command="${id}"]`)!
  return { body, props, target, button, dispose, find, replace }
}

it('Docs Svelte Home follows selection, language and active editor changes', async () => {
  const { body, props, button, target } = setup()
  expect(button('bold').getAttribute('aria-pressed')).toBe('true')
  body.commands.setTextSelection({ from: 6, to: 10 })
  await tick()
  expect(button('bold').getAttribute('aria-pressed')).toBe('false')
  button('italic').click()
  await tick()
  expect(body.isActive('italic')).toBe(true)
  expect(button('italic').getAttribute('aria-pressed')).toBe('true')
  const beforeLanguage = body.getJSON()
  props.lang = 'fr'
  await tick()
  expect(button('bold').textContent).toBe(translate('fr', 'ribbonBoldTip'))
  expect(body.getJSON()).toEqual(beforeLanguage)
  expect(target.querySelector('[data-command="direction-rtl"]')).toBeNull()
  props.lang = 'he'
  await tick()
  expect(button('direction-rtl')).not.toBeNull()
  props.lang = 'en'
  const sub = makeEditor()
  props.activeEditor = sub
  await tick()
  expect(button('bold').getAttribute('aria-pressed')).toBe('true')
  button('bold').click()
  await tick()
  expect(sub.isActive('bold')).toBe(false)
  expect(body.getJSON()).toEqual(beforeLanguage)
  expect(button('indent-increase').disabled).toBe(true)
  body.setEditable(false)
  await tick()
  expect(button('italic').disabled).toBe(true)
  body.setEditable(true)
  await tick()
  expect(button('italic').disabled).toBe(false)
  sub.setEditable(false)
  await tick()
  expect(button('italic').disabled).toBe(true)
  expect(button('find').disabled).toBe(false)
})

it('Docs Svelte Home preserves selection on pointer actions and releases listeners', async () => {
  const { body, props, button, dispose } = setup()
  const selection = body.state.selection.toJSON()
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  button('clear-formatting').dispatchEvent(press)
  expect(press.defaultPrevented).toBe(true)
  button('clear-formatting').click()
  await tick()
  expect(body.state.selection.toJSON()).toEqual(selection)
  expect(body.isActive('bold')).toBe(false)
  expect(body.commands.undo()).toBe(true)
  expect(body.isActive('bold')).toBe(true)
  const off = vi.spyOn(body, 'off')
  await dispose()
  disposers.pop()
  expect(off.mock.calls.some(([name]) => name === 'transaction')).toBe(true)
  const key = new KeyboardEvent('keydown', { code: 'KeyB', ctrlKey: true, cancelable: true })
  window.dispatchEvent(key)
  expect(key.defaultPrevented).toBe(false)
  expect(props.onError).not.toHaveBeenCalled()
})

it('Docs Svelte Home keeps Editing and view controls working in read-only documents', async () => {
  const { body, button, find, replace } = setup()
  button('replace').click()
  await tick()
  expect(replace).toHaveBeenCalledOnce()
  body.setEditable(false)
  await tick()
  button('find').click()
  button('styles-pane').click()
  button('show-marks').click()
  await tick()
  expect(find).toHaveBeenCalledOnce()
  expect(button('replace').disabled).toBe(true)
  await vi.waitFor(() => {
    expect(button('styles-pane').getAttribute('aria-pressed')).toBe('true')
    expect(button('show-marks').getAttribute('aria-pressed')).toBe('true')
  })
  body.commands.setTextSelection(3)
  button('select-all').click()
  await tick()
  expect(body.state.selection.to).toBe(body.state.doc.content.size)
})
