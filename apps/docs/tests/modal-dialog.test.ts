// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { createRawSnippet } from 'svelte'
import { act, render } from './helpers/native-test-ui'
import Dialog from '../src/web-svelte/Dialog.svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => vi.restoreAllMocks())

function mountModal() {
  const onClose = vi.fn()
  const view = render(Dialog, {
    label: 'Test modal',
    lang: 'en',
    onClose,
    children: createRawSnippet(() => ({ render: () => '<button>ok</button>' })),
  })
  const dialog = view.container.querySelector('dialog')!
  return { onClose, dialog, cleanup: view.unmount }
}

const press = (target: Element, clientX: number, clientY: number) =>
  act(() => {
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX, clientY }))
  })

describe('Docs dialog shell', () => {
  it('a Docs dialog is the shared frame: a title and a close button that closes it', () => {
    const { onClose, dialog, cleanup } = mountModal()
    expect(dialog.classList.contains('gladoffice-dialog')).toBe(true)
    expect(
      dialog.querySelector('.gladoffice-dialog-header h2.gladoffice-dialog-title')!.textContent,
    ).toBe('Test modal')
    const close = dialog.querySelector<HTMLButtonElement>('.gladoffice-dialog-close')!
    expect(close.getAttribute('aria-label')).toBe('Close')
    // the title bar's close button is not a first-focus target
    expect(close.hasAttribute('data-close')).toBe(true)
    expect(document.activeElement!.textContent).toBe('ok')
    act(() => close.click())
    expect(onClose).toHaveBeenCalledOnce()
    cleanup()
  })

  it('a Docs dialog is a native modal dialog that closes on cancel and a backdrop press, not on its padding', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const { onClose, dialog, cleanup } = mountModal()
    try {
      expect(showModal).toHaveBeenCalledTimes(1)
      expect(dialog.open).toBe(true)
      expect(dialog.getAttribute('role')).toBe('dialog')
      expect(dialog.getAttribute('aria-label')).toBe('Test modal')
      expect(document.activeElement?.textContent).toBe('ok')
      // no window Escape listener any more: Escape arrives as the dialog's cancel event
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(onClose).not.toHaveBeenCalled()
      const cancel = new Event('cancel', { cancelable: true })
      act(() => dialog.dispatchEvent(cancel))
      expect(cancel.defaultPrevented).toBe(true)
      expect(onClose).toHaveBeenCalledTimes(1)
      vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 400, 200))
      press(dialog, 110, 110)
      press(dialog.querySelector('button')!, 200, 200)
      expect(onClose).toHaveBeenCalledTimes(1)
      press(dialog, 20, 20)
      expect(onClose).toHaveBeenCalledTimes(2)
      // without user activation Chromium closes on Escape with no cancel event
      act(() => dialog.dispatchEvent(new Event('close')))
      expect(onClose).toHaveBeenCalledTimes(3)
    } finally {
      await cleanup()
    }
    expect(onClose).toHaveBeenCalledTimes(3)
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('a Docs dialog gives the focus back to the document through its editor, which puts the selection back with it', async () => {
    // the browser alone puts the caret at the start of the text, and ProseMirror keeps that
    // caret when the user clicked in the text less than 300 ms before the dialog closed
    const page = document.body.appendChild(document.createElement('div'))
    page.contentEditable = 'true'
    const focus = vi.fn(() => page.focus())
    Object.assign(page, { editor: { view: { dom: page, isDestroyed: false, focus } } })
    const own = vi.spyOn(page, 'focus')
    const view = render(Dialog, {
      label: 'Test modal',
      lang: 'en',
      onClose: () => {},
      returnFocus: page,
      children: createRawSnippet(() => ({ render: () => '<button>ok</button>' })),
    })
    expect(document.activeElement?.textContent).toBe('ok')
    await view.unmount()
    expect(focus).toHaveBeenCalledOnce()
    expect(own).toHaveBeenCalledOnce()
    expect(own).toHaveBeenCalledWith()
    page.remove()
  })

  it('Escape in a search field that has text closes the dialog', async () => {
    // Chromium: Escape in a search field with text clears it and fires no cancel
    const onClose = vi.fn()
    const view = render(Dialog, {
      label: 'Test modal',
      lang: 'en',
      onClose,
      children: createRawSnippet(() => ({ render: () => '<input type="search" value="Print">' })),
    })
    const dialog = view.container.querySelector('dialog')!
    const field = dialog.querySelector('input')!
    try {
      const composing = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        isComposing: true,
      })
      act(() => field.dispatchEvent(composing))
      const handled = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
      handled.preventDefault()
      act(() => field.dispatchEvent(handled))
      expect(onClose).not.toHaveBeenCalled()
      const escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      })
      act(() => field.dispatchEvent(escape))
      // the browser's own cancel is stopped, so the dialog closes once
      expect(escape.defaultPrevented).toBe(true)
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      await view.unmount()
    }
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closing returns focus to the opener even when close() moves it back to the element focused before', async () => {
    // WebKit: the shell's cleanup runs after Svelte took the open dialog off the page (focus
    // on body), and close() then hands focus back to the element focused at showModal()
    const editor = document.body.appendChild(document.createElement('div'))
    editor.tabIndex = 0
    editor.focus()
    const opener = document.body.appendChild(document.createElement('button'))
    const close = HTMLDialogElement.prototype.close
    vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (
      this: HTMLDialogElement,
    ) {
      close.call(this)
      editor.focus()
    })
    const view = render(Dialog, {
      label: 'Test modal',
      lang: 'en',
      onClose: vi.fn(),
      returnFocus: opener,
      children: createRawSnippet(() => ({ render: () => '<button>ok</button>' })),
    })
    expect(document.activeElement?.textContent).toBe('ok')
    await view.unmount()
    expect(document.activeElement).toBe(opener)
    editor.remove()
    opener.remove()
  })
})
