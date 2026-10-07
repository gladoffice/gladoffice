// SPDX-License-Identifier: Apache-2.0
// Copyright (c) GladOffice contributors.
import { createServer, type Server } from 'node:http'
import type { Socket } from 'node:net'
import { getGlobalDispatcher, setGlobalDispatcher, type Dispatcher } from 'undici'
import { afterEach, describe, expect, it, vi } from 'vitest'

const servers: Server[] = []
const sockets = new Set<Socket>()
let previousDispatcher: Dispatcher | undefined

async function listen(server: Server, host = '127.0.0.1'): Promise<string> {
  servers.push(server)
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, host, () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP server')
  return `http://${host}:${address.port}`
}

async function proxyFixture(): Promise<{ url: string; destinations: string[] }> {
  const destinations: string[] = []
  const server = createServer()
  server.on('connect', (req, socket) => {
    destinations.push(req.url ?? '')
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    socket.once('data', () => {
      const body = 'proxied response'
      socket.end(
        `HTTP/1.1 200 OK\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
      )
    })
  })
  return { url: await listen(server), destinations }
}

async function prepare(env: NodeJS.ProcessEnv): Promise<void> {
  // prepareCloud is intentionally once per process; each case gets a fresh module.
  vi.resetModules()
  previousDispatcher = getGlobalDispatcher()
  const { prepareCloud } = await import('../src/cloud')
  await prepareCloud(env)
}

afterEach(async () => {
  if (previousDispatcher) {
    const installed = getGlobalDispatcher()
    setGlobalDispatcher(previousDispatcher)
    if (installed !== previousDispatcher) await installed.destroy()
    previousDispatcher = undefined
  }
  for (const socket of sockets) socket.destroy()
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  )
})

describe('prepareCloud proxy exclusions', () => {
  it.each([
    { label: 'NO_PROXY', host: 'localhost', exclusions: { NO_PROXY: 'localhost,127.0.0.1' } },
    {
      label: 'lowercase no_proxy takes precedence',
      host: '127.0.0.1',
      exclusions: { no_proxy: 'localhost,127.0.0.1', NO_PROXY: 'elsewhere.example.test' },
    },
  ])(
    'keeps loopback payloads local with $label and still proxies other hosts',
    async ({ host, exclusions }) => {
      const received: string[] = []
      const localUrl = await listen(
        createServer((req, res) => {
          let body = ''
          req.setEncoding('utf8')
          req.on('data', (part) => (body += part))
          req.on('end', () => {
            received.push(body)
            res.end('local response')
          })
        }),
        host,
      )
      const proxy = await proxyFixture()
      await prepare({ HTTPS_PROXY: proxy.url, ...exclusions })

      const local = await fetch(`${localUrl}/mcp`, { method: 'POST', body: 'private document' })
      expect(await local.text()).toBe('local response')
      expect(received).toEqual(['private document'])
      expect(proxy.destinations).toEqual([])

      // The fixture terminates the proxy tunnel itself; no external host is contacted.
      const external = await fetch('http://public.example.test/document')
      expect(await external.text()).toBe('proxied response')
      expect(proxy.destinations).toEqual(['public.example.test:80'])
    },
  )

  it('honors port-specific exclusions without bypassing the proxy for other ports', async () => {
    const localUrl = await listen(createServer((_req, res) => res.end('local response')))
    const otherUrl = await listen(createServer((_req, res) => res.end('unexpected direct request')))
    const proxy = await proxyFixture()
    await prepare({ HTTPS_PROXY: proxy.url, NO_PROXY: new URL(localUrl).host })

    expect(await (await fetch(localUrl)).text()).toBe('local response')
    expect(await (await fetch(otherUrl)).text()).toBe('proxied response')
    expect(proxy.destinations).toEqual([new URL(otherUrl).host])
  })
})
