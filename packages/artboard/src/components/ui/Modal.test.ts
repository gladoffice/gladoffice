// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { createRawSnippet, flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import Modal from './Modal.svelte'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function setup(open = true) {
  const onClose = vi.fn()
  const view = render(Modal, {
    props: {
      open,
      onClose,
      title: 'Artboard modal',
      children: createRawSnippet(() => ({ render: () => '<input aria-label="Content">' })),
    },
  })
  flushSync()
  return { ...view, onClose, dialog: view.getByRole('dialog') as HTMLDialogElement }
}

it('the artboard modal is a native modal dialog, so Tab stays inside and the page behind is inert', () => {
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
  const close = vi.spyOn(HTMLDialogElement.prototype, 'close')
  const { dialog, unmount } = setup()
  expect(dialog.tagName).toBe('DIALOG')
  expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(
    'Artboard modal',
  )
  expect(showModal).toHaveBeenCalledTimes(1)
  expect(dialog.open).toBe(true)
  unmount()
  expect(close).toHaveBeenCalledTimes(1)
})

it('the artboard modal closes on Escape (cancel), the close button and a backdrop press, not on its padding', async () => {
  const { dialog, onClose, getByRole } = setup()
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 400, 200))
  // inside the box (its padding): stays open
  await fireEvent.pointerDown(dialog, { clientX: 110, clientY: 110 })
  await fireEvent.pointerDown(getByRole('textbox'))
  expect(onClose).not.toHaveBeenCalled()
  // Browsers turn Escape into the dialog's cancel event; the modal closes through onClose
  const escape = new Event('cancel', { cancelable: true })
  dialog.dispatchEvent(escape)
  expect(escape.defaultPrevented).toBe(true)
  await fireEvent.click(getByRole('button', { name: 'Close' }))
  await fireEvent.pointerDown(dialog, { clientX: 20, clientY: 20 })
  expect(onClose).toHaveBeenCalledTimes(3)
})

it('the artboard modal no longer listens for Escape on the window', () => {
  const { onClose } = setup()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(onClose).not.toHaveBeenCalled()
})

it('the artboard modal focuses its first control and returns focus to the opener on close', () => {
  const opener = document.createElement('button')
  document.body.append(opener)
  opener.focus()
  const { getByRole, unmount } = setup()
  expect(document.activeElement).toBe(getByRole('textbox'))
  unmount()
  expect(document.activeElement).toBe(opener)
})

it('the artboard modal wraps Tab at its first and last control, so it never leaves the editor frame', () => {
  const { dialog, getByRole } = setup()
  const close = getByRole('button', { name: 'Close' })
  const field = getByRole('textbox')
  field.focus()
  const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  field.dispatchEvent(forward)
  expect(forward.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(close)
  const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
  close.dispatchEvent(back)
  expect(back.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(field)
  expect(dialog.contains(document.activeElement)).toBe(true)
})
