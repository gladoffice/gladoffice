// SPDX-License-Identifier: Apache-2.0
// The "click to continue saving" dialog shows one request at a time; a newer
// request settles the older one, so no tab waits for a dialog that is gone.
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/platform', () => ({ platform: {} }))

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
