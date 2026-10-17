// SPDX-License-Identifier: Apache-2.0
import {
  CHUNK_THRESHOLD_BYTES,
  chunkMessage,
  pageEnvelope,
  type BridgeMessage,
  type ResultMessage,
  type WindowMessageEvent,
} from '@gladoffice/bridge-protocol'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PAGE_PORT } from '../src/browser'
import { RECONNECT_MS, createContentScript } from '../src/content'
import { FakePort, msg, reassemble } from './fakes'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const ORIGIN = 'https://gladoffice.com'

function setup() {
  const posted: { message: unknown; origin: string }[] = []
  let listener: ((event: WindowMessageEvent) => void) | undefined
  let stateChange: (() => void) | undefined
  const ports: FakePort[] = []
  const env = { alive: true, visible: true, title: 'GladOffice', focused: true }
  const win = {
    location: { origin: ORIGIN },
    postMessage: (message: unknown, origin: string) =>
      posted.push({ message: structuredClone(message), origin }),
    addEventListener: (_type: 'message', l: (event: WindowMessageEvent) => void) => {
      listener = l
    },
  }
  createContentScript({
    window: win,
    connect: (name) => {
      const port = new FakePort(name)
      ports.push(port)
      return port
    },
    alive: () => env.alive,
    state: () => ({ title: env.title, focused: env.focused }),
    onStateChange: (l) => {
      stateChange = l
    },
    visible: () => env.visible,
  })
  return {
    env,
    posted,
    ports,
    get port() {
      return ports.at(-1)!
    },
    /** The page posts an envelope (or anything) as itself. */
    fromPage(data: unknown, source: unknown = win, origin = ORIGIN) {
      listener!({ source, origin, data })
    },
    stateChange: () => stateChange!(),
    /** Messages the content script posted to the page, and forget them. */
    toPage(): BridgeMessage[] {
      return posted.splice(0).map(({ message, origin }) => {
        expect(origin).toBe(ORIGIN)
        const envelope = message as ReturnType<typeof pageEnvelope>
        expect(envelope).toMatchObject({ gladofficeBridge: 1, dir: 'to-page' })
        return envelope.msg
      })
    },
  }
}

it('content script announces itself and connects only after page_ready', () => {
  const cs = setup()
  expect(cs.toPage()).toEqual([msg({ type: 'ext_ready' })])
  expect(cs.ports).toEqual([])
  cs.fromPage(pageEnvelope('to-ext', msg({ type: 'page_ready' })))
  expect(cs.ports).toHaveLength(1)
  expect(cs.port.name).toBe(PAGE_PORT)
  expect(cs.port.sent).toEqual([
    { state: { title: 'GladOffice', focused: true } },
    { msg: msg({ type: 'page_ready' }) },
  ])
  // a second page_ready keeps the port
  cs.fromPage(pageEnvelope('to-ext', msg({ type: 'page_ready' })))
  expect(cs.ports).toHaveLength(1)
})

it('content script forwards only its own window and origin, in its direction', () => {
  const cs = setup()
  cs.fromPage(pageEnvelope('to-ext', msg({ type: 'page_ready' })))
  cs.port.sent.length = 0
  const result = msg({ type: 'result', id: 'c', session: 's', reply: { ok: true, value: 1 } })
  cs.fromPage(pageEnvelope('to-ext', result), {}) // a frame
  cs.fromPage(pageEnvelope('to-ext', result), undefined, 'https://evil.example')
  cs.fromPage(pageEnvelope('to-page', result))
  cs.fromPage({ dir: 'to-ext', msg: result })
  expect(cs.port.sent).toEqual([])
  cs.fromPage(pageEnvelope('to-ext', result))
  expect(cs.port.sent).toEqual([{ msg: result }])
})

it('content script chunks long page messages and reassembles the background ones', () => {
  const cs = setup()
  cs.fromPage(pageEnvelope('to-ext', msg({ type: 'page_ready' })))
  cs.toPage()
  cs.port.sent.length = 0
  const big = msg<ResultMessage>({
    type: 'result',
    id: 'c',
    session: 's',
    reply: { ok: true, value: 'y'.repeat(CHUNK_THRESHOLD_BYTES * 2) },
  })
  cs.fromPage(pageEnvelope('to-ext', big))
  expect(cs.port.sent.length).toBeGreaterThan(1)
  expect(reassemble(cs.port.sent.map((value) => (value as { msg: unknown }).msg))).toEqual([big])

  const call = msg({ type: 'call', id: 'c', session: 's', tool: 't', input: { b: big.reply } })
  for (const part of chunkMessage(call)) cs.port.receive(part)
  expect(cs.toPage()).toEqual([call])
})

it('content script answers a malformed call from the page with an invalid result', () => {
  const cs = setup()
  cs.toPage()
  cs.fromPage({ gladofficeBridge: 1, dir: 'to-ext', msg: { v: 1, type: 'call', id: 'c' } })
  expect(cs.toPage()).toEqual([
    msg({
      type: 'result',
      id: 'c',
      reply: { ok: false, code: 'invalid', message: 'call needs a tool name.' },
    }),
  ])
})

it('content script reports state changes and reconnects a stopped background', () => {
  const cs = setup()
  cs.fromPage(pageEnvelope('to-ext', msg({ type: 'page_ready' })))
  cs.port.sent.length = 0
  cs.stateChange() // nothing changed
  cs.env.title = 'Report.docx - GladOffice'
  cs.stateChange()
  expect(cs.port.sent).toEqual([{ state: { title: 'Report.docx - GladOffice', focused: true } }])

  // the worker stopped while the tab was hidden: back when it shows again
  cs.env.visible = false
  cs.port.close()
  vi.advanceTimersByTime(RECONNECT_MS * 5)
  expect(cs.ports).toHaveLength(1)
  cs.env.visible = true
  cs.stateChange()
  vi.advanceTimersByTime(RECONNECT_MS)
  expect(cs.ports).toHaveLength(2)
  expect(cs.port.sent).toEqual([
    { state: { title: 'Report.docx - GladOffice', focused: true } },
    { msg: msg({ type: 'page_ready' }) },
  ])

  // the extension was removed: no more connections
  cs.env.alive = false
  cs.port.close()
  vi.advanceTimersByTime(RECONNECT_MS * 5)
  expect(cs.ports).toHaveLength(2)
})
