// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The one author name (docs/spec/shell.md, Settings › Comments).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { onUserNameChange, readUserName, writeUserName } from '../src/user-name'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('the name moves over from the comment author, else the PDF author, and the old keys are no longer written', () => {
  expect(readUserName()).toBe('')
  localStorage.setItem('otp.author', 'Pat PDF')
  expect(readUserName()).toBe('Pat PDF')
  expect(localStorage.getItem('gladoffice-name')).toBe('Pat PDF')

  localStorage.clear()
  localStorage.setItem('otp.author', 'Pat PDF')
  localStorage.setItem('gladoffice-comment-author', 'Kim Comments')
  // both differ and neither says when: the comment author's
  expect(readUserName()).toBe('Kim Comments')
  // the new key wins from now on
  localStorage.setItem('gladoffice-comment-author', 'Someone else')
  expect(readUserName()).toBe('Kim Comments')

  writeUserName('  Alex  ')
  expect(readUserName()).toBe('Alex')
  expect(localStorage.getItem('gladoffice-comment-author')).toBe('Someone else')
  expect(localStorage.getItem('otp.author')).toBe('Pat PDF')
  // an emptied name stays empty: no move-over again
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
  localStorage.setItem('gladoffice-name', 'Robin')
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice-name' }))
  expect(listener).toHaveBeenCalledWith('Robin')
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice-theme' }))
  expect(listener).toHaveBeenCalledTimes(1)
  stop()
  window.dispatchEvent(new StorageEvent('storage', { key: 'gladoffice-name' }))
  expect(listener).toHaveBeenCalledTimes(1)
})
