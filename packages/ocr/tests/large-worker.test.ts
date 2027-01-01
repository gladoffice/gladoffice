// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OcrBlocks } from '../src/index'
import type { LargeOcrWorker } from '../src/large/adapter'

const tesseract = vi.hoisted(() => ({ createWorker: vi.fn() }))
const larger = vi.hoisted(() => ({ ready: true, failed: 0 }))
vi.mock('tesseract.js', () => ({ createWorker: tesseract.createWorker, OEM: { LSTM_ONLY: 1 } }))
vi.mock('@gladoffice/platform/native-compute', () => ({ nativeCaps: async () => null }))
vi.mock('@gladoffice/cutout/folder', () => ({
  modelFolder: () => 'folder/',
  modelsSite: () => 'site/',
}))
vi.mock('@gladoffice/heavy-files/native-page', () => ({ serveNativeOnnx: vi.fn() }))
vi.mock('@gladoffice/cutout/larger', () => ({
  async withLarger(_id: string, large: () => Promise<unknown>, standard: () => Promise<unknown>) {
    if (!larger.ready) return standard()
    try {
      return await large()
    } catch {
      larger.failed++
      return standard()
    }
  },
}))

const { createOcrWorker, recognizeImage } = await import('../src/index')
const { largeThrough, serveLarge } = await import('../src/large/adapter')
/** a visit of its own: a failure is remembered for the visit */
const visit = async () => {
  vi.resetModules()
  return (await import('../src/large/client')).openLarge
}

const blocksOf = (text: string): OcrBlocks => ({
  blocks: [
    {
      paragraphs: [
        { lines: [{ words: [{ text, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 }, confidence: 90 }] }] },
      ],
    },
  ],
})
const png = Uint8Array.of(1, 2, 3)
const texts = async (worker: Awaited<ReturnType<typeof createOcrWorker>>) =>
  (await recognizeImage(worker, png)).map((w) => w.text)
const largeWorker = (): LargeOcrWorker => ({
  turn: vi.fn(async () => 1 as const),
  recognize: vi.fn(async () => blocksOf('large')),
  terminate: vi.fn(),
})

class FakeWorker {
  static made: FakeWorker[] = []
  static fails = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  terminate = vi.fn()
  constructor() {
    FakeWorker.made.push(this)
  }
  postMessage({ id, type }: { id: number; type: string }) {
    const value = type === 'read' ? blocksOf('large') : type === 'turn' ? 2 : undefined
    const data = FakeWorker.fails
      ? { id, type: 'error', message: 'broken' }
      : { id, type: 'done', value }
    queueMicrotask(() => this.onmessage?.({ data }))
  }
}

beforeEach(() => {
  Object.assign(larger, { ready: true, failed: 0 })
  FakeWorker.made = []
  FakeWorker.fails = false
  vi.stubGlobal('Worker', FakeWorker)
  tesseract.createWorker.mockReset()
  tesseract.createWorker.mockImplementation(async () => ({
    recognize: vi.fn(async () => ({ data: blocksOf('standard') })),
    terminate: vi.fn(async () => {}),
  }))
})
afterEach(() => vi.unstubAllGlobals())

it('the large model reads when it is here, else the worker of today', async () => {
  const large = largeWorker()
  const worker = await createOcrWorker(['eng'], { langPath: '/x', large: async () => large })
  expect(await texts(worker)).toEqual(['large'])
  expect(await worker.turn!(png)).toBe(1)
  await worker.terminate()
  expect(large.terminate).toHaveBeenCalledOnce()
  expect(tesseract.createWorker).not.toHaveBeenCalled()

  const today = await createOcrWorker(['eng'], { langPath: '/x', large: async () => null })
  expect(await texts(today)).toEqual(['standard'])
})

it('a page the large model cannot read is read by the worker of today', async () => {
  const large = largeWorker()
  vi.mocked(large.recognize).mockRejectedValueOnce(new Error('broken'))
  const worker = await createOcrWorker(['eng'], { langPath: '/x', large: async () => large })
  expect(worker.large).toBe(true)
  expect(await texts(worker)).toEqual(['standard'])
  // the model is let go at once, and only once
  expect(large.terminate).toHaveBeenCalledOnce()
  expect(worker.large).toBe(false)
  // and those after it, by the same one
  expect(await texts(worker)).toEqual(['standard'])
  expect(tesseract.createWorker).toHaveBeenCalledOnce()
  expect(await worker.turn!(png)).toBe(0)
  await worker.terminate()
  expect(large.terminate).toHaveBeenCalledOnce()
})

it('workers share one large model and the last to end closes it', async () => {
  const openLarge = await visit()
  const first = await openLarge(['eng'])
  const second = await openLarge(['fra', 'eng'])
  expect(FakeWorker.made).toHaveLength(1)
  expect(await second!.recognize(png)).toEqual(blocksOf('large'))
  first!.terminate()
  expect(FakeWorker.made[0]!.terminate).not.toHaveBeenCalled()
  second!.terminate()
  expect(FakeWorker.made[0]!.terminate).toHaveBeenCalledOnce()
  // the next use starts afresh
  const next = await openLarge(['eng'])
  expect(FakeWorker.made).toHaveLength(2)
  next!.terminate()
})

it('a model that does not open leaves the worker of today', async () => {
  const openLarge = await visit()
  FakeWorker.fails = true
  expect(await openLarge(['eng'])).toBeNull()
  expect(larger.failed).toBe(1)
  expect(FakeWorker.made[0]!.terminate).toHaveBeenCalled()
  expect(await openLarge(['vie', 'eng'])).toBeNull()
  expect(FakeWorker.made).toHaveLength(1)
})

it('a model that failed on a page is not opened again in the visit', async () => {
  const openLarge = await visit()
  const reader = await openLarge(['eng'])
  FakeWorker.fails = true
  await expect(reader!.recognize(png)).rejects.toThrow('broken')
  reader!.terminate()
  FakeWorker.fails = false
  expect(await openLarge(['eng'])).toBeNull()
  expect(FakeWorker.made).toHaveLength(1)
  expect(FakeWorker.made[0]!.terminate).toHaveBeenCalledOnce()
})

it('a worker of its own reads through a port until the page ends it', async () => {
  const { port1, port2 } = new MessageChannel()
  const large = largeWorker()
  const end = serveLarge(port1, async (langs) => (langs[0] === 'eng' ? large : null))
  const open = largeThrough(port2)
  expect(await open(['vie'])).toBeNull()
  const reader = await open(['eng'])
  expect(await reader!.recognize(png)).toEqual(blocksOf('large'))
  expect(await reader!.turn(png)).toBe(1)
  vi.mocked(large.recognize).mockRejectedValueOnce(new Error('broken'))
  await expect(reader!.recognize(png)).rejects.toThrow('broken')
  end()
  expect(large.terminate).toHaveBeenCalledOnce()
  port2.close()
})
