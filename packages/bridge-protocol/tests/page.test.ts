// SPDX-License-Identifier: Apache-2.0
// Hop D envelopes (docs/spec/browser-bridge.md, Hop D).
import { expect, it } from 'vitest'
import { pageEnvelope, readPageEvent, type BridgeMessage } from '../src/index'

const win = { location: { origin: 'https://gladoffice.com' } }
const msg: BridgeMessage = { v: 1, type: 'page_ready' }
const event = (data: unknown, overrides: Partial<{ source: unknown; origin: string }> = {}) => ({
  source: win,
  origin: win.location.origin,
  data,
  ...overrides,
})

it('page envelopes are read only from the same window, origin and direction', () => {
  const envelope = pageEnvelope('to-ext', msg)
  expect(envelope).toEqual({ gladofficeBridge: 1, dir: 'to-ext', msg })
  expect(readPageEvent(event(envelope), 'to-ext', win)).toEqual({ ok: true, message: msg })
  expect(readPageEvent(event(envelope), 'to-page', win)).toBeUndefined()
  expect(readPageEvent(event(envelope, { source: {} }), 'to-ext', win)).toBeUndefined()
  expect(
    readPageEvent(event(envelope, { origin: 'https://evil.example' }), 'to-ext', win),
  ).toBeUndefined()
  expect(readPageEvent(event({ dir: 'to-ext', msg }), 'to-ext', win)).toBeUndefined()
  expect(readPageEvent(event('hello'), 'to-ext', win)).toBeUndefined()
})

it('page envelopes report a malformed message inside a real envelope', () => {
  const data = { gladofficeBridge: 1, dir: 'to-page', msg: { v: 1, type: 'call', id: 'c1' } }
  expect(readPageEvent(event(data), 'to-page', win)).toMatchObject({
    ok: false,
    reason: 'invalid',
    id: 'c1',
    type: 'call',
  })
})
