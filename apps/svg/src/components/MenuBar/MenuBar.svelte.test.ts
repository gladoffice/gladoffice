// SPDX-License-Identifier: Apache-2.0
// The Edit and View menus (docs/spec/svg-editor.md, Menus).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeProject, rect } from '../../bones/testing'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts.svelte'
import { Editor, editorContext } from '../../store/editor.svelte'
import MenuBar from './MenuBar.svelte'

afterEach(() => document.body.replaceChildren())

describe('the menu bar', () => {
  it("the Assets button is a link to the shell library's insert address", async () => {
    const container = document.body.appendChild(document.createElement('div'))
    const openAssets = vi.fn()
    const editor = new Editor({
      keyTarget: container,
      host: {
        request: () => undefined,
        exportFile: async () => false,
        pickFile: async () => null,
        openAssets,
        assetsHref: '#/svg-lib?insert=tab-1',
      },
    })
    render(MenuBar, {
      target: container,
      context: editorContext(editor),
      props: { onImportLottie: () => {} },
    })
    const link = container.querySelector<HTMLElement>('[data-library-button]')!
    expect(link.tagName).toBe('A')
    expect(link.getAttribute('href')).toBe('#/svg-lib?insert=tab-1')
    // a modified click is the browser's (a new tab); a plain one opens the library in place
    await fireEvent.click(link, { ctrlKey: true })
    expect(openAssets).not.toHaveBeenCalled()
    await fireEvent.click(link)
    expect(openAssets).toHaveBeenCalledTimes(1)
  })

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
      // with no menu open, pointing opens nothing; there is no Help menu (editors.md,
      // Keyboard shortcuts button)
      expect(view.queryByRole('button', { name: 'Help' })).toBeNull()
      fireEvent.pointerEnter(button('Edit'))
      flushSync()
      expect(view.queryByRole('menu')).toBeNull()
    } finally {
      stop()
    }
  })

  it('a menu stays in a phone-wide window (shell.md, Menus stay in the window)', () => {
    const width = window.innerWidth
    const box = HTMLElement.prototype.getBoundingClientRect
    window.innerWidth = 390
    // Edit sits at x 182 under a 40 px bar; its menu is 214 px wide
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.classList.contains('gladoffice-menu')) return new DOMRect(0, 0, 214, 300)
      if (this.classList.contains('gladoffice-menubar-button')) return new DOMRect(182, 0, 40, 40)
      return new DOMRect(0, 0, 0, 0)
    }
    try {
      const editor = new Editor()
      const view = render(MenuBar, {
        context: editorContext(editor),
        props: { onImportLottie: () => {} },
      })
      view.getByRole('button', { name: 'Edit' }).click()
      flushSync()
      const menu = view.getByRole('menu')
      // below its button, moved left so its right edge keeps the 8 px margin
      expect(menu.style.position).toBe('fixed')
      expect(menu.style.left).toBe(`${390 - 8 - 214}px`)
      expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(40)
    } finally {
      window.innerWidth = width
      HTMLElement.prototype.getBoundingClientRect = box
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
    // Shift+A toggles Design and Animate: shown on the mode it switches to, never on Code
    expect(editor.mode.mode).toBe('animate')
    expect(shortcuts()).toEqual(['Shift+A', undefined, undefined])
    view.getAllByRole('menuitemradio')[2]!.click()
    flushSync()
    expect([editor.mode.mode, editor.mode.code]).toEqual(['design', true])
    view.getByRole('button', { name: 'View' }).click()
    flushSync()
    expect(shortcuts()).toEqual([undefined, 'Shift+A', undefined])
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

  it('Paste waits for a copy made here, but in the desktop app, which may read the clipboard', () => {
    const paste = () => {
      const editor = new Editor()
      const view = render(MenuBar, {
        context: editorContext(editor),
        props: { onImportLottie: () => {} },
      })
      view.getByRole('button', { name: 'Edit' }).click()
      flushSync()
      const row = view.container.querySelector<HTMLButtonElement>(
        '[data-command="svg.edit.paste"]',
      )!
      const { disabled } = row
      view.unmount()
      return disabled
    }
    expect(paste()).toBe(true)
    vi.stubGlobal('gladofficeDesktop', {})
    expect(paste()).toBe(false)
    vi.unstubAllGlobals()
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

  it('the Edit menu makes and releases a clipping mask', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({ bones: [], nodes: [rect('a', {}), rect('b', { x: 20 })] }),
      true,
    )
    editor.selection.select(['a', 'b'])
    const view = render(MenuBar, {
      context: editorContext(editor),
      props: { onImportLottie: () => {} },
    })
    const item = (name: string) =>
      [...view.container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
        (button) => button.textContent?.trim() === name,
      )!
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    expect(item('Release Clipping Mask').disabled).toBe(true)
    item('Make Clipping Mask').click()
    flushSync()
    const [groupId] = editor.selection.selectedIds
    const group = editor.document.project.nodes[groupId!]
    expect(group).toMatchObject({ type: 'group', clip: true, children: ['a', 'b'] })
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    expect(item('Make Clipping Mask').disabled).toBe(true)
    item('Release Clipping Mask').click()
    flushSync()
    expect(editor.document.project.nodes[groupId!]).not.toHaveProperty('clip')
    editor.document.undo()
    expect(editor.document.project.nodes[groupId!]).toMatchObject({ clip: true })
  })

  it('the Edit menu makes and releases an opacity mask', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({ bones: [], nodes: [rect('a', {}), rect('b', { x: 20 })] }),
      true,
    )
    editor.selection.select(['a', 'b'])
    const view = render(MenuBar, {
      context: editorContext(editor),
      props: { onImportLottie: () => {} },
    })
    const item = (name: string) =>
      [...view.container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
        (button) => button.textContent?.trim() === name,
      )!
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    expect(item('Release Opacity Mask').disabled).toBe(true)
    item('Make Opacity Mask').click()
    flushSync()
    const [groupId] = editor.selection.selectedIds
    expect(editor.document.project.nodes[groupId!]).toMatchObject({
      type: 'group',
      mask: 'luminance',
      children: ['a', 'b'],
    })
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    item('Release Opacity Mask').click()
    flushSync()
    expect(editor.document.project.nodes[groupId!]).not.toHaveProperty('mask')
    editor.document.undo()
    expect(editor.document.project.nodes[groupId!]).toMatchObject({ mask: 'luminance' })
  })
})
