// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, The AI mark: a decorative part loads once per page; a failed load is
// remembered until the next page load and is no new release.
import { expect, it, vi } from 'vitest'
import { optionalOnce } from '../src/optional-load'

it('a failed optional load is remembered for the page and marked as optional', async () => {
  const error = new TypeError('Failed to fetch dynamically imported module: /assets/AiMark-1.js')
  const load = vi.fn(() => Promise.reject(error))
  const part = optionalOnce(load)
  await expect(part()).rejects.toBe(error)
  await expect(part()).rejects.toBe(error)
  expect(load).toHaveBeenCalledOnce()
  // the mark the shell's chunk handler reads (apps/web/tests/stale-build.test.ts)
  expect(Symbol.for('gladoffice.optional-load') in error).toBe(true)
})

it('a loaded optional part is loaded once', async () => {
  const load = vi.fn(async () => ({ default: 1 }))
  const part = optionalOnce(load)
  expect(await part()).toEqual({ default: 1 })
  expect(await part()).toEqual({ default: 1 })
  expect(load).toHaveBeenCalledOnce()
})
