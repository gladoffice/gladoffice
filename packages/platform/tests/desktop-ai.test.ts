// SPDX-License-Identifier: Apache-2.0
// The desktop app's keychain, its own fetch and the bridge channel, over a fake Electron
// preload, and the mobile app over a fake Tauri IPC (docs/spec/ai.md, Desktop;
// docs/spec/desktop-network.md; docs/spec/browser-bridge.md, Desktop endpoint;
// docs/spec/mobile.md).
import { afterEach, describe, expect, it } from 'vitest'
import { createPlatform } from '../src/platform'
import {
  desktopFetch,
  documentPickers,
  desktopFrameOptions,
  desktopKeychain,
  desktopPlatformOptions,
  isDesktopApp,
  isDesktopFrame,
  isTauriMobile,
  pathHandleStorage,
  tauriMobileSystem,
} from '../src/desktop'
import { desktopBridgeChannel } from '../src/desktop-network'
import { fakeElectron, removeFakeElectron, type FakeElectron } from './fake-electron'
import { CloningStorage as MemoryStorage } from './memory-storage'

type Handler = (command: string, args: unknown, headers?: Record<string, string>) => unknown
const calls: {
  command: string
  args: unknown
  body?: Uint8Array
  headers?: Record<string, string>
}[] = []
let app: FakeElectron | undefined

function fakeDesktop(handle: Handler, target: object = globalThis) {
  app = fakeElectron((command, args, body) => {
    calls.push({ command, args, ...(body ? { body } : {}) })
    return handle(command, args)
  }, target)
}
/**
 * The mobile app's Tauri IPC (docs/spec/mobile.md): it answers `handle`; a raw body comes as
 * `args`, with each argument in a header.
 */
function fakeInternals(handle: Handler) {
  return {
    async invoke(command: string, args: unknown, options?: { headers?: Record<string, string> }) {
      calls.push({ command, args, ...(options?.headers ? { headers: options.headers } : {}) })
      return handle(command, args, options?.headers)
    },
  }
}
function fakeMobile(system: 'android' | 'ios', handle: Handler) {
  ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = fakeInternals(handle)
  ;(globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__ = system
}
/** The fetch request a `fetch_send` call described. */
const described = (call: { args: unknown }) =>
  (call.args as { request: { id: string; url: string; headers: string[][] } }).request

afterEach(() => {
  removeFakeElectron()
  delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
  delete (globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__
  delete (globalThis as Record<string, unknown>).top
  calls.length = 0
  app = undefined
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
    expect(await desktopKeychain.get('ai-configuration')).toBeUndefined()
    await desktopKeychain.set('ai-configuration', '{"apiKey":"k"}')
    expect(await desktopKeychain.get('ai-configuration')).toBe('{"apiKey":"k"}')
    await desktopKeychain.delete('ai-configuration')
    expect(await desktopKeychain.get('ai-configuration')).toBeUndefined()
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
    const desktop = createPlatform({ keychain: desktopKeychain, fetch: desktopFetch })
    expect(desktop.keychain).toBe(desktopKeychain)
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
    expect(new TextDecoder().decode(calls[0]!.body)).toBe('{"stream":true}')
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

  it('says when Work fully offline refused the request', async () => {
    fakeDesktop((command) => {
      // the preload rejects with the main process's text
      if (command === 'fetch_send') throw 'offline'
      throw new Error(command)
    })
    const init = { method: 'POST', body: '{}' }
    await expect(desktopFetch('https://api.example.com/v1', init)).rejects.toThrow(
      new TypeError('offline'),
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
    expect([...calls[0]!.body!]).toEqual([...der])
  })

  it('refuses a Request object rather than send it without its method, headers or body', async () => {
    fakeDesktop(() => ({ status: 200, statusText: 'OK', headers: [] }))
    const request = new Request('https://api.example.com/v1', {
      method: 'POST',
      headers: { authorization: 'Bearer k' },
      body: '{}',
    })
    await expect(desktopFetch(request)).rejects.toThrow(TypeError)
    expect(calls).toEqual([])
  })

  it('sends the PUT and PATCH of an upload to Google Drive, a Blob and an empty PUT too', async () => {
    fakeDesktop((command) => {
      if (command === 'fetch_send')
        return { status: 308, statusText: '', headers: [['range', 'bytes=0-6']] }
      if (command === 'fetch_read') return bytes('')
      throw new Error(command)
    })
    const url = 'https://www.googleapis.com/upload'
    const answer = await desktopFetch(url, { method: 'PUT' })
    expect([answer.status, answer.headers.get('range')]).toEqual([308, 'bytes=0-6'])
    await desktopFetch(url, { method: 'PATCH', body: new Blob(['{}', 'x']) })
    const sent = calls.filter(({ command }) => command === 'fetch_send')
    expect(sent.map((call) => (described(call) as { method?: string }).method)).toEqual([
      'PUT',
      'PATCH',
    ])
    expect(sent.map(({ body }) => new TextDecoder().decode(body))).toEqual(['', '{}x'])
    // the IPC copies a view's whole buffer: a piece of a file goes alone
    await desktopFetch(url, { method: 'PUT', body: new Uint8Array([1, 2, 3, 4]).subarray(1, 3) })
    const piece = calls.filter(({ command }) => command === 'fetch_send').at(-1)!.body!
    expect([[...piece], piece.buffer.byteLength]).toEqual([[2, 3], 2])
    await expect(desktopFetch(url, { method: 'PATCH' })).rejects.toThrow(TypeError)
    await expect(desktopFetch(url, { method: 'DELETE' })).rejects.toThrow(TypeError)
  })

  it('sends a GET without a body, as Test connection lists a custom endpoint’s models', async () => {
    fakeDesktop((command) => {
      if (command === 'fetch_send') return { status: 200, statusText: 'OK', headers: [] }
      if (command === 'fetch_read') return bytes('')
      throw new Error(command)
    })
    const response = await desktopFetch('https://llm.example.com/v1/models', {
      headers: { authorization: 'Bearer k' },
      redirect: 'error',
    })
    expect(response.ok).toBe(true)
    const sent = described(calls[0]!) as ReturnType<typeof described> & { method?: string }
    expect(sent.method).toBe('GET')
    expect(calls[0]!.body!.byteLength).toBe(0)
    await expect(
      desktopFetch('https://llm.example.com/v1/models', { method: 'GET', body: 'x' }),
    ).rejects.toThrow(TypeError)
  })

  it('answers an error status with its response and refuses other methods and a POST without a body', async () => {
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
    await expect(
      desktopFetch('https://api.example.com/v1', { method: 'DELETE', body: '{}' }),
    ).rejects.toThrow(TypeError)
    await expect(desktopFetch('https://api.example.com/v1', { method: 'POST' })).rejects.toThrow(
      TypeError,
    )
    await expect(
      desktopFetch('https://api.example.com/v1', { method: 'POST', body: new FormData() }),
    ).rejects.toThrow(TypeError)
    expect(calls.filter((call) => call.command === 'fetch_send')).toHaveLength(1)
  })
})

describe('desktop bridge channel', () => {
  it('takes waiting mail when it starts listening and again on each notification, in order', async () => {
    const outbox = ['{"v":1,"type":"hello"}\n', '', '{"v":1,"type":"call"}\n']
    fakeDesktop((command) => {
      if (command === 'bridge_receive') return bytes(outbox.shift() ?? '')
      if (command === 'bridge_send') return undefined
      throw new Error(command)
    })
    const received: string[] = []
    const channel = desktopBridgeChannel()
    await channel.listen((mail) => received.push(new TextDecoder().decode(mail)))
    expect(app!.listening('bridge-mail')).toBe(1)
    expect(calls[0]).toMatchObject({ command: 'bridge_receive' })
    expect(received).toEqual(['{"v":1,"type":"hello"}\n'])
    // two notifications at once: the second take waits for the first
    app!.emit('bridge-mail', null)
    app!.emit('bridge-mail', null)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(received).toEqual(['{"v":1,"type":"hello"}\n', '{"v":1,"type":"call"}\n'])
    await channel.send('{"v":1,"type":"welcome","session":"d1"}\n')
    const sent = calls.at(-1)!
    expect(sent.command).toBe('bridge_send')
    expect(new TextDecoder().decode(sent.body)).toBe('{"v":1,"type":"welcome","session":"d1"}\n')
  })
})

describe('editor frames in the desktop app', () => {
  it("an editor frame uses the app through its top window's IPC, a browser frame does not", async () => {
    expect(isDesktopApp()).toBe(false)
    expect(isDesktopFrame()).toBe(false)
    const top = {}
    ;(globalThis as Record<string, unknown>).top = top
    fakeDesktop((command) => (command === 'keychain_get' ? 'v' : null), top)
    expect(isDesktopApp()).toBe(false)
    expect(isDesktopFrame()).toBe(true)
    expect(await desktopKeychain.get('ai-configuration')).toBe('v')
    // another origin's top window throws on access: not the app
    Object.defineProperty(globalThis, 'top', {
      configurable: true,
      get() {
        throw new DOMException('Blocked a frame', 'SecurityError')
      },
    })
    expect(isDesktopFrame()).toBe(false)
  })
})

describe('the mobile app', () => {
  it('keeps the keychain and fetch and opens files as a browser does', () => {
    fakeDesktop(() => null)
    const desktop = desktopPlatformOptions()
    expect(desktop.app).toBe('desktop')
    expect(desktop.pickers).toBeDefined()
    expect(isTauriMobile()).toBe(false)
    expect(tauriMobileSystem()).toBeUndefined()
    removeFakeElectron()
    ;(globalThis as Record<string, unknown>).__TAURI_INTERNALS__ = fakeInternals(() => null)
    // Tauri's IPC alone is no app: only the mobile app has it
    expect(isDesktopApp()).toBe(false)
    ;(globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__ = 'android'
    expect(isDesktopApp()).toBe(true)
    expect(isTauriMobile()).toBe(true)
    expect(tauriMobileSystem()).toBe('android')
    const mobile = desktopPlatformOptions()
    expect(mobile).toMatchObject({ keychain: desktopKeychain, fetch: desktopFetch, app: 'mobile' })
    // no open picker: the file input opens files, through the system picker
    expect(mobile.pickers!().showOpenFilePicker).toBeUndefined()
    const platform = createPlatform(mobile)
    expect(platform.app).toBe('mobile')
    expect(platform.keychain).toBe(desktopKeychain)
    expect(platform.network?.fetch).toBe(desktopFetch)
    expect(createPlatform().app).toBeUndefined()
    // an unknown value is not the app
    ;(globalThis as Record<string, unknown>).__GLADOFFICE_MOBILE__ = 'web'
    expect(isTauriMobile()).toBe(false)
  })

  it('an editor frame reads the mobile app from its top window', () => {
    ;(globalThis as Record<string, unknown>).top = {
      __TAURI_INTERNALS__: fakeInternals(() => null),
      __GLADOFFICE_MOBILE__: 'android',
    }
    expect(isDesktopFrame()).toBe(true)
    expect(isTauriMobile()).toBe(true)
    expect(desktopFrameOptions().app).toBe('mobile')
    // a flag without the app's IPC is not the app
    ;(globalThis as Record<string, unknown>).top = { __GLADOFFICE_MOBILE__: 'android' }
    expect(isTauriMobile()).toBe(false)
  })

  it("saves and exports on Android through the system's document picker", async () => {
    const written: Record<string, string> = {}
    let picked: { uri: string; name: string } | null = {
      uri: 'content://docs/document/primary%3ADownload%2Freport.docx',
      name: 'report.docx',
    }
    fakeAndroid(written, () => picked)
    const platform = createPlatform({
      ...desktopPlatformOptions(),
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const file = officeFile('n', 'report.docx', 'one')
    const saved = await platform.files.save(file, { saveAs: true })
    expect(saved.name).toBe('report.docx')
    expect(written[picked.uri]).toBe('one')
    expect(platform.files.lastSaveResult('n')?.method).toBe('file-system')
    expect(calls.map((call) => call.command)).toEqual(['pick_save_document', 'write_document'])
    expect(calls[0]!.args).toEqual({ name: 'report.docx' })
    // Save writes the same document again, without asking
    await platform.files.save({ ...saved, bytes: new TextEncoder().encode('two') })
    expect(written[picked.uri]).toBe('two')
    expect(calls.map((call) => call.command).slice(2)).toEqual(['write_document'])
    // the provider may rename it: the name it gave is the file's name
    picked = { uri: 'content://docs/document/7', name: 'report (1).docx' }
    expect((await platform.files.save(file, { saveAs: true })).name).toBe('report (1).docx')
    // an export is written where the user picks, never downloaded
    picked = { uri: 'content://docs/document/8', name: 'slide.png' }
    expect(await platform.files.export(officeFile('e', 'slide.png', 'png'))).toBe('file-system')
    expect(written['content://docs/document/8']).toBe('png')
    // a closed picker is a cancellation, and nothing is written
    picked = null
    const before = Object.keys(written).length
    await expect(platform.files.save(file, { saveAs: true })).rejects.toMatchObject({
      code: 'cancelled',
    })
    expect(Object.keys(written)).toHaveLength(before)
  })

  it('a save to a full phone says so', async () => {
    const pick = { uri: 'content://docs/document/7', name: 'report.docx' }
    fakeMobile('android', (command) => {
      if (command === 'pick_save_document') return pick
      throw 'disk-full: The document could not be saved, as the device is full.'
    })
    const platform = createPlatform({
      ...desktopPlatformOptions(),
      storage: pathHandleStorage(new MemoryStorage()),
    })
    await expect(
      platform.files.save(officeFile('n', 'report.docx', 'one'), { saveAs: true }),
    ).rejects.toMatchObject({ code: 'disk-full' })
  })

  it('Android saves an audio project and a WAV the first time: the picker made the document in this save', async () => {
    const written: Record<string, string> = {}
    let picked = { uri: 'content://docs/document/9', name: 'Talk.gladaudio' }
    fakeAndroid(written, () => picked)
    const platform = createPlatform({
      ...desktopPlatformOptions(),
      storage: pathHandleStorage(new MemoryStorage()),
    })
    const project = new Uint8Array([
      ...new TextEncoder().encode('PK\x03\x04'),
      ...new Uint8Array(26),
      ...new TextEncoder().encode('mimetypeapplication/vnd.gladoffice.audio+zip'),
    ])
    new DataView(project.buffer).setUint16(26, 8, true)
    await platform.files.save(
      { ...officeFile('a', 'Talk.gladaudio', ''), bytes: project },
      { saveAs: true, extensions: ['gladaudio'] },
    )
    expect(written['content://docs/document/9']).toBeDefined()
    picked = { uri: 'content://docs/document/10', name: 'Take.wav' }
    await platform.files.save(officeFile('w', 'Take.wav', 'RIFF\0\0\0\0WAVEfmt '), {
      saveAs: true,
      extensions: ['wav'],
    })
    expect(written['content://docs/document/10']).toBe('RIFF\0\0\0\0WAVEfmt ')
  })

  it("keeps a saved document's address across restarts and saves to it again", async () => {
    const written: Record<string, string> = {}
    const uri = 'content://docs/document/msf%3A42'
    fakeAndroid(written, () => ({ uri, name: 'notes.md' }))
    const storage = new MemoryStorage()
    const first = createPlatform({
      ...desktopPlatformOptions(),
      storage: pathHandleStorage(storage),
    })
    const file = officeFile('m', 'notes.md', '# one')
    await first.files.save(file, { saveAs: true })
    expect(storage.stores.get('handles')!.get('m')).toEqual({ id: 'm', uri, name: 'notes.md' })
    const restarted = createPlatform({
      ...desktopPlatformOptions(),
      storage: pathHandleStorage(storage),
    })
    calls.length = 0
    await restarted.files.save({ ...file, bytes: new TextEncoder().encode('# two') })
    expect(written[uri]).toBe('# two')
    expect(calls.map((call) => call.command)).toEqual(['write_document'])
    expect(decodeURIComponent(calls[0]!.headers!.uri!)).toBe(uri)
  })

  it('the iOS app and editor frames save as a browser does', async () => {
    fakeMobile('ios', () => null)
    const ios = desktopPlatformOptions()
    expect(ios).toEqual({ keychain: desktopKeychain, fetch: desktopFetch, app: 'mobile' })
    const downloads: string[] = []
    const platform = createPlatform({
      ...ios,
      storage: new MemoryStorage(),
      download: async (file) => void downloads.push(file.name),
    })
    expect(await platform.files.export(officeFile('i', 'a.png', 'x'))).toBe('download')
    expect(downloads).toEqual(['a.png'])
    // an Android editor frame has no pickers: its exports go through the shell
    delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__
    ;(globalThis as Record<string, unknown>).top = {
      __TAURI_INTERNALS__: fakeInternals(() => null),
      __GLADOFFICE_MOBILE__: 'android',
    }
    // no keychain in a frame: only the shell reads the remembered AI key (ai.md)
    expect(desktopFrameOptions()).toEqual({
      fetch: desktopFetch,
      app: 'mobile',
    })
    expect(documentPickers.showOpenFilePicker).toBeUndefined()
  })
})

function officeFile(id: string, name: string, text: string) {
  return {
    id,
    name,
    bytes: new TextEncoder().encode(text),
    mimeType: 'application/octet-stream',
    lastModified: 0,
  }
}

/** The Android app: the document picker answers `pick()`, writes land in `written`. */
function fakeAndroid(
  written: Record<string, string>,
  pick: () => { uri: string; name: string } | null,
) {
  fakeMobile('android', (command, args, headers) => {
    if (command === 'pick_save_document') return pick()
    if (command === 'write_document') {
      written[decodeURIComponent(headers!.uri!)] = new TextDecoder().decode(args as Uint8Array)
      return undefined
    }
    throw new Error(`unexpected ${command}`)
  })
}
