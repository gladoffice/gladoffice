// SPDX-License-Identifier: Apache-2.0
// The desktop app's keychain, its own fetch and the bridge channel, over a fake
// `__TAURI_INTERNALS__` (docs/spec/ai.md, Desktop; docs/spec/desktop-network.md;
// docs/spec/browser-bridge.md, Desktop endpoint).
import { afterEach, describe, expect, it } from 'vitest'
import { createPlatform } from '../src/platform'
import {
  desktopBridgeChannel,
  desktopFetch,
  isTauri,
  isTauriFrame,
  isTauriMobile,
  tauriFrameOptions,
  tauriKeychain,
  tauriPlatformOptions,
} from '../src/tauri'

type Handler = (command: string, args: unknown, headers?: Record<string, string>) => unknown
const calls: { command: string; args: unknown; headers?: Record<string, string> }[] = []
let callbacks: ((event: unknown) => void)[] = []

function fakeInternals(handle: Handler) {
  return {
    async invoke(command: string, args: unknown, options?: { headers?: Record<string, string> }) {
      calls.push({ command, args, ...(options?.headers ? { headers: options.headers } : {}) })
      return handle(command, args, options?.headers)
    },
    transformCallback(callback: (event: unknown) => void) {
      callbacks.push(callback)
      return callbacks.length
    },
  }
}
function fakeDesktop(handle: Handler) {
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = fakeInternals(handle)
}
/** The fetch request a `fetch_send` call described (its JSON header). */
const described = (call: { headers?: Record<string, string> }) =>
  JSON.parse(decodeURIComponent(call.headers!.request!)) as {
    id: string
    url: string
    headers: string[][]
  }

afterEach(() => {
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
  delete (globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__
  delete (globalThis as Record<string, unknown>).top
  calls.length = 0
  callbacks = []
})

const bytes = (text: string) => new TextEncoder().encode(text).buffer

describe('desktop keychain', () => {
  it('keeps entries through the app commands and answers a missing one as undefined', async () => {
    const entries = new Map<string, string>()
    fakeDesktop((command, args) => {
      const { name, secret } = args as { name: string; secret?: string }
      if (command === 'keychain_get') return entries.get(name) ?? null
      if (command === 'keychain_set') return void entries.set(name, secret!)
      if (command === 'keychain_delete') return void entries.delete(name)
      throw new Error(command)
    })
    expect(await tauriKeychain.get('ai-configuration')).toBeUndefined()
    await tauriKeychain.set('ai-configuration', '{"apiKey":"k"}')
    expect(await tauriKeychain.get('ai-configuration')).toBe('{"apiKey":"k"}')
    await tauriKeychain.delete('ai-configuration')
    expect(await tauriKeychain.get('ai-configuration')).toBeUndefined()
    expect(calls.map((call) => call.command)).toEqual([
      'keychain_get',
      'keychain_set',
      'keychain_get',
      'keychain_delete',
      'keychain_get',
    ])
  })

  it('is a platform capability only where the app provides it', () => {
    expect(createPlatform().keychain).toBeUndefined()
    expect(createPlatform().network).toBeUndefined()
    const desktop = createPlatform({ keychain: tauriKeychain, fetch: desktopFetch })
    expect(desktop.keychain).toBe(tauriKeychain)
    expect(desktop.network?.fetch).toBe(desktopFetch)
  })
})

describe('desktop fetch', () => {
  it('sends the request through the app and streams the body piece by piece', async () => {
    const pieces = ['data: one\n\n', 'data: two\n\n']
    fakeDesktop((command) => {
      if (command === 'fetch_send')
        return {
          status: 200,
          statusText: 'OK',
          headers: [['content-type', 'text/event-stream']],
        }
      if (command === 'fetch_read') return bytes(pieces.shift() ?? '')
      throw new Error(command)
    })
    const response = await desktopFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer k' },
      body: '{"stream":true}',
      credentials: 'omit',
      redirect: 'error',
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    expect(await response.text()).toBe('data: one\n\ndata: two\n\n')
    const sent = described(calls[0]!)
    expect(sent.url).toBe('https://api.example.com/v1/chat/completions')
    expect(sent.headers).toEqual([
      ['authorization', 'Bearer k'],
      ['content-type', 'application/json'],
    ])
    expect(new TextDecoder().decode(calls[0]!.args as Uint8Array)).toBe('{"stream":true}')
    expect(calls.filter((call) => call.command === 'fetch_read')).toHaveLength(3)
    for (const call of calls.slice(1)) expect((call.args as { id: string }).id).toBe(sent.id)
  })

  it('cancels in the app when the signal aborts, before or while the body streams', async () => {
    let release: (() => void) | undefined
    fakeDesktop((command) => {
      if (command === 'fetch_send') return { status: 200, statusText: 'OK', headers: [] }
      if (command === 'fetch_read')
        return new Promise((_, reject) => (release = () => reject(new Error('cancelled'))))
      if (command === 'fetch_cancel') return release?.()
      throw new Error(command)
    })
    const controller = new AbortController()
    const response = await desktopFetch('https://api.example.com/v1', {
      method: 'POST',
      body: '{}',
      signal: controller.signal,
    })
    const reading = response.text()
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls.map((call) => call.command)).toContain('fetch_cancel')
    const early = new AbortController()
    early.abort()
    await expect(
      desktopFetch('https://api.example.com/v1', {
        method: 'POST',
        body: '{}',
        signal: early.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('fails on a redirect like a browser asked not to follow one, and on an unreachable host', async () => {
    let status = 307
    fakeDesktop((command) => {
      if (command === 'fetch_send') {
        if (status === 0) throw new Error('The provider could not be reached.')
        return { status, statusText: '', headers: [['location', 'https://elsewhere.example/']] }
      }
      if (command === 'fetch_cancel') return undefined
      throw new Error(command)
    })
    const init = { method: 'POST', body: '{}', redirect: 'error' as const }
    await expect(desktopFetch('https://api.example.com/v1', init)).rejects.toThrow(TypeError)
    expect(calls.at(-1)!.command).toBe('fetch_cancel')
    status = 0
    await expect(desktopFetch('https://api.example.com/v1', init)).rejects.toThrow(
      'Failed to fetch',
    )
  })

  it('sends a byte body as it is, as a PDF timestamp request needs', async () => {
    fakeDesktop((command) => {
      if (command === 'fetch_send') return { status: 200, statusText: 'OK', headers: [] }
      if (command === 'fetch_read') return bytes('')
      throw new Error(command)
    })
    const der = new Uint8Array([0x30, 0x03, 0x02, 0x01, 0xff])
    const response = await desktopFetch('https://tsa.example/', {
      method: 'POST',
      headers: { 'content-type': 'application/timestamp-query' },
      body: der.buffer,
    })
    expect(response.ok).toBe(true)
    expect([...(calls[0]!.args as Uint8Array)]).toEqual([...der])
  })

  it('answers an error status with its response and refuses anything but a POST with a body', async () => {
    fakeDesktop((command) => {
      if (command === 'fetch_send') return { status: 401, statusText: 'Unauthorized', headers: [] }
      if (command === 'fetch_read') return bytes('')
      throw new Error(command)
    })
    const response = await desktopFetch('https://api.example.com/v1', {
      method: 'POST',
      body: '{}',
    })
    expect(response.ok).toBe(false)
    expect(response.status).toBe(401)
    await expect(desktopFetch('https://api.example.com/v1')).rejects.toThrow(TypeError)
    await expect(
      desktopFetch('https://api.example.com/v1', { method: 'POST', body: new Blob(['x']) }),
    ).rejects.toThrow(TypeError)
    expect(calls.filter((call) => call.command === 'fetch_send')).toHaveLength(1)
  })
})

describe('desktop bridge channel', () => {
  it('takes waiting mail when it starts listening and again on each notification, in order', async () => {
    const outbox = ['{"v":1,"type":"hello"}\n', '', '{"v":1,"type":"call"}\n']
    fakeDesktop((command) => {
      if (command === 'plugin:event|listen') return 1
      if (command === 'bridge_receive') return bytes(outbox.shift() ?? '')
      if (command === 'bridge_send') return undefined
      throw new Error(command)
    })
    const received: string[] = []
    const channel = desktopBridgeChannel()
    await channel.listen((mail) => received.push(new TextDecoder().decode(mail)))
    expect(calls[0]).toMatchObject({
      command: 'plugin:event|listen',
      args: { event: 'bridge-mail', handler: 1 },
    })
    expect(received).toEqual(['{"v":1,"type":"hello"}\n'])
    // two notifications at once: the second take waits for the first
    callbacks[0]!({})
    callbacks[0]!({})
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(received).toEqual(['{"v":1,"type":"hello"}\n', '{"v":1,"type":"call"}\n'])
    await channel.send('{"v":1,"type":"welcome","session":"d1"}\n')
    const sent = calls.at(-1)!
    expect(sent.command).toBe('bridge_send')
    expect(new TextDecoder().decode(sent.args as Uint8Array)).toBe(
      '{"v":1,"type":"welcome","session":"d1"}\n',
    )
  })
})

describe('editor frames in the desktop app', () => {
  it("an editor frame uses the app through its top window's IPC, a browser frame does not", async () => {
    expect(isTauri()).toBe(false)
    expect(isTauriFrame()).toBe(false)
    ;(globalThis as Record<string, unknown>).top = {
      __TAURI_INTERNALS__: fakeInternals((command) => (command === 'keychain_get' ? 'v' : null)),
    }
    expect(isTauri()).toBe(false)
    expect(isTauriFrame()).toBe(true)
    expect(await tauriKeychain.get('ai-configuration')).toBe('v')
    // another origin's top window throws on access: not the app
    Object.defineProperty(globalThis, 'top', {
      configurable: true,
      get() {
        throw new DOMException('Blocked a frame', 'SecurityError')
      },
    })
    expect(isTauriFrame()).toBe(false)
  })
})

describe('the mobile app', () => {
  it('keeps the keychain and fetch but opens and saves files as a browser does', () => {
    fakeDesktop(() => null)
    const desktop = tauriPlatformOptions()
    expect(desktop.app).toBe('desktop')
    expect(desktop.pickers).toBeDefined()
    expect(isTauriMobile()).toBe(false)
    ;(globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__ = true
    expect(isTauriMobile()).toBe(true)
    const mobile = tauriPlatformOptions()
    expect(mobile).toEqual({ keychain: tauriKeychain, fetch: desktopFetch, app: 'mobile' })
    const platform = createPlatform(mobile)
    expect(platform.app).toBe('mobile')
    expect(platform.keychain).toBe(tauriKeychain)
    expect(platform.network?.fetch).toBe(desktopFetch)
    expect(createPlatform().app).toBeUndefined()
  })

  it('an editor frame reads the mobile app from its top window', () => {
    ;(globalThis as Record<string, unknown>).top = {
      __TAURI_INTERNALS__: fakeInternals(() => null),
      __GLADOFFICE_MOBILE__: true,
    }
    expect(isTauriFrame()).toBe(true)
    expect(isTauriMobile()).toBe(true)
    expect(tauriFrameOptions().app).toBe('mobile')
    // a flag without the app's IPC is not the app
    ;(globalThis as Record<string, unknown>).top = { __GLADOFFICE_MOBILE__: true }
    expect(isTauriMobile()).toBe(false)
  })
})
