// SPDX-License-Identifier: Apache-2.0
// docs/spec/publish-sign-in.md, 3. Google's sign-in tests the same listener (cloud-sign-in.test.ts).
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { Loopback } from '../src/loopback'

const taken: Server[] = []
afterEach(() => taken.splice(0).forEach((server) => server.close()))

const back = (ports: number[]) =>
  new Loopback({ ports, path: '/oauth/callback', said: 'Done', patience: 5_000 })

/** another program's port */
async function busy(): Promise<number> {
  const server = createServer()
  taken.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

it('the listener hears one answer with the right state, and closes', async () => {
  const listener = back([0])
  const address = await listener.listen('right')
  expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/)
  expect((await fetch(`${address}?state=wrong&code=x`)).status).toBe(404)
  expect((await fetch(`${address}?code=x`)).status).toBe(404)
  const seen = await fetch(`${address}?state=right&code=c1`)
  expect([seen.status, await seen.text()]).toEqual([200, 'Done'])
  expect((await listener.answer).get('code')).toBe('c1')
  await expect(fetch(`${address}?state=right&code=c2`)).rejects.toThrow()
})

it('a port that is taken leaves the next one, and all taken is said', async () => {
  const [one, two] = [await busy(), await busy()]
  const listener = back([one, 0])
  expect(await listener.listen('s')).not.toContain(`:${one}/`)
  listener.fail('cancelled')
  await expect(listener.answer).rejects.toThrow('cancelled')
  await expect(back([one, two]).listen('s')).rejects.toThrow('port')
})
