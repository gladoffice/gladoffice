// SPDX-License-Identifier: Apache-2.0
import { duplexPair } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import {
  createLineDecoder,
  encodeLine,
  message,
  type BridgeMessage,
} from '@gladoffice/bridge-protocol'
import { LiveConnection } from '../src/live/client'

vi.mock('@gladoffice/bridge-protocol/node', async (original) => ({
  ...(await original<typeof import('@gladoffice/bridge-protocol/node')>()),
  listEndpoints: async () => [{ kind: 'web', pid: 1, address: 'test' }],
}))
vi.mock('node:net', () => ({ createConnection: vi.fn() }))
import { createConnection, type Socket } from 'node:net'

afterEach(() => vi.useRealTimers())

async function connect() {
  const [client, page] = duplexPair()
  vi.mocked(createConnection).mockImplementationOnce(() => {
    queueMicrotask(() => client.emit('connect'))
    return client as Socket
  })
  const sent: BridgeMessage[] = []
  const decoder = createLineDecoder((r) => {
    if (r.ok) sent.push(r.message)
  })
  page.on('data', (data) => decoder.push(data))
  const live = await LiveConnection.open({})
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  return { live, page, sent }
}

it('an already cancelled live call never reaches the page', async () => {
  const { live, sent } = await connect()
  const call = live.call('tab_execute', {}, AbortSignal.abort())
  await vi.advanceTimersByTimeAsync(0)
  expect(sent).toEqual([])
  expect(await call).toMatchObject({ ok: false, code: 'stale' })
  live.close()
})

it('a sleeping page cannot hold a cancelled live call open', async () => {
  const { live, sent } = await connect()
  const stop = new AbortController()
  const call = live.call('tab_execute', {}, stop.signal)
  stop.abort()
  await vi.advanceTimersByTimeAsync(0)
  expect(sent).toMatchObject([
    { type: 'call', id: 'c1' },
    { type: 'cancel', id: 'c1' },
  ])
  expect(await Promise.race([call, 'pending'])).toMatchObject({ ok: false, code: 'stale' })
  live.close()
})

it('a late live result cannot answer the next call', async () => {
  const { live, sent, page } = await connect()
  const call = live.call('tabs_list', {}).catch((error: Error) => error.message)
  await vi.advanceTimersByTimeAsync(3600000)
  expect(await Promise.race([call, 'pending'])).toContain('did not answer in time')
  const next = live.call('tabs_list', {})
  for (const id of ['c1', 'c2'])
    page.write(encodeLine(message({ type: 'result', id, reply: { ok: true, value: id } })))
  expect(await next).toEqual({ ok: true, value: 'c2' })
  expect(sent).toMatchObject([
    { type: 'call', id: 'c1' },
    { type: 'cancel', id: 'c1' },
    { type: 'call', id: 'c2' },
  ])
  live.close()
})
