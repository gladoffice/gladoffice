// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import CopyPromptDialog from '../src/CopyPromptDialog.svelte'
import { agentPanelEnglish } from '../src/agent-panel-strings'

const mounted: ReturnType<typeof mount>[] = []
beforeEach(() => {
  vi.useFakeTimers()
  // jsdom has no modal dialogs
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
})
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
  vi.useRealTimers()
})
function show(copied: boolean, copy = vi.fn(async () => true)) {
  const target = document.body.appendChild(document.createElement('div'))
  mounted.push(
    mount(CopyPromptDialog, {
      target,
      props: {
        prompt: { id: 1, text: 'Use the live tools.\n\nFix the typos.', copied },
        strings: agentPanelEnglish,
        copy,
      },
    }),
  )
  flushSync()
  const dialog = document.querySelector<HTMLDialogElement>('dialog.copy-prompt')!
  const area = dialog.querySelector('textarea')!
  return { dialog, area, copy }
}
const countdown = (dialog: HTMLElement) => dialog.querySelector('.copy-prompt-countdown')

it('the dialog shows the prompt and counts down, and pointer, key or text area stop it', () => {
  const { dialog, area } = show(true)
  expect(dialog.open).toBe(true)
  expect(area.value).toBe('Use the live tools.\n\nFix the typos.')
  expect(dialog.textContent).toContain(agentPanelEnglish.copyPromptCopied)
  expect(countdown(dialog)?.textContent).toBe('This window closes in 5 s')
  vi.advanceTimersByTime(2000)
  flushSync()
  expect(countdown(dialog)?.textContent).toBe('This window closes in 3 s')
  vi.advanceTimersByTime(3000)
  flushSync()
  expect(document.querySelector('dialog.copy-prompt')).toBeNull()

  for (const touch of [
    (d: HTMLDialogElement) => fireEvent.pointerMove(d),
    (d: HTMLDialogElement) => fireEvent.keyDown(d, { key: 'Shift' }),
    (d: HTMLDialogElement) => fireEvent.focus(d.querySelector('textarea')!),
    (d: HTMLDialogElement) => fireEvent.select(d.querySelector('textarea')!),
  ]) {
    const next = show(true)
    vi.advanceTimersByTime(1000)
    touch(next.dialog)
    flushSync()
    expect(countdown(next.dialog)).toBeNull()
    vi.advanceTimersByTime(10_000)
    flushSync()
    expect(next.dialog.isConnected).toBe(true)
    // Close closes it
    fireEvent.click(next.dialog.querySelector<HTMLButtonElement>('.copy-prompt-close')!)
    flushSync()
    expect(next.dialog.isConnected).toBe(false)
  }
})

it('a failed copy says so and never counts down', () => {
  const { dialog } = show(false)
  expect(dialog.textContent).toContain(agentPanelEnglish.copyPromptFailed)
  expect(dialog.textContent).not.toContain(agentPanelEnglish.copyPromptCopied)
  expect(countdown(dialog)).toBeNull()
  vi.advanceTimersByTime(10_000)
  flushSync()
  expect(dialog.isConnected).toBe(true)
})

it('copy again copies the edited prompt', async () => {
  const { dialog, area, copy } = show(false)
  area.value = 'Edited prompt'
  fireEvent.input(area)
  fireEvent.click(dialog.querySelector<HTMLButtonElement>('.copy-prompt-copy')!)
  await vi.waitFor(() => expect(copy).toHaveBeenCalledWith('Edited prompt'))
  await vi.waitFor(() => {
    flushSync()
    expect(dialog.textContent).toContain(agentPanelEnglish.copyPromptCopied)
  })
})
