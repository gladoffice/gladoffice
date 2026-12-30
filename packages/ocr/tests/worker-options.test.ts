// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, Multi-core OCR: a failing page, a worker that dies
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const tesseract = vi.hoisted(() => ({
  options: [] as Record<string, unknown>[],
  raw: null as unknown,
  start: null as ((options: Record<string, unknown>) => Promise<unknown>) | null,
}))
vi.mock('tesseract.js', () => ({
  OEM: { LSTM_ONLY: 1 },
  createWorker: async (_langs: string[], _oem: number, options: Record<string, unknown>) => {
    tesseract.options.push(options)
    if (tesseract.start) return tesseract.start(options)
    return { worker: tesseract.raw }
  },
}))

it('a failed recognition never throws outside its own promise', async () => {
  const { createOcrWorker } = await import('../src/index')
  await createOcrWorker(['eng'], { langPath: '/x' })
  const handler = tesseract.options[0]!.errorHandler as (e: unknown) => void
  expect(handler).toBeTypeOf('function')
  expect(() => handler(new Error('bad page'))).not.toThrow()
})

it('a worker that dies says so, in Node and in a browser', async () => {
  const { createOcrWorker } = await import('../src/index')
  // Node: a worker_threads Worker
  const thread = new EventEmitter()
  tesseract.raw = thread
  const inNode = await createOcrWorker(['eng'], { langPath: '/x' })
  thread.emit('exit', 1)
  expect((await inNode.died!).message).toContain('exited (1)')
  // a browser: a Web Worker
  const web = new EventTarget()
  tesseract.raw = web
  const inBrowser = await createOcrWorker(['eng'], { langPath: '/x' })
  web.dispatchEvent(Object.assign(new Event('error'), { message: 'out of memory' }))
  expect((await inBrowser.died!).message).toContain('out of memory')
})

it('a worker whose language data cannot load fails to start', async () => {
  const { createOcrWorker } = await import('../src/index')
  // tesseract.js swallows a failed start and never settles createWorker; it tells only the handler
  tesseract.start = (options) => {
    ;(options.errorHandler as (e: unknown) => void)('failed loading language data')
    return new Promise(() => {})
  }
  try {
    await expect(createOcrWorker(['eng'], { langPath: '/x' })).rejects.toThrow('language data')
  } finally {
    tesseract.start = null
  }
})

describe('outside Node, OCR loads its worker, core and language data only from the page origin', () => {
  const own = {
    workerPath: '/assets/worker.min.js',
    corePath: 'https://gladoffice.com/assets/tesseract-core-simd-lstm.wasm.js',
    langPath: 'pdf/tessdata/abc/',
  }
  const page = {
    href: 'https://gladoffice.com/editor.html',
    origin: 'https://gladoffice.com',
    protocol: 'https:',
  }
  beforeEach(() => {
    vi.stubGlobal('process', undefined)
    vi.stubGlobal('location', page)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('starts with relative and absolute paths on our own origin', async () => {
    const { createOcrWorker } = await import('../src/index')
    await createOcrWorker(['eng'], own)
    // tesseract.js gets the absolute URLs that were checked, its worker in a start of our own
    const options = tesseract.options.at(-1)!
    expect(options).toMatchObject({
      workerPath: expect.stringMatching(/^blob:/),
      workerBlobURL: false,
      corePath: 'https://gladoffice.com/assets/tesseract-core-simd-lstm.wasm.js',
      langPath: 'https://gladoffice.com/pdf/tessdata/abc/',
    })
  })

  it('the worker may load tesseract.js and its core, and no other script', async () => {
    const { createOcrWorker } = await import('../src/index')
    let code: Blob | undefined
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      code = blob as Blob
      return 'blob:https://gladoffice.com/1'
    })
    await createOcrWorker(['eng'], own)
    const loaded: string[] = []
    let rules: { createScriptURL(url: string): string | null } | undefined
    new Function('self', 'importScripts', await code!.text())(
      { trustedTypes: { createPolicy: (_: string, given: typeof rules) => (rules = given) } },
      (url: string) => loaded.push(url),
    )
    const worker = 'https://gladoffice.com/assets/worker.min.js'
    expect(loaded).toEqual([worker])
    for (const url of [worker, own.corePath]) expect(rules!.createScriptURL(url)).toBe(url)
    expect(rules!.createScriptURL('https://gladoffice.com/assets/other.js')).toBeNull()
  })

  const refused = [
    'https://evil.com/x.js',
    '//evil.com/x.js',
    'https:evil.com/x.js',
    'http://gladoffice.com/x.js',
    'data:text/javascript,1',
    'blob:https://gladoffice.com/0c1d',
    '\\\\evil.com\\x.js',
    '/\\evil.com/x.js',
    'https://gladoffice.com.evil.com/x.js',
  ]
  for (const field of ['workerPath', 'corePath', 'langPath'] as const) {
    it.each(refused)(`refuses ${field} %s`, async (path) => {
      const { createOcrWorker } = await import('../src/index')
      const before = tesseract.options.length
      await expect(createOcrWorker(['eng'], { ...own, [field]: path })).rejects.toThrow(
        'page origin',
      )
      expect(tesseract.options.length).toBe(before)
    })
    // a path left out is tesseract.js's jsdelivr default
    it(`refuses a missing ${field}`, async () => {
      const { createOcrWorker } = await import('../src/index')
      await expect(createOcrWorker(['eng'], { ...own, [field]: undefined })).rejects.toThrow()
    })
  }
})
