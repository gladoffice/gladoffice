// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { updateWaiting } from '../src/service-worker'

const worker = (name: string) => ({ name }) as unknown as ServiceWorker

it('offers a newer worker that waits behind the one in control', () => {
  const old = worker('old')
  const next = worker('next')
  expect(updateWaiting({ waiting: next, active: old }, old)).toBe(true)
})

it('never calls a first install an update, even when WebKit reports it controlling while waiting', () => {
  const first = worker('first')
  // Chromium and Firefox: nothing controls the page yet.
  expect(updateWaiting({ waiting: first, active: null }, null)).toBe(false)
  // WebKit, seen in a fresh Playwright context: the installed worker is both waiting and controller.
  expect(updateWaiting({ waiting: first, active: null }, first)).toBe(false)
})

it('offers nothing when no worker waits or the page is not controlled', () => {
  const old = worker('old')
  expect(updateWaiting({ waiting: null, active: old }, old)).toBe(false)
  expect(updateWaiting({ waiting: worker('next'), active: old }, null)).toBe(false)
})
