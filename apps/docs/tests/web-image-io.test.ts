// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { flushSync } from 'svelte'
import type { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import type { EditorContext } from '@gladoffice/platform'
import { fromBase64 } from '@gladoffice/platform/base64'
import { commonApi } from '../src/web/shared'
import { mountEditor } from '../src/web/mount'
import type { DocsHost } from '../src/web/host'
import { nativeRootEnvironment } from './helpers/native-test-ui'

// The office converter is not deployed in these tests: its availability probe would
// otherwise read convert/manifest.json, which is not the network use these tests guard.
vi.mock('@gladoffice/office-convert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/office-convert')>()),
  available: async () => false,
}))

// The host the entry hands its controller (the editor's image clipboard).
const hosts = vi.hoisted(() => ({ last: undefined as DocsHost | undefined }))
vi.mock('../src/renderer/document-controller.svelte', async (original) => {
  const actual = await original<typeof import('../src/renderer/document-controller.svelte')>()
  return {
    ...actual,
    createDocumentController: (options: Parameters<typeof actual.createDocumentController>[0]) => {
      hosts.last = options.host
      return actual.createDocumentController(options)
    },
  }
})

const cleanups: (() => void | Promise<void>)[] = []
const bytes = new Uint8Array([0, 1, 255, 127, 128])
const dataUrl = 'data:image/png;base64,AAH/f4A='
beforeEach(() => {
  if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('CSP connect-src denied the request')
    }),
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  flushSync()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function context(): EditorContext {
  return {
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => true),
    platform: {
      files: {
        open: vi.fn(async () => []),
        openHandles: vi.fn(async () => []),
        save: vi.fn(async (file) => file),
        export: vi.fn(async () => 'download' as const),
        fromFile: vi.fn(),
        get: vi.fn(),
        recent: vi.fn(async () => []),
        forget: vi.fn(async () => {}),
        lastSaveResult: vi.fn(),
      },
      settings: { get: vi.fn(async (_key, fallback) => fallback), set: vi.fn() },
      autosave: { put: vi.fn(), get: vi.fn(), list: vi.fn(async () => []), remove: vi.fn() },
      dialogs: { confirm: vi.fn(async () => true), alert: vi.fn() },
    },
  }
}
function host(ctx = context()) {
  const api = commonApi(ctx)
  cleanups.push(() => api.dispose())
  return { api, ctx }
}

describe('Docs browser image reads', () => {
  it.each([
    [dataUrl, 'image/png', bytes],
    ['DATA:IMAGE/JPEG;BASE64,AAH%2Ff4A%3D', 'image/jpeg', bytes],
    ['data:image/png,%00%01%FF%7F%80', 'image/png', bytes],
    [
      'data:image/svg+xml;charset=utf-8,%3Csvg%3Eé%3C%2Fsvg%3E',
      'image/svg+xml',
      new TextEncoder().encode('<svg>é</svg>'),
    ],
  ] satisfies [string, string, Uint8Array][])(
    'Docs image data URLs decode exact bytes without fetch under the existing CSP: %s',
    async (src, mime, expected) => {
      const { api } = host()
      const result = await api.fetchImage(src)
      expect(result.mime).toBe(mime)
      expect([...fromBase64(result.base64)]).toEqual([...expected])
      expect(fetch).not.toHaveBeenCalled()
    },
  )
  it.each(['/images/local.png', `blob:${location.origin}/image-id`])(
    'Docs image reads allow only same-origin image resources and reject redirects: %s',
    async (src) => {
      const { api } = host()
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(bytes, { headers: { 'Content-Type': 'image/png' } }),
      )
      expect(await api.fetchImage(src)).toEqual({ mime: 'image/png', base64: 'AAH/f4A=' })
      expect(fetch).toHaveBeenCalledExactlyOnceWith(new URL(src, location.href).href, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        mode: 'same-origin',
        redirect: 'error',
      })
    },
  )
  it.each([
    'https://other.example/image.png',
    '//other.example/image.png',
    'blob:https://other.example/image-id',
    'file:///image.png',
    'javascript:alert(1)',
  ])('rejects nonlocal image URLs before fetching: %s', async (src) => {
    await expect(host().api.fetchImage(src)).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
  it.each([
    'data:text/plain;base64,QQ==',
    'data:image/png;base64,***',
    'data:image/png;base64',
    'data:;base64,QQ==',
  ])('rejects invalid inline image data without fetching: %s', async (src) => {
    await expect(host().api.fetchImage(src)).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('Docs image reads reject invalid types and the existing size limit', async () => {
    const { api } = host()
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('text', { headers: { 'Content-Type': 'text/plain' } }),
    )
    await expect(api.fetchImage('/not-an-image')).rejects.toThrow(/image/i)
    const arrayBuffer = vi.fn()
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      blob: async () => ({ type: 'image/png', size: 50 * 1024 * 1024 + 1, arrayBuffer }),
    } as unknown as Response)
    await expect(api.fetchImage('/too-large.png')).rejects.toThrow('50 MB')
    expect(arrayBuffer).not.toHaveBeenCalled()
  })
  it('rejects unsuccessful local image responses', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 404 }))
    await expect(host().api.fetchImage('/missing.png')).rejects.toThrow('404')
  })
})

describe('Docs image exports', () => {
  it.each([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/svg+xml', 'svg'],
    ['image/webp', 'webp'],
  ])(
    'Docs Save Image As exports exact bytes without saving a document or touching recents: %s',
    async (mime, extension) => {
      const { api, ctx } = host()
      ctx.file = {
        id: 'source',
        name: 'Source.docx',
        mimeType: 'application/test',
        bytes: new Uint8Array([4, 5]),
        lastModified: 17,
      }
      const source = { ...ctx.file, bytes: ctx.file.bytes.slice() }
      expect(await api.saveImageAs(`data:${mime};base64,AAH/f4A=`)).toEqual({
        ok: true,
        path: `Image.${extension}`,
      })
      expect(ctx.exportFile).toHaveBeenCalledOnce()
      expect(vi.mocked(ctx.exportFile).mock.calls[0][0]).toEqual({
        id: expect.any(String),
        name: `Image.${extension}`,
        mimeType: mime,
        bytes,
        lastModified: expect.any(Number),
      })
      expect(ctx.file).toEqual(source)
      expect(ctx.platform.files.save).not.toHaveBeenCalled()
      expect(ctx.platform.files.export).not.toHaveBeenCalled()
      expect(ctx.platform.files.recent).not.toHaveBeenCalled()
      expect(ctx.onDirty).not.toHaveBeenCalled()
      expect(ctx.onTitle).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
    },
  )
  it.each(['false', 'shell abort'] as const)(
    'Docs Save Image As preserves export cancellation without fallback: %s',
    async (outcome) => {
      const { api, ctx } = host()
      if (outcome === 'false') vi.mocked(ctx.exportFile).mockResolvedValue(false)
      else vi.mocked(ctx.exportFile).mockRejectedValue(new DOMException('Cancelled', 'AbortError'))
      expect(await api.saveImageAs(dataUrl)).toEqual({ ok: false })
      expect(ctx.platform.files.save).not.toHaveBeenCalled()
      expect(ctx.platform.files.export).not.toHaveBeenCalled()
      expect(ctx.onTitle).not.toHaveBeenCalled()
      expect(ctx.onDirty).not.toHaveBeenCalled()
    },
  )
  it('Docs Save Image As propagates export failures', async () => {
    const { api, ctx } = host()
    const failure = new Error('Disk unavailable')
    vi.mocked(ctx.exportFile).mockRejectedValue(failure)
    await expect(api.saveImageAs(dataUrl)).rejects.toBe(failure)
    expect(ctx.platform.files.save).not.toHaveBeenCalled()
  })
})

async function nativeEntry() {
  nativeRootEnvironment()
  const ctx = context()
  const target = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(target, ctx)
  cleanups.push(async () => {
    handle.dispose()
    await Promise.resolve()
    flushSync()
  })
  const before = await handle.save()
  const editor = (window as unknown as { __gladofficeDocs: { editor: Editor } }).__gladofficeDocs
    .editor
  return { api: hosts.last!, handle, before, editor }
}
function clipboard(write?: (items: ClipboardItem[]) => Promise<void>) {
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: write ? { write } : undefined,
  })
  cleanups.push(() => {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else Reflect.deleteProperty(navigator, 'clipboard')
  })
  vi.stubGlobal(
    'ClipboardItem',
    class {
      types: string[]
      constructor(private items: Record<string, Blob>) {
        this.types = Object.keys(items)
      }
      async getType(type: string) {
        return this.items[type]
      }
    },
  )
}
async function blobBytes(blob: Blob) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}
it('Docs native image clipboard copies embedded data without fetching it', async () => {
  const write = vi.fn<(items: ClipboardItem[]) => Promise<void>>(async () => {})
  clipboard(write)
  const view = await nativeEntry()
  const document = view.editor.state.doc
  const history = undoDepth(view.editor.state)
  expect(await view.api.copyImageToClipboard!(dataUrl, '<p>Picture</p>')).toBe(true)
  expect(write).toHaveBeenCalledOnce()
  const item = write.mock.calls[0][0][0]
  expect(item.types).toEqual(['image/png', 'text/html'])
  expect(await blobBytes(await item.getType('image/png'))).toEqual(bytes)
  const html = await blobBytes(await item.getType('text/html'))
  expect(new TextDecoder().decode(html)).toBe('<p>Picture</p>')
  expect(fetch).not.toHaveBeenCalled()
  expect(view.editor.state.doc).toBe(document)
  expect(undoDepth(view.editor.state)).toBe(history)
  expect((await view.handle.save()).bytes).toEqual(view.before.bytes)
})
it('Docs native image clipboard gives a JPEG to the browser as a PNG', async () => {
  const write = vi.fn<(items: ClipboardItem[]) => Promise<void>>(async () => {})
  clipboard(write)
  const view = await nativeEntry()
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 1, close() {} }))
  const canvas = HTMLCanvasElement.prototype
  vi.spyOn(canvas, 'getContext').mockReturnValue({ drawImage() {} } as never)
  vi.spyOn(canvas, 'toBlob').mockImplementation((done, type) => done(new Blob(['png'], { type })))
  const jpeg = dataUrl.replace('png', 'jpeg')
  expect(await view.api.copyImageToClipboard!(jpeg, '<p>Picture</p>')).toBe(true)
  expect(write.mock.calls[0]![0][0]!.types).toEqual(['image/png', 'text/html'])
})
it.each(['unavailable', 'write rejected'] as const)(
  'Docs native image clipboard rejects unavailable APIs and failed writes: %s',
  async (failure) => {
    const write = vi.fn<(items: ClipboardItem[]) => Promise<void>>(async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    })
    clipboard(failure === 'unavailable' ? undefined : write)
    const view = await nativeEntry()
    expect(await view.api.copyImageToClipboard!(dataUrl, '')).toBe(false)
    expect(write).toHaveBeenCalledTimes(failure === 'unavailable' ? 0 : 1)
    expect(fetch).not.toHaveBeenCalled()
  },
)

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept
    reject = fail
  })
  return { promise, resolve, reject }
}

it.each(['before request', 'during read'])(
  'Docs Save Image As cancels disposed hosts and delayed image reads: %s',
  async (when) => {
    const { api, ctx } = host()
    const response = deferred<Response>()
    vi.mocked(fetch).mockImplementationOnce(() => response.promise)
    if (when === 'before request') api.dispose()
    const pending = api.saveImageAs('/images/captured.png')
    api.dispose()
    if (when === 'during read') {
      expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true)
    }
    response.resolve(new Response(bytes, { headers: { 'Content-Type': 'image/png' } }))
    expect(await pending).toEqual({ ok: false })
    expect(fetch).toHaveBeenCalledTimes(when === 'before request' ? 0 : 1)
    expect(ctx.exportFile).not.toHaveBeenCalled()
    expect(ctx.platform.files.export).not.toHaveBeenCalled()
  },
)

it.each(['success', 'failure', 'read failure'])(
  'Docs Save Image As cancels stale export results and late read failures: %s',
  async (outcome) => {
    const { api, ctx } = host()
    const result = deferred<boolean>()
    const response = deferred<Response>()
    vi.mocked(ctx.exportFile).mockImplementationOnce(() => result.promise)
    vi.mocked(fetch).mockImplementationOnce(() => response.promise)
    const pending = api.saveImageAs(outcome === 'read failure' ? '/delayed.png' : dataUrl)
    if (outcome !== 'read failure')
      await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalledOnce())
    api.dispose()
    if (outcome === 'read failure') response.reject(new Error('Closed image read'))
    else if (outcome === 'failure') result.reject(new Error('Closed export'))
    else result.resolve(true)
    expect(await pending).toEqual({ ok: false })
    expect(ctx.platform.files.save).not.toHaveBeenCalled()
  },
)

it('Docs Save Image As rejects a replaced source while decoding or exporting', async () => {
  let source = 'original'
  const ctx = context()
  const api = commonApi(ctx, () => source)
  cleanups.push(() => api.dispose())
  const response = deferred<Response>()
  vi.mocked(fetch).mockImplementationOnce(() => response.promise)
  const reading = api.saveImageAs('/original.png')
  source = 'replacement'
  response.resolve(new Response(bytes, { headers: { 'Content-Type': 'image/png' } }))
  expect(await reading).toEqual({ ok: false })
  expect(ctx.exportFile).not.toHaveBeenCalled()
  const result = deferred<boolean>()
  vi.mocked(ctx.exportFile).mockImplementationOnce(() => result.promise)
  const exporting = api.saveImageAs(dataUrl)
  await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalledOnce())
  source = 'another replacement'
  result.resolve(true)
  expect(await exporting).toEqual({ ok: false })
})
