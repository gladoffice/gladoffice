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

  it('View shows Shift+A once', () => {
    const editor = new Editor()
    const view = render(MenuBar, {
      context: editorContext(editor),
      props: { onImportLottie: () => {} },
    })
    view.getByRole('button', { name: 'View' }).click()
    flushSync()
    const shortcuts = () =>
      view.getAllByRole('menuitemradio').map((item) => item.querySelector('kbd')?.textContent)
    // the mode that is on has no shortcut: Shift+A switches to the other one
    expect(shortcuts()).toEqual([
      editor.mode.mode === 'design' ? undefined : 'Shift+A',
      editor.mode.mode === 'animate' ? undefined : 'Shift+A',
    ])
    expect(shortcuts().filter(Boolean)).toHaveLength(1)
  })

  it('menu shortcuts name the platform modifier, never Ctrl/Cmd', () => {
    const editor = new Editor()
    editor.document.replaceProject(makeProject({ bones: [], nodes: [rect('card', {})] }), true)
    editor.selection.select(['card'])
    const view = render(MenuBar, {
      context: editorContext(editor),
      props: { onImportLottie: () => {} },
    })
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    const labels = [...view.container.querySelectorAll('[role="menu"] kbd')].map(
      (kbd) => kbd.textContent,
    )
    expect(labels.length).toBeGreaterThan(5)
    expect(labels.join(' ')).not.toContain('/Cmd')
    expect(labels).toContain(navigator.platform.includes('Mac') ? '⌘Z' : 'Ctrl+Z')
  })

  it('Edit offers Union, Subtract, Intersect and Exclude for two shapes', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({ bones: [], nodes: [rect('a', {}), rect('b', { x: 20 })] }),
      true,
    )
    editor.selection.select(['a'])
    const view = render(MenuBar, {
      context: editorContext(editor),
      props: { onImportLottie: () => {} },
    })
    // by text: role queries over the whole Edit menu are slow under load
    const item = (name: string) =>
      [...view.container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
        (button) => button.textContent?.trim() === name,
      )!
    const names = ['Union', 'Subtract', 'Intersect', 'Exclude']
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    // one shape is not enough
    for (const name of names) expect(item(name).disabled).toBe(true)
    view.getByRole('button', { name: 'Edit' }).click()
    editor.selection.select(['a', 'b'])
    flushSync()
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    for (const name of names) expect(item(name).disabled).toBe(false)
  })
})
