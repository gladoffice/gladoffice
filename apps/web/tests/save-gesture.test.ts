// SPDX-License-Identifier: Apache-2.0
// The "click to continue saving" and confirm dialogs show one request at a time; a newer
// request settles the older one, so no tab waits for a dialog that is gone.
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/platform', () => ({ platform: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key }))

let dialogs: typeof import('../src/lib/dialogs.svelte')
beforeEach(async () => {
  vi.resetModules()
  // like Svelte's $state, the store keeps a proxy of what it is given, never the object itself
  vi.stubGlobal(
    '$state',
    (value: object) =>
      new Proxy(value, {
        set(target, key, next) {
          Reflect.set(target, key, next && typeof next === 'object' ? { ...next } : next)
          return true
        },
      }),
  )
  dialogs = await import('../src/lib/dialogs.svelte')
})

it('a second save gesture request cancels the first instead of leaving it pending', async () => {
  const first = dialogs.askGesture('a.docx', async () => 'a')
  const second = dialogs.askGesture('b.docx', async () => 'b')
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  expect(dialogs.dialogs.saveReady?.name).toBe('b.docx')
  dialogs.dialogs.saveReady!.start()
  await expect(second).resolves.toBe('b')
  expect(dialogs.dialogs.saveReady).toBeUndefined()
})

it('a stale save gesture request never clears the dialog of a newer one', async () => {
  const first = dialogs.askGesture('a.docx', async () => 'a')
  const stale = dialogs.dialogs.saveReady!
  const second = dialogs.askGesture('b.docx', async () => 'b')
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  stale.cancel()
  stale.start()
  expect(dialogs.dialogs.saveReady?.name).toBe('b.docx')
  dialogs.dialogs.saveReady!.cancel()
  await expect(second).rejects.toMatchObject({ name: 'AbortError' })
})

it('answering a confirm question clears it from the dialog store', async () => {
  const answer = dialogs.askConfirm({ title: 'T', message: 'M', confirm: 'OK' })
  dialogs.dialogs.confirm!.answer(true)
  await expect(answer).resolves.toBe(true)
  expect(dialogs.dialogs.confirm).toBeUndefined()
})

it("an editor's message waits for the dialog shown, so two reports show one after the other", async () => {
  const question = dialogs.askConfirm({ message: 'Q', confirm: 'OK' })
  const first = dialogs.askConfirm({ message: 'Report 1', confirm: 'OK', alone: true })
  const second = dialogs.askConfirm({ message: 'Report 2', confirm: 'OK', alone: true })
  await Promise.resolve()
  expect(dialogs.dialogs.confirm?.message).toBe('Q')
  dialogs.dialogs.confirm!.answer(true)
  await expect(question).resolves.toBe(true)
  await vi.waitFor(() => expect(dialogs.dialogs.confirm?.message).toBe('Report 1'))
  dialogs.dialogs.confirm!.answer(true)
  await expect(first).resolves.toBe(true)
  await vi.waitFor(() => expect(dialogs.dialogs.confirm?.message).toBe('Report 2'))
  // the text dialog closes the same way: a message behind it shows after it
  const note = dialogs.askText({ title: 'Note', label: 'Note', confirm: 'Save' })
  await expect(second).resolves.toBe(false)
  const third = dialogs.askConfirm({ message: 'Report 3', confirm: 'OK', alone: true })
  dialogs.dialogs.confirm!.answer(false)
  await expect(note).resolves.toBeUndefined()
  await vi.waitFor(() => expect(dialogs.dialogs.confirm?.message).toBe('Report 3'))
  dialogs.dialogs.confirm!.answer(true)
  await expect(third).resolves.toBe(true)
  // Save As open: the report waits for it too
  const format = { id: 'docx', label: 'Word' } as never
  const saving = dialogs.askSaveFormat('a.docx', [format], undefined)
  const fourth = dialogs.askConfirm({ message: 'Report 4', confirm: 'OK', alone: true })
  await Promise.resolve()
  expect(dialogs.dialogs.confirm).toBeUndefined()
  dialogs.dialogs.saveFormat!.answer(format)
  await expect(saving).resolves.toBe(format)
  await vi.waitFor(() => expect(dialogs.dialogs.confirm?.message).toBe('Report 4'))
  dialogs.dialogs.confirm!.answer(true)
  await expect(fourth).resolves.toBe(true)
})

it('a newer confirm question answers the older one with no, or unanswered when asked so', async () => {
  const unanswered = dialogs.askConfirmAnswer({ title: 'A', message: 'M', confirm: 'OK' })
  const first = dialogs.askConfirm({ title: 'A', message: 'M', confirm: 'OK' })
  await expect(unanswered).resolves.toBeUndefined()
  const second = dialogs.askConfirm({ title: 'B', message: 'M', confirm: 'OK' })
  await expect(first).resolves.toBe(false)
  expect(dialogs.dialogs.confirm?.title).toBe('B')
  dialogs.dialogs.confirm!.answer(true)
  await expect(second).resolves.toBe(true)
  expect(dialogs.dialogs.confirm).toBeUndefined()
})
