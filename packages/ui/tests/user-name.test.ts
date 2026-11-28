// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The one author name (docs/spec/shell.md, Settings › Comments).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onUserNameChange, readUserName, writeUserName } from '../src/user-name'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('the shared name is stored trimmed and can be cleared', () => {
  expect(readUserName()).toBe('')

  writeUserName('  Alex  ')
  expect(readUserName()).toBe('Alex')
  expect(localStorage.getItem('gladoffice.ui.userName')).toBe('Alex')
  writeUserName('')
  expect(readUserName()).toBe('')

  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  expect(readUserName()).toBe('')
})

it('a name changed in another document reaches this one', () => {
  const listener = vi.fn()
  const stop = onUserNameChange(listener)
  localStorage.setItem('gladoffice.ui.userName', 'Robin')
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice.ui.userName' }))
  expect(listener).toHaveBeenCalledWith('Robin')
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice.ui.theme' }))
  expect(listener).toHaveBeenCalledTimes(1)
  stop()
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice.ui.userName' }))
  expect(listener).toHaveBeenCalledTimes(1)
})
