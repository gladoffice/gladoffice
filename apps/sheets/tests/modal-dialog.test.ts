// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'

import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import { modal } from '@gladoffice/ui/modal'
import { dialogCard, keydown, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | null = null

afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.body.innerHTML = ''
})

/** The chrome's dialog host with one dialog open, as the ribbon would open it. */
async function open(
  command: string,
  actions: Parameters<typeof mountChromePart>[2] = {},
): Promise<HTMLElement> {
  mounted = mountChromePart(Dialogs, {}, actions)
  mounted.chrome.run(command)
  flushSync()
  return dialogCard(mounted.target)
}

const goTo = { actions: { listDefinedNames: () => [], goToReference: () => null } }

/** Browsers turn Escape into the modal dialog's cancel event. */
const cancel = (dialog: Element): Event => {
  const event = new Event('cancel', { cancelable: true })
  dialog.dispatchEvent(event)
  flushSync()
  return event
}

describe('Sheets dialogs: native modal dialogs', () => {
  it('Sheets dialogs are native modal dialogs: Escape (cancel) closes and focus returns to the opener', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const first = await open('goto-open', goTo)
    expect(first.tagName).toBe('DIALOG')
    expect((first as HTMLDialogElement).open).toBe(true)
    expect(showModal).toHaveBeenCalledOnce()
    expect(first.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(first.querySelector('input'))
    // no window key listener: Escape reaches the dialog as cancel, wherever focus is
    keydown(window, { key: 'Escape' })
    flushSync()
    expect(mounted!.chrome.dialog).not.toBeNull()
    expect(cancel(first).defaultPrevented).toBe(true)
    expect(mounted!.chrome.dialog).toBeNull()
    // without user activation Chromium closes on Escape with no cancel event
    mounted!.chrome.run('goto-open')
    flushSync()
    const again = await dialogCard(mounted!.target)
    again.dispatchEvent(new Event('close'))
    flushSync()
    expect(mounted!.chrome.dialog).toBeNull()
    expect(document.activeElement).toBe(opener)
    showModal.mockRestore()
  })

  it('Escape in a search field that has text closes the dialog', () => {
    // Chromium: Escape in a search field with text clears it and fires no cancel
    const card = document.body.appendChild(document.createElement('dialog'))
    const field = card.appendChild(document.createElement('input'))
    field.type = 'search'
    field.value = 'arrow'
    const onClose = vi.fn()
    const action = modal(card, onClose)
    const press = (init: KeyboardEventInit, handled = false): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
        ...init,
      })
      if (handled) event.preventDefault()
      field.dispatchEvent(event)
      return event
    }
    press({ isComposing: true })
    press({}, true)
    expect(onClose).not.toHaveBeenCalled()
    // the browser's own cancel is stopped, so the dialog closes once
    expect(press({}).defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledOnce()
    action.destroy()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('Subtotal: focuses the first control on open and returns focus to the opener on close', async () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const fields = [
      { colIndex: 0, label: 'Region' },
      { colIndex: 1, label: 'Sales' },
    ]
    const dialog = await open('subtotal-open', { actions: { pivotFields: () => fields } })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.contains(document.activeElement)).toBe(true)
    mounted!.chrome.closeDialog()
    flushSync()
    expect(document.activeElement).toBe(opener)
  })

  it('focuses the dialog’s chosen control, not the first one', async () => {
    const dialog = await open('allow-edit-ranges-open', {
      actions: {
        protectedRanges: () => ({
          ranges: [{ name: 'Range1', sqref: 'A1:B2', hasPassword: false }],
          error: null,
        }),
      },
      snapshot: { activeCellA1: 'C3' },
    })
    const first = dialog.querySelector<HTMLElement>('button, input')!
    const chosen = dialog.querySelectorAll('input')[1]!
    expect(document.activeElement).not.toBe(first)
    expect(document.activeElement).toBe(chosen)
    expect(chosen.value).toBe('C3')
  })

  it('a click on the Sheets backdrop cancels; one on the card or its padding does not', async () => {
    const dialog = await open('goto-open', goTo)
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 400, 200))
    const press = (target: Element, clientX: number, clientY: number) => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }))
      flushSync()
    }
    press(dialog.querySelector('input')!, 150, 150)
    press(dialog, 105, 105)
    expect(mounted!.chrome.dialog).not.toBeNull()
    // the backdrop: the dialog itself, outside its box
    press(dialog, 20, 20)
    expect(mounted!.chrome.dialog).toBeNull()
  })

  it('a lazy Sheets dialog shows a busy backdrop until its card loads', async () => {
    mounted = mountChromePart(Dialogs, {}, goTo)
    mounted.chrome.run('goto-open')
    flushSync()
    const busy = mounted.target.querySelector('.dialog-backdrop[aria-busy="true"]')
    expect(busy).not.toBeNull()
    expect(mounted.target.querySelector('[role="dialog"]')).toBeNull()
    await dialogCard(mounted.target)
    expect(mounted.target.querySelector('.dialog-backdrop')).toBeNull()
    // Escape cancels while the body is still loading.
    mounted.chrome.closeDialog()
    mounted.chrome.run('zoom-open')
    flushSync()
    expect(mounted.target.querySelector('.dialog-backdrop[aria-busy="true"]')).not.toBeNull()
    keydown(window, { key: 'Escape' })
    flushSync()
    expect(mounted.chrome.dialog).toBeNull()
  })
})
