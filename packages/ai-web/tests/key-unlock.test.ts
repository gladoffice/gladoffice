// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The passphrase dialog of a sealed key (docs/spec/ai.md, Encrypt the API key with a passphrase).
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { askPassphrase } from '../src/key-unlock'
import { en } from '../src/locales/en'

// jsdom has no modal dialog
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
}
afterEach(() => document.body.replaceChildren())

const dialog = () => document.querySelector<HTMLDialogElement>('dialog.key-unlock')
const field = () => dialog()!.querySelector<HTMLInputElement>('.key-unlock-passphrase')!
function type(passphrase: string) {
  field().value = passphrase
  field().dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  dialog()!.querySelector('form')!.requestSubmit()
}

it('a wrong passphrase keeps the dialog and says so; the right one closes it', async () => {
  const check = vi.fn(async (passphrase: string) => passphrase === 'right')
  const answer = askPassphrase(check)
  await vi.waitFor(() => expect(dialog()).not.toBeNull())
  type('wrong')
  await vi.waitFor(() =>
    expect(dialog()!.querySelector('[role=status]')!.textContent).toContain(en.unlockWrong),
  )
  expect(field().value).toBe('')
  type('right')
  expect(await answer).toBe(true)
  expect(dialog()).toBeNull()
})

it('Cancel answers false, also while a passphrase is still being checked', async () => {
  let finishCheck: (ok: boolean) => void = () => {}
  const answer = askPassphrase(() => new Promise<boolean>((done) => (finishCheck = done)))
  await vi.waitFor(() => expect(dialog()).not.toBeNull())
  type('right')
  dialog()!.querySelector<HTMLButtonElement>('.key-unlock-cancel')!.click()
  expect(await answer).toBe(false)
  finishCheck(true)
  expect(dialog()).toBeNull()
})
