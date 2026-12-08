// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Escape in an open shared popover (@gladoffice/ui/svelte) closes that popover only and
// cancels the key, so the browser does not cancel the modal Sheets dialog around it;
// focus goes back to the trigger.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import { modal } from '@gladoffice/ui/modal'
import { click, dialogCard, keydown, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
let cleanup: (() => void) | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  cleanup?.()
  cleanup = undefined
})

/** Opens a real Sheets dialog (its card listens for Escape itself). */
async function openDialog(command: string, actions: Parameters<typeof mountChromePart>[2] = {}) {
  mounted = mountChromePart(Dialogs, {}, actions)
  mounted.chrome.run(command)
  flushSync()
  return dialogCard(mounted.target)
}

/** Returns whether the key went on uncancelled (nothing inside the dialog took it). */
function pressEscape(target: HTMLElement): boolean {
  target.focus()
  const passed = keydown(target, { key: 'Escape' })
  flushSync()
  return passed
}

it('Escape in an open palette inside a dialog closes only the palette', async () => {
  const card = await openDialog('format-cells', { actions: { anchorValue: () => null } })
  const tabs = [...card.querySelectorAll<HTMLButtonElement>('.dialog-tabs button')]
  click(tabs.find((tab) => tab.textContent?.trim() === 'Font')!)
  const well = card.querySelector<HTMLButtonElement>('.color-well')!
  click(well)
  // the palette loads on first open
  await vi.waitFor(() => {
    flushSync()
    expect(card.querySelector('.gcp-swatch')).not.toBeNull()
  })
  expect(pressEscape(card.querySelector<HTMLButtonElement>('.gcp-swatch')!)).toBe(false)
  expect(mounted!.chrome.dialog).not.toBeNull()
  expect(card.querySelector('.gcp-swatch')).toBeNull()
  expect(document.activeElement).toBe(well)
})

it('Escape in an open list inside a dialog closes only the list', async () => {
  const fields = [
    { colIndex: 0, label: 'Region' },
    { colIndex: 1, label: 'Sales' },
  ]
  const card = await openDialog('subtotal-open', { actions: { pivotFields: () => fields } })
  const trigger = card.querySelector<HTMLButtonElement>('.gs-dd-btn')!
  click(trigger)
  expect(card.querySelector('.gs-dd-pop')).not.toBeNull()
  expect(pressEscape(trigger)).toBe(false)
  expect(mounted!.chrome.dialog).not.toBeNull()
  expect(card.querySelector('.gs-dd-pop')).toBeNull()
})

it('Escape in an open ribbon menu inside a dialog closes only the menu', () => {
  // the dialog sits between the app root (where Svelte delegates onkeydown) and the menu
  const root = document.body.appendChild(document.createElement('div'))
  let closed = false
  const app = mount(MenuSelect, {
    target: root,
    props: {
      label: 'Border',
      options: () => [
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
      ],
      onPick: () => {},
    },
  })
  flushSync()
  const card = root.appendChild(document.createElement('dialog'))
  card.append(root.querySelector('.menu-select')!)
  const action = modal(card, () => (closed = true))
  cleanup = () => {
    action.destroy()
    void unmount(app)
    root.remove()
  }
  const trigger = card.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!
  click(trigger)
  expect(pressEscape(card.querySelector<HTMLButtonElement>('[role="option"]')!)).toBe(false)
  expect(closed).toBe(false)
  expect(card.querySelector('[role="listbox"]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  // with the menu closed, the dialog takes Escape itself and closes
  expect(pressEscape(trigger)).toBe(false)
  expect(closed).toBe(true)
})
