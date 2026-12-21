// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { inputFiles } from '../src/browser'

afterEach(() => vi.useRealTimers())

const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')

it('a file picked long after the window has the focus back still opens', async () => {
  vi.useFakeTimers()
  const picked = inputFiles()
  const input = picker()!
  // a phone's cloud file: the window is in front again while the file downloads
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(5000)
  const file = new File(['a'], 'a.txt')
  Object.defineProperty(input, 'files', { value: [file] })
  input.dispatchEvent(new Event('change'))
  expect(await picked).toEqual([file])
  expect(picker()).toBeNull()
})

it('a cancelled picker gives no file', async () => {
  const picked = inputFiles()
  picker()!.dispatchEvent(new Event('cancel'))
  expect(await picked).toEqual([])
  expect(picker()).toBeNull()
})
