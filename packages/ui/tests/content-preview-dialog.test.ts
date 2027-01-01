// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The keyboard in Run script preview and Preview original animation (docs/spec/svg-editor.md,
// Import safety).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import ContentPreviewDialog from '../src/svelte/ContentPreviewDialog.svelte'
import './setup-popover'

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

it('Tab goes from the close button into the preview and on to the button again, both ways', async () => {
  component = mount(ContentPreviewDialog, {
    target: document.body,
    props: {
      title: 'Run script preview',
      closeLabel: 'Close',
      page: 'svg-run',
      message: { html: '' },
      onClose: vi.fn(),
    },
  })
  flushSync()
  const close = document.querySelector<HTMLElement>('[data-close]')!
  const frame = document.querySelector('iframe')!
  const end = document.querySelector<HTMLElement>('dialog > [tabindex="0"]')!
  // as Firefox does: a frame takes no focus while a key is being handled
  let handling = false
  const focus = frame.focus.bind(frame)
  frame.focus = () => void (handling || focus())
  const press = (shiftKey: boolean) => {
    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey,
      bubbles: true,
      cancelable: true,
    })
    handling = true
    document.activeElement!.dispatchEvent(event)
    handling = false
    return event.defaultPrevented
  }
  expect(document.activeElement).toBe(close)
  // not left to the browser: a frame of another process takes the focus late, and the dialog's
  // own watch for a focus that leaves it would send it back to the button
  expect(press(false)).toBe(true)
  await vi.waitFor(() => expect(document.activeElement).toBe(frame))
  // Tab at the end of the frame's page arrives at the last stop, from nowhere the page knows
  end.dispatchEvent(new FocusEvent('focus', { relatedTarget: null }))
  expect(document.activeElement).toBe(close)
  expect(press(true)).toBe(true)
  await vi.waitFor(() => expect(document.activeElement).toBe(frame))
})
