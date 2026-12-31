// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The page's side of the one-click cut-out (docs/spec/editors.md, Remove Background): an
// aborted request stops the model at once.
import { afterEach, expect, it, vi } from 'vitest'

// the stand-in workers count the messages they get; the native runtime's hello is not one
vi.mock('@gladoffice/heavy-files/native-page', () => ({ serveNativeOnnx: () => {} }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('an aborted request terminates the worker and rejects as a cancellation', async () => {
  const workers: FakeWorker[] = []
  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror = null
    terminate = vi.fn()
    postMessage = vi.fn()
    constructor() {
      workers.push(this)
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  const { findSubject } = await import('../src/client')
  const pixels = { width: 2, height: 1, data: new Uint8ClampedArray(8) }
  const abort = new AbortController()
  const job = findSubject(pixels, undefined, abort.signal)
  expect(workers).toHaveLength(1)
  expect(workers[0]!.postMessage).toHaveBeenCalledOnce()
  abort.abort()
  await expect(job).rejects.toMatchObject({ name: 'AbortError' })
  expect(workers[0]!.terminate).toHaveBeenCalledOnce()
  // a late answer of the stopped worker is dropped; the next request starts a new worker
  workers[0]!.onmessage?.({
    data: { type: 'mask', id: 1, mask: new Uint8ClampedArray(2), backend: 'wasm' },
  })
  void findSubject(pixels)
  expect(workers).toHaveLength(2)
  // a request whose signal is already aborted sends nothing
  const done = new AbortController()
  done.abort()
  await expect(findSubject(pixels, undefined, done.signal)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(workers[1]!.postMessage).toHaveBeenCalledOnce()
})

it('a picture in which the larger model finds no clear subject is cut by the standard one', async () => {
  const asked: boolean[] = []
  let sure = 127
  vi.doMock('../src/channel', () => ({
    ask: async ({ larger }: { larger: boolean }) => {
      asked.push(larger)
      return { type: 'mask', mask: Uint8ClampedArray.of(0, larger ? sure : 255) }
    },
  }))
  vi.doMock('../src/larger', () => ({
    withLarger: (_id: string, larger: () => Promise<unknown>) => larger(),
  }))
  const { findSubject } = await import('../src/client')
  const pixels = { width: 2, height: 1, data: new Uint8ClampedArray(8) }
  expect([...(await findSubject(pixels))]).toEqual([0, 255])
  expect(asked).toEqual([true, false])
  sure = 128
  expect([...(await findSubject(pixels))]).toEqual([0, 128])
  expect(asked).toEqual([true, false, true])
  vi.doUnmock('../src/channel')
  vi.doUnmock('../src/larger')
})

it('the model counts as stored in the desktop app, which carries it, and in a browser only once cached', async () => {
  const match = vi.fn(async () => undefined)
  vi.stubGlobal('caches', { match })
  const web = await import('../src/client')
  expect(await web.isStored()).toBe(false)
  vi.resetModules()
  vi.doMock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => true }))
  const desktop = await import('../src/client')
  expect(await desktop.isStored()).toBe(true)
  vi.doUnmock('@gladoffice/heavy-files/in-app')
})

it('in the apps Colorize and Smart Denoise download their model from our site; the rest is in the app', async () => {
  let cached = false
  vi.stubGlobal('caches', { match: vi.fn(async () => (cached ? {} : undefined)) })
  vi.stubEnv('GLADOFFICE_MODELS_URL', 'https://gladoffice.com/')
  vi.stubEnv('GLADOFFICE_CUTOUT', 'cutout/abc/')
  vi.doMock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => true }))
  const folder = await import('../src/folder')
  // the list is the app's own, never the site's
  const list = {
    [folder.COLORIZE_MODEL_FILE]: [{ url: 'models/aa/c.0.onnx', size: 1, sha256: '' }],
    [folder.DENOISE_MODEL_FILE]: [{ url: 'models/bb/d.onnx', size: 1, sha256: '' }],
  }
  const fetched: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    return new Response(JSON.stringify(list), { headers: { 'content-type': 'application/json' } })
  })
  const { modelInApp } = await import('../src/channel')
  expect(modelInApp(folder.MODEL_FILE)).toBe(true)
  expect(modelInApp(folder.UPSCALE_MODEL_FILE)).toBe(true)
  expect(modelInApp(folder.COLORIZE_MODEL_FILE)).toBe(false)
  expect(modelInApp(folder.DENOISE_MODEL_FILE)).toBe(false)
  expect(folder.modelsSite()).toBe('https://gladoffice.com/')
  const { firstUseMegabytes } = await import('../src/upscale-client')
  // the model alone: the runtime is in the app
  expect(await firstUseMegabytes('colorize')).toBe(124)
  expect(await firstUseMegabytes('denoise')).toBe(53.6)
  expect(await firstUseMegabytes('upscale')).toBe(0)
  expect(fetched.every((url) => url === folder.modelFolder() + 'downloads.json')).toBe(true)
  // once the worker kept its pieces, nothing
  cached = true
  expect(await firstUseMegabytes('colorize')).toBe(0)
  vi.doUnmock('@gladoffice/heavy-files/in-app')
  vi.unstubAllEnvs()
})

it("Smart Upscale & Enhance's first-use note counts only what is not stored yet", async () => {
  let cached: (url: string) => boolean = () => false
  vi.stubGlobal('caches', { match: vi.fn(async (url: string) => (cached(url) ? {} : undefined)) })
  const { firstUseMegabytes } = await import('../src/upscale-client')
  // nothing stored: the model and the WebAssembly runtime
  expect(await firstUseMegabytes()).toBe(5)
  // the runtime stored by Remove background, the AI fill or speech: the model alone
  cached = (url) => url.endsWith('.wasm')
  expect(await firstUseMegabytes()).toBe(2.4)
  // both stored: nothing
  cached = () => true
  expect(await firstUseMegabytes()).toBe(0)
})

it("Smart Denoise's first-use note counts its own model, and its job words are its own", async () => {
  let cached: (url: string) => boolean = () => false
  vi.stubGlobal('caches', { match: vi.fn(async (url: string) => (cached(url) ? {} : undefined)) })
  const { firstUseMegabytes, jobTexts } = await import('../src/upscale-client')
  expect(await firstUseMegabytes('denoise')).toBe(56.2)
  cached = (url) => url.endsWith('.wasm') || url.endsWith('realesr-general-x4v3_fp16.onnx')
  expect(await firstUseMegabytes('denoise')).toBe(53.6)
  const texts = await jobTexts('en', 'denoise')
  expect(texts.progress(3, 40)).toBe('Denoising… 3 of 40')
  expect(texts.closeStops).toMatch(/^Smart Denoise is still running/)
  expect(texts.failed(new Error('no WebGL'))).toBe('Smart Denoise does not work on this device.')
})

it("a failed download of the cut-out model has Smart Upscale's words; a device that cannot run it has none", async () => {
  const { downloadFailedText } = await import('../src/client')
  expect(await downloadFailedText(new Error('Cannot load /cutout/abc/u2netp.onnx'), 'en')).toBe(
    'The model could not be downloaded. Check the connection and try again.',
  )
  expect(await downloadFailedText(new TypeError('Failed to fetch'), 'en')).toMatch(/^The model/)
  expect(await downloadFailedText(new Error('no WebAssembly'), 'en')).toBeNull()
})

it("the first-use note counts the runtime of the backend that will run (WebGPU's is larger)", async () => {
  const { RUNTIMES } = await import('@gladoffice/heavy-files/ort')
  let cached: (url: string) => boolean = (url) => url.endsWith(RUNTIMES.wasm.binary)
  vi.stubGlobal('caches', { match: vi.fn(async (url: string) => (cached(url) ? {} : undefined)) })
  vi.stubGlobal('navigator', {
    gpu: { requestAdapter: async () => ({ info: { isFallbackAdapter: false } }) },
  })
  const { firstUseMegabytes } = await import('../src/upscale-client')
  // WebGPU will run: the WebAssembly runtime stored is not the one it needs
  expect(await firstUseMegabytes()).toBe(7.6)
  cached = (url) => url.endsWith(RUNTIMES.webgpu.binary)
  expect(await firstUseMegabytes()).toBe(2.4)
  // the model stored (a full install) with the WebAssembly runtime: the WebGPU runtime alone
  cached = (url) => url.endsWith(RUNTIMES.wasm.binary) || url.endsWith('.onnx')
  expect(await firstUseMegabytes()).toBe(5.2)
})

it('a runtime stored in pieces counts once every piece is stored', async () => {
  const { RUNTIMES } = await import('@gladoffice/heavy-files/ort')
  const { binary } = RUNTIMES.wasm
  const pieces = (n: number) => binary.replace(/\.wasm$/, `.${n}.wasm`)
  const list = { [binary]: [10, 10] }
  let cached: (url: string) => unknown = (url) =>
    url.endsWith('files.json') ? { json: async () => list } : url.endsWith(pieces(0))
  vi.stubGlobal('caches', { match: vi.fn(async (url: string) => cached(url) || undefined) })
  const { firstUseMegabytes } = await import('../src/upscale-client')
  // the first piece alone is not the runtime
  expect(await firstUseMegabytes()).toBe(5)
  cached = (url) =>
    url.endsWith('files.json')
      ? { json: async () => list }
      : url.endsWith(pieces(0)) || url.endsWith(pieces(1))
  expect(await firstUseMegabytes()).toBe(2.4)
})
