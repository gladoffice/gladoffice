// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, Multi-core OCR: a failing page, a worker that dies
import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'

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
