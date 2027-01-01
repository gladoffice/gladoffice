// SPDX-License-Identifier: Apache-2.0
// The phone remote's server against a phone and against others on the network
// (docs/spec/phone-remote.md). It listens on 127.0.0.1 only, on a port the system chooses.
import { once } from 'node:events'
import { request, type IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import type { NetworkInterfaceInfo } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import {
  PhoneRemote,
  phoneAddresses,
  type PhoneEvent,
  type PhoneState,
  type PhoneWords,
} from './phone-remote'

const words: PhoneWords = {
  lang: 'en',
  dir: 'ltr',
  next: 'Next',
  back: 'Back',
  black: 'Black screen',
  notes: 'Speaker notes',
  slides: 'Slides',
  slide: 'Slide {n} of {count}',
  point: 'Touch to point',
  lost: 'Lost',
  ended: 'Ended',
  taken: 'Taken',
}
const slides = [1.5, 1.5, 0.5].map((ratio, i) => ({ ratio, hidden: i === 1 }))
const first: PhoneState = {
  index: 0,
  slide: 'Slide 1 of 3',
  notes: 'Say hello',
  elapsed: '0:00',
  clock: '10:00',
  black: false,
}

let remote: PhoneRemote | undefined
afterEach(() => void remote?.stop())

async function start(patience?: number, port = 0) {
  const events: PhoneEvent[] = []
  remote = new PhoneRemote({
    send: (event) => events.push(event),
    addresses: () => [{ name: 'lo', address: '127.0.0.1' }],
    patience,
    port,
  })
  const { url } = await remote.start(words, slides, first)
  return { url: new URL(url), events }
}

interface Ask {
  method?: string
  path?: string
  headers?: Record<string, string>
  body?: string
}

/** one request; \`path\` is under the token unless it starts with a slash */
async function ask(url: URL, { method = 'GET', path = '', headers = {}, body }: Ask = {}) {
  const whole = path.startsWith('/') ? path : `${url.pathname}${path && `/${path}`}`
  const sent = request({
    host: url.hostname,
    port: url.port,
    path: whole,
    method,
    agent: false,
    headers: { ...(method === 'POST' && { Origin: url.origin }), ...headers },
  })
  sent.end(body)
  const [res] = (await once(sent, 'response')) as [IncomingMessage]
  return res
}
const read = async (res: IncomingMessage) => {
  let text = ''
  for await (const chunk of res) text += String(chunk)
  return text
}
const status = async (url: URL, how?: Ask) => {
  const res = await ask(url, how)
  res.resume()
  return res.statusCode
}
const post = (url: URL, path: string, Cookie = '') =>
  ask(url, { method: 'POST', path, headers: Cookie ? { Cookie } : {} })

async function join(url: URL): Promise<string> {
  const res = await post(url, 'join')
  expect(res.statusCode).toBe(200)
  res.resume()
  return res.headers['set-cookie']![0]!.split(';')[0]!
}
/** the show's messages as they come */
async function listen(url: URL, Cookie: string) {
  const res = await ask(url, { path: 'events', headers: { Cookie } })
  expect(res.statusCode).toBe(200)
  const seen = { text: '', ended: false }
  res.on('data', (chunk) => (seen.text += String(chunk)))
  res.on('close', () => (seen.ended = true))
  const messages = () =>
    [...seen.text.matchAll(/^data: (.+)$/gm)].map(([, json]) => JSON.parse(json!) as object)
  return { res, seen, messages }
}
/** resolves once the server has closed the connection */
const cut = (port: string, send: string) =>
  new Promise<string>((resolve, reject) => {
    const socket = connect(Number(port), '127.0.0.1', () => void (send && socket.write(send)))
    let text = ''
    socket.on('data', (chunk) => (text += String(chunk)))
    socket.on('error', reject)
    socket.on('close', () => resolve(text))
  })

it('the phone opens the page, joins, reads the slide and its commands reach the show', async () => {
  const { url, events } = await start()
  expect(url.pathname).toMatch(/^\/[0-9a-z]{26}$/)
  const page = await ask(url)
  expect(page.headers['content-type']).toBe('text/html; charset=utf-8')
  expect(await read(page)).toContain('<div id="notes"')

  const joined = await post(url, 'join')
  expect(JSON.parse(await read(joined))).toEqual({ words, slides })
  const set = joined.headers['set-cookie']![0]!
  expect(set).toMatch(/^remote=[\w-]{43}; Path=\/[0-9a-z]{26}; HttpOnly; SameSite=Strict$/)
  const cookie = set.split(';')[0]!
  const { messages } = await listen(url, cookie)
  await vi.waitFor(() => expect(messages()).toEqual([first]))
  expect(events).toEqual(['on'])
  for (const command of ['next', 'back', 'black'])
    expect((await post(url, command, cookie)).statusCode).toBe(204)
  expect(events).toEqual(['on', 'next', 'back', 'black'])
})

it('the phone goes to a slide and points at one', async () => {
  const { url, events } = await start()
  const cookie = await join(url)
  events.length = 0
  for (const path of ['go/2', 'point/0/1000', 'point/523/7', 'point'])
    expect((await post(url, path, cookie)).statusCode, path).toBe(204)
  expect(events).toEqual([{ go: 2 }, { point: [0, 1000] }, { point: [523, 7] }, { point: null }])
  events.length = 0
  const odd = ['go', 'go/3', 'go/-1', 'go/1/1', 'go/1.5', 'go/00001', 'point/1', 'point/1/1001']
  for (const path of [...odd, 'point/1/2/3', 'point/a/b', 'next/1', 'join/1'])
    expect((await post(url, path, cookie)).statusCode, path).toBe(404)
  expect((await post(url, 'go/1')).statusCode, 'not the phone').toBe(409)
  expect(events).toEqual([])
})

it('a picture is drawn once, when the phone asks for it, and only for the phone', async () => {
  const { url, events } = await start()
  const Cookie = await join(url)
  const picture = (slide: number, cookie = Cookie) =>
    ask(url, { path: `picture/${slide}`, headers: { Cookie: cookie } })
  expect((await picture(0, '')).statusCode).toBe(409)
  expect((await picture(3)).statusCode).toBe(404)
  expect(events).toEqual([])

  const both = [picture(1), picture(1)]
  await vi.waitFor(() => expect(events).toEqual([{ picture: 1 }]))
  await vi.waitFor(() => {
    remote!.picture(1, Buffer.from('drawn'))
    return Promise.all(both)
  })
  for (const res of [...both, picture(1)]) {
    expect((await res).headers['content-type']).toBe('image/jpeg')
    expect(await read(await res)).toBe('drawn')
  }
  expect(events).toHaveLength(1)
  // one that could not be drawn is not asked for again
  remote!.picture(2, new Uint8Array())
  expect((await picture(2)).statusCode).toBe(404)
  expect(events).toHaveLength(1)
})

it('it asks for its own port first, and takes another when that one is in use', async () => {
  const { url: free } = await start()
  const port = Number(free.port)
  remote!.stop()
  const { url } = await start(undefined, port)
  expect(Number(url.port)).toBe(port)
  // the port of the show before is free at once for a new code
  expect(Number(new URL((await remote!.start(words, slides, first)).url).port)).toBe(port)
  const mine = remote!
  const { url: other } = await start(undefined, port)
  expect(Number(other.port)).not.toBe(port)
  expect(await status(other)).toBe(200)
  mine.stop()
})

it('only what changed is sent, and a phone that comes back gets the whole state', async () => {
  const { url, events } = await start()
  const cookie = await join(url)
  const phone = await listen(url, cookie)
  const second = { ...first, slide: 'Slide 2 of 3', notes: 'Line\n\ndata: {"slide":"x"}' }
  remote!.show(second)
  remote!.show(second)
  remote!.show({ ...second, elapsed: '0:01' })
  await vi.waitFor(() =>
    expect(phone.messages()).toEqual([
      first,
      { slide: second.slide, notes: second.notes },
      { elapsed: '0:01' },
    ]),
  )
  phone.res.destroy()
  await vi.waitFor(() => expect(events).toEqual(['on', 'away']))
  // the same browser needs no new code
  expect((await post(url, 'join', cookie)).statusCode).toBe(200)
  const again = await listen(url, cookie)
  await vi.waitFor(() => expect(again.messages()).toEqual([{ ...second, elapsed: '0:01' }]))
  expect(events).toEqual(['on', 'away', 'on'])
})

it('without the token every request is refused, the page included', async () => {
  const { url, events } = await start()
  const cookie = await join(url)
  const answers = []
  for (const path of [
    '/',
    '/next',
    '/favicon.ico',
    `${url.pathname}x`,
    url.pathname.slice(0, -1),
  ]) {
    const res = await ask(url, { path, headers: { Cookie: cookie } })
    answers.push([res.statusCode, await read(res)])
  }
  expect(new Set(answers.map(String))).toEqual(new Set(['403,This address is not valid.']))
  expect(events).toEqual([])
})

it('ten wrong tokens in a minute shut an address out, the right token too', async () => {
  const { url } = await start()
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    for (let i = 0; i < 10; i++) expect(await status(url, { path: `/${i}` })).toBe(403)
    expect(await status(url, { path: '/11' })).toBe(429)
    expect(await status(url)).toBe(429)
    vi.setSystemTime(Date.now() + 60_001)
    expect(await status(url)).toBe(200)
  } finally {
    vi.useRealTimers()
  }
})

it('a foreign Host is refused', async () => {
  const { url } = await start()
  for (const Host of [
    'evil.example',
    `evil.example:${url.port}`,
    '127.0.0.1',
    `localhost:${url.port}`,
  ])
    expect(await status(url, { headers: { Host } }), Host).toBe(403)
})

it('a foreign Origin is refused, and a POST without one', async () => {
  const { url, events } = await start()
  const Cookie = await join(url)
  for (const Origin of [
    'http://evil.example',
    'null',
    'http://127.0.0.1:1',
    `https://${url.host}`,
  ]) {
    expect(await status(url, { headers: { Origin } }), Origin).toBe(403)
    const how = { method: 'POST', path: 'next', headers: { Origin, Cookie } }
    expect(await status(url, how), Origin).toBe(403)
  }
  const bare = await cut(
    url.port,
    `POST ${url.pathname}/next HTTP/1.1\r\nHost: ${url.host}\r\nCookie: ${Cookie}\r\n\r\n`,
  )
  expect(bare).toMatch(/^HTTP\/1\.1 403 /)
  const allowed = await ask(url)
  expect(Object.keys(allowed.headers).filter((name) => name.includes('allow'))).toEqual([])
  allowed.resume()
  expect(events).toEqual([])
})

it('one phone: another browser is refused until a new code, and the token alone reads nothing', async () => {
  const { url, events } = await start()
  const early = await ask(url, { path: 'events' })
  expect(early.statusCode, 'before anyone joined').toBe(409)
  const cookie = await join(url)
  for (const other of ['', 'remote=', 'remote=wrong', `${cookie}x`, `x${cookie}`]) {
    const res = await post(url, 'join', other)
    expect([res.statusCode, await read(res), res.headers['set-cookie']], other).toEqual([
      409,
      'Taken',
      undefined,
    ])
    expect((await post(url, 'next', other)).statusCode).toBe(409)
    expect(await status(url, { path: 'events', headers: { Cookie: other } })).toBe(409)
  }
  expect(events).toEqual([])

  const again = new URL((await remote!.start(words, slides, first)).url)
  expect(again.pathname).not.toBe(url.pathname)
  expect((await post(again, 'next', cookie)).statusCode, 'the old key').toBe(409)
  expect(await join(again)).not.toBe(cookie)
})

it('a request with a body is refused unread', async () => {
  const { url, events } = await start()
  const Cookie = await join(url)
  const headers = { Cookie }
  expect(await status(url, { method: 'POST', path: 'next', headers, body: 'x' })).toBe(413)
  const head = `POST ${url.pathname}/next HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${url.origin}\r\nCookie: ${Cookie}\r\n`
  // the rest of the body never comes: the connection ends all the same
  expect(await cut(url.port, `${head}Content-Length: 9999999999\r\n\r\nabc`)).toMatch(/ 413 /)
  expect(await cut(url.port, `${head}Transfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n`)).toMatch(
    / 413 /,
  )
  // and headers past 8 KB
  await cut(url.port, `${head}X-Long: ${'x'.repeat(20_000)}\r\n\r\n`)
  expect(events).toEqual([])
  expect(await status(url)).toBe(200)
})

it('an unknown path, method or command does nothing', async () => {
  const { url, events } = await start()
  const headers = { Cookie: await join(url) }
  const answers = async (method: string, ...paths: string[]) => {
    const found = []
    for (const path of paths) found.push(await status(url, { method, path, headers }))
    return found
  }
  expect(await answers('POST', 'end', 'Next', 'next?x=1', 'next/', 'next%00', '__proto__')).toEqual(
    Array(6).fill(404),
  )
  expect(await answers('GET', 'next', 'join')).toEqual([405, 405])
  expect(await answers('POST', '', 'events')).toEqual([405, 405])
  expect(await answers('PUT', 'next', '')).toEqual([405, 405])
  expect(await answers('OPTIONS', 'next')).toEqual([405])
  expect(events).toEqual([])
})

it('a client that never finishes its request is cut off', async () => {
  const { url } = await start(200)
  await Promise.all([
    cut(url.port, ''),
    cut(url.port, `GET ${url.pathname} HTTP/1.1\r\nHost: ${url.host}\r\n`),
  ])
  // a phone that waits for the show is not one of them
  const { seen, messages } = await listen(url, await join(url))
  await cut(url.port, '')
  remote!.show({ ...first, elapsed: '0:09' })
  await vi.waitFor(() => expect(messages()).toHaveLength(2))
  expect(seen.ended).toBe(false)
})

it('a client that stops reading is cut off', async () => {
  const { url, events } = await start()
  const phone = await listen(url, await join(url))
  phone.res.pause()
  await vi.waitFor(() => {
    for (let i = 0; i < 20; i++)
      remote!.show({ ...first, elapsed: String(i), notes: String(i % 10).repeat(100_000) })
    expect(events).toEqual(['on', 'away'])
  })
})

it("stopping ends the page's stream, closes the port and forgets the token", async () => {
  const { url, events } = await start()
  const phone = await listen(url, await join(url))
  expect(remote!.stop()).toBe(true)
  await vi.waitFor(() => expect(phone.seen.ended).toBe(true))
  expect(phone.seen.text).toMatch(/event: end\ndata:\n\n$/)
  await expect(ask(url)).rejects.toThrow('ECONNREFUSED')
  expect(events, 'the page asked for the end itself').toEqual(['on'])
  expect(remote!.stop()).toBe(false)
  remote!.show(first)
})

it('a stop while it starts leaves no server', async () => {
  const { url } = await start()
  const starting = remote!.start(words, slides, first)
  remote!.stop()
  await expect(starting).rejects.toThrow('cancelled')
  await expect(ask(url)).rejects.toThrow('ECONNREFUSED')
  // a second start while the first is on its way: only the second listens
  const [one, two] = await Promise.allSettled([
    remote!.start(words, slides, first),
    remote!.start(words, slides, first),
  ])
  expect(one.status).toBe('rejected')
  expect(await status(new URL((two as PromiseFulfilledResult<{ url: string }>).value.url))).toBe(
    200,
  )
})

it('only addresses a phone can reach are offered, home networks first', async () => {
  const at = (address: string, internal = false, family = 'IPv4') =>
    ({ address, internal, family }) as NetworkInterfaceInfo
  const found = phoneAddresses({
    lo: [at('127.0.0.1', true), at('::1', true, 'IPv6')],
    docker0: [at('172.17.0.1')],
    'vEthernet (WSL)': [at('192.168.99.1')],
    en5: [at('169.254.3.4')],
    eth0: [at('130.60.1.2')],
    en0: [at('10.0.0.5'), at('fe80::1', false, 'IPv6')],
    'Wi-Fi': [at('192.168.1.20')],
  })
  expect(found.map(({ address }) => address)).toEqual([
    '192.168.1.20',
    '10.0.0.5',
    '130.60.1.2',
    '192.168.99.1',
    '172.17.0.1',
  ])
  expect(found[0]).toEqual({ name: 'Wi-Fi', address: '192.168.1.20' })

  const nowhere = new PhoneRemote({ send: () => {}, addresses: () => [] })
  await expect(nowhere.start(words, slides, first)).rejects.toThrow('no-network')
  // an address this computer no longer has: the first one
  const { url } = await start()
  expect((await remote!.start(words, slides, first, '10.9.9.9')).address).toBe(url.hostname)
})
