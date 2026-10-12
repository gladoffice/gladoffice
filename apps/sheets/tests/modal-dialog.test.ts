// @vitest-environment jsdom
// Modified by GladOffice.
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'

import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import { trapTab } from '../src/renderer/modal-dialog'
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

describe('Sheets dialogs: aria-modal, Escape closes, Tab stays inside', () => {
  it('Go To: aria-modal, Escape closes from the input and from body, Tab stays inside', async () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const first = await open('goto-open', goTo)
    expect(first.getAttribute('aria-modal')).toBe('true')

    const input = first.querySelector('input')!
    expect(document.activeElement).toBe(input)
    keydown(input, { key: 'Escape' })
    flushSync()
    expect(mounted!.chrome.dialog).toBeNull()
    expect(document.activeElement).toBe(opener)

    // Clicking non-focusable card content drops focus to the body.
    mounted!.chrome.run('goto-open')
    flushSync()
    await dialogCard(mounted!.target)
    ;(document.activeElement as HTMLElement).blur()
    keydown(window, { key: 'Escape' })
    flushSync()
    expect(mounted!.chrome.dialog).toBeNull()

    mounted!.chrome.run('goto-open')
    flushSync()
    const dialog = await dialogCard(mounted!.target)
    const field = dialog.querySelector('input')!
    // Go stays disabled until a reference is typed, so Cancel is the last control.
    const last = dialog.querySelector<HTMLButtonElement>('button.secondary')!
    last.focus()
    keydown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(field)
    keydown(field, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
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

  it('Tab from body (after clicking non-focusable chrome) re-enters the card', async () => {
    const dialog = await open('goto-open', goTo)
    const input = dialog.querySelector('input')!
    const cancel = dialog.querySelector<HTMLButtonElement>('button.secondary')!
    input.blur()
    expect(document.activeElement).toBe(document.body)
    keydown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(input)
    input.blur()
    keydown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(cancel)
  })

  it('a click on the backdrop cancels; one on the card does not', async () => {
    const dialog = await open('goto-open', goTo)
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    flushSync()
    expect(mounted!.chrome.dialog).not.toBeNull()
    mounted!.target
      .querySelector('.dialog-backdrop')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    flushSync()
    expect(mounted!.chrome.dialog).toBeNull()
  })

  it('a lazy Sheets dialog shows a busy backdrop until its card loads', async () => {
    mounted = mountChromePart(Dialogs, {}, goTo)
    mounted.chrome.run('goto-open')
    flushSync()
    const busy = mounted.target.querySelector('.dialog-backdrop[aria-busy="true"]')
    expect(busy).not.toBeNull()
    expect(mounted.target.querySelector('[role="dialog"]')).toBeNull()
    const card = await dialogCard(mounted.target)
    expect(card.closest('.dialog-backdrop')!.hasAttribute('aria-busy')).toBe(false)
    // Escape cancels while the body is still loading.
    mounted.chrome.closeDialog()
    mounted.chrome.run('zoom-open')
    flushSync()
    expect(mounted.target.querySelector('.dialog-backdrop[aria-busy="true"]')).not.toBeNull()
    keydown(window, { key: 'Escape' })
    flushSync()
    expect(mounted.chrome.dialog).toBeNull()
  })

  it('trapTab swallows Tab when the card has no focusable control', () => {
    const card = document.createElement('div')
    const event = { shiftKey: false, preventDefault: vi.fn() }
    trapTab(card, event)
    expect(event.preventDefault).toHaveBeenCalled()
  })
})
