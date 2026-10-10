// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createCommandRegistry } from '@gladoffice/docs-core/commands'
import CommandBar from '../src/web-svelte/CommandBar.svelte'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of cleanup.splice(0)) await dispose()
  document.body.replaceChildren()
})

function commandBar() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original' }] }],
    },
  })
  editor.commands.selectAll()
  const commands = createCommandRegistry([
    {
      id: 'bold',
      labelKey: 'appFontBold',
      group: 'text',
      enabled: () => editor.isEditable,
      checked: () => editor.isActive('bold'),
      shortcuts: [{ code: 'KeyB', modifier: 'mod' }],
      run: () => editor.commands.toggleMark('bold'),
    },
  ])
  const target = document.body.appendChild(document.createElement('div'))
  const onError = vi.fn()
  const bar = mount(CommandBar, {
    target,
    props: { editor, commands, lang: 'en', label: 'Home', onError },
  })
  flushSync()
  const dispose = async () => {
    await unmount(bar)
    editor.destroy()
    target.remove()
  }
  cleanup.push(dispose)
  return { editor, target, commands, onError, dispose }
}

it('Docs Svelte command bar shares editing and shortcut dispatch', async () => {
  const { editor, target, onError } = commandBar()
  const button = target.querySelector('button')!
  expect(button.textContent).toBe('Bold')
  expect(button.getAttribute('aria-pressed')).toBe('false')
  button.click()
  await tick()
  expect(editor.isActive('bold')).toBe(true)
  expect(button.getAttribute('aria-pressed')).toBe('true')
  editor.view.dom.focus()
  const key = new KeyboardEvent('keydown', {
    code: 'KeyB',
    key: 'b',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  editor.view.dom.dispatchEvent(key)
  expect(key.defaultPrevented).toBe(true)
  await tick()
  expect(editor.isActive('bold')).toBe(false)
  expect(button.getAttribute('aria-pressed')).toBe('false')
  editor.setEditable(false)
  await tick()
  expect(button.disabled).toBe(true)
  expect(onError).not.toHaveBeenCalled()
})

it('Docs Svelte command bar releases shortcuts on disposal', async () => {
  const { dispose } = commandBar()
  await dispose()
  cleanup.shift()
  const key = new KeyboardEvent('keydown', {
    code: 'KeyB',
    key: 'b',
    ctrlKey: true,
    cancelable: true,
  })
  window.dispatchEvent(key)
  expect(key.defaultPrevented).toBe(false)
})
