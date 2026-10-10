// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createCommandRegistry } from '@gladoffice/docs-core/commands'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { homeCommandDefinitions } from '../src/renderer/home-commands'
import Home from '../src/web-svelte/Home.svelte'
import { homeProps } from './helpers/home-props.svelte'

it('Docs Svelte Home keeps focused controls mounted during language changes', async () => {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Selection' }] }],
    },
  })
  editor.commands.setTextSelection({ from: 2, to: 6 })
  const selection = editor.state.selection.toJSON()
  const content = editor.getJSON()
  const commands = createCommandRegistry(
    homeCommandDefinitions({
      editor,
      target: () => editor,
      hasDocument: () => true,
      stylesVisible: () => false,
      marksVisible: () => false,
      showMarks: vi.fn(),
    }),
  )
  const props = homeProps({ editor, commands, lang: 'en', onError: vi.fn() })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Home, { target, props })
  try {
    flushSync()
    const button = target.querySelector<HTMLButtonElement>('[data-command="bold"]')!
    button.focus()
    for (const language of LANGS) {
      props.lang = language
      await tick()
      expect(target.querySelector('[data-command="bold"]')).toBe(button)
      expect(document.activeElement).toBe(button)
      expect(button.textContent).toBe(translate(language, 'ribbonBoldTip'))
      expect(editor.state.selection.toJSON()).toEqual(selection)
      expect(editor.getJSON()).toEqual(content)
    }
  } finally {
    await unmount(component)
    editor.destroy()
    document.body.replaceChildren()
  }
})
