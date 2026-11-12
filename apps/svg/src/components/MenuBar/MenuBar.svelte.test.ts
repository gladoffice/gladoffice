// SPDX-License-Identifier: Apache-2.0
// The Edit, View and Help menus (docs/spec/svg-editor.md, Menus).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { makeProject, rect } from '../../bones/testing'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts.svelte'
import { Editor, editorContext } from '../../store/editor.svelte'
import MenuBar from './MenuBar.svelte'

afterEach(() => document.body.replaceChildren())

describe('the menu bar', () => {
  it('Escape closes the Edit menu and hovering another menu opens it', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const editor = new Editor({ keyTarget: container })
    editor.document.replaceProject(makeProject({ bones: [], nodes: [rect('card', {})] }), true)
    editor.selection.select(['card'])
    const view = render(MenuBar, {
      target: container,
      context: editorContext(editor),
      props: { onImportLottie: () => {} },
    })
    const stop = $effect.root(() => useKeyboardShortcuts(editor))
    try {
      const button = (name: string) => view.getByRole('button', { name })
      const openMenu = () => button('Edit').getAttribute('aria-expanded') === 'true'
      button('Edit').click()
      flushSync()
      expect(openMenu()).toBe(true)

      // pointing at View while Edit is open opens View
      fireEvent.pointerEnter(button('View'))
      flushSync()
      expect(button('View').getAttribute('aria-expanded')).toBe('true')
      expect(openMenu()).toBe(false)
      // Escape closes it, keeps the selection and gives the focus back to its button
      fireEvent.keyDown(view.getAllByRole('menuitemradio')[0], { key: 'Escape' })
      flushSync()
      expect(view.queryByRole('menu')).toBeNull()
      expect(document.activeElement).toBe(button('View'))
      expect(editor.selection.selectedIds).toEqual(['card'])
      // with no menu open, pointing opens nothing
      fireEvent.pointerEnter(button('Help'))
      flushSync()
      expect(view.queryByRole('menu')).toBeNull()
    } finally {
      stop()
    }
  })
})
