// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A view with its own address over the shell closing onto a tab (docs/spec/libraries.md, 3):
// Back onto the entry it was opened over, waited for; another tab's address in its place.
import { afterEach, expect, it, vi } from 'vitest'
import { hashOverlay } from '../src/lib/hash-overlay'

afterEach(() => vi.restoreAllMocks())

const library = () => hashOverlay((hash) => hash.startsWith('#/image-lib'))

it('closing onto the tab it was opened over goes Back and resolves once Back landed', async () => {
  history.replaceState(null, '', '#/blank')
  const overlay = library()
  overlay.pushed('#/image-lib?new=blank')
  const back = vi.spyOn(history, 'back').mockImplementation(() => {
    history.replaceState(null, '', '#/blank')
    dispatchEvent(new PopStateEvent('popstate'))
    dispatchEvent(new HashChangeEvent('hashchange'))
  })
  let done = false
  const closing = overlay.closedOn('#/blank').then(() => (done = true))
  expect(back).toHaveBeenCalledOnce()
  await closing
  expect(done).toBe(true)
  expect(location.hash).toBe('#/blank')
})

it('closing onto another tab puts its address in place of the library, never Back', async () => {
  history.replaceState(null, '', '#/home')
  const overlay = library()
  overlay.pushed('#/image-lib?insert=poster')
  const back = vi.spyOn(history, 'back')
  await overlay.closedOn('#/poster')
  expect(back).not.toHaveBeenCalled()
  expect(location.hash).toBe('#/poster')
})
