// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A toast's action button (docs/spec/editors.md, Check spelling and Translate slide).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { lazyParts } from './lazy-parts'
import OverlayHost from './OverlayHost.svelte'
import { choiceDialog, finishDialog, overlays, toast } from './overlays.svelte'
import { clearToast } from '../../dev/src/toasts'

beforeAll(async () => void (await lazyParts.choice.load()))
const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  clearToast()
  overlays.dialog = null
  vi.restoreAllMocks()
})

it("a toast's action button runs its action and closes the toast", async () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  const onClick = vi.fn()
  toast('Slide translated.', { action: { label: 'Undo', onClick } })
  const button = await vi.waitFor(() => {
    const found = document.querySelector<HTMLButtonElement>('[role="status"] button')
    if (!found) throw new Error('no toast yet')
    return found
  })
  button.click()
  flushSync()
  expect(onClick).toHaveBeenCalledTimes(1)
  // the toast fades out
  expect(document.querySelector('.app-toast')?.classList.contains('show')).toBe(false)
})

it('a destructive choice that is not the default shows the danger colour without a fill', async () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  void choiceDialog({
    title: 'Use this template',
    choices: [
      { id: 'page', label: 'Replace the current page', primary: true },
      { id: 'design', label: 'Replace the whole design', danger: true },
    ],
  })
  flushSync()
  const button = [...document.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('Replace the whole design'),
  )!
  // outlined in the danger colour (.choice.danger:not(.primary)), not filled
  expect(button.classList.contains('danger')).toBe(true)
  expect(button.classList.contains('primary')).toBe(false)

  finishDialog(null)
})

it('a choice dialog is a native modal dialog, so it opens above an artboard modal and takes the input', () => {
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
  apps.push(mount(OverlayHost, { target: document.body }))
  void choiceDialog({ title: 'Export', choices: [{ id: 'cancel', label: 'Cancel' }] })
  flushSync()
  const dialog = document.querySelector<HTMLDialogElement>('[role="alertdialog"]')!
  expect(dialog.tagName).toBe('DIALOG')
  expect(showModal).toHaveBeenCalledTimes(1)
  // Escape arrives as the dialog's cancel event
  const escape = new Event('cancel', { cancelable: true })
  dialog.dispatchEvent(escape)
  expect(escape.defaultPrevented).toBe(true)
  flushSync()
  expect(overlays.dialog).toBeNull()
})

it('a choice dialog is described by its message', () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  const choices = [{ id: 'keep', label: 'Keep' }]
  void choiceDialog({ title: 'Recording', message: 'It is not saved yet.', choices })
  flushSync()
  const dialog = document.querySelector('[role="alertdialog"]')!
  const message = document.getElementById(dialog.getAttribute('aria-describedby') ?? '')
  expect(message?.textContent?.trim()).toBe('It is not saved yet.')
  finishDialog(null)
})

it('a toast shows in the top layer, so it stays visible over an artboard modal', async () => {
  const showPopover = vi.spyOn(HTMLElement.prototype, 'showPopover')
  apps.push(mount(OverlayHost, { target: document.body }))
  toast('Exported')
  const status = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>('[role="status"]')
    if (!found) throw new Error('no toast yet')
    return found
  })
  expect(status.getAttribute('popover')).toBe('manual')
  expect(showPopover).toHaveBeenCalledTimes(1)
})

it('the choice dialog wraps Tab at its first and last choice, so it never leaves the editor frame', () => {
  apps.push(mount(OverlayHost, { target: document.body }))
  void choiceDialog({
    title: 'Keep fonts',
    choices: [
      { id: 'a', label: 'First', primary: true },
      { id: 'b', label: 'Last' },
    ],
  })
  flushSync()
  const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!
  const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('button')]
  const [first, last] = [buttons[0]!, buttons.at(-1)!]
  last.focus()
  const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  last.dispatchEvent(forward)
  expect(forward.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(first)
  finishDialog(null)
})
