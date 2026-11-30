// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Install › Not now on a metered connection (docs/spec/shell.md, Install): the full choice
// stays, the download waits and nothing is fetched.
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../../src/prefetch', () => ({
  cacheOnControl: vi.fn(),
  held: vi.fn(async () => false),
  meteredHere: () => true,
  readToEnd: vi.fn(),
  scheduleIdle: (run: () => void) => run(),
}))

const fetchSpy = vi.fn(async () => new Response('{}'))
vi.stubGlobal('fetch', fetchSpy)

const { OFFLINE_MODE_KEY } = await import('../../src/install-offer')
const { chooseOfflineMode, notNow, offline } = await import('../../src/lib/offline-mode.svelte')

afterEach(() => {
  chooseOfflineMode('light')
  localStorage.clear()
})

it('Not now keeps full chosen, stops asking and downloads nothing', () => {
  chooseOfflineMode('full')
  // a metered connection asks first
  expect(offline.mode).toBe('full')
  expect(offline.status).toBe('metered')
  notNow()
  expect(offline.status).toBe('idle')
  expect(offline.mode).toBe('full')
  expect(localStorage.getItem(OFFLINE_MODE_KEY)).toBe('full')
  expect(fetchSpy).not.toHaveBeenCalled()
})

it('Not now leaves a running or finished download alone', () => {
  offline.status = 'done'
  notNow()
  expect(offline.status).toBe('done')
})
