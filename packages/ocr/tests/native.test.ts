// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({
  caps: null as unknown,
  invokeNative: vi.fn(),
  events: new Map<string, (payload: unknown) => void>(),
}))
const tesseract = vi.hoisted(() => ({ createWorker: vi.fn() }))

vi.mock('@gladoffice/platform/native-compute', () => ({
  nativeCaps: async () => platform.caps,
  invokeNative: platform.invokeNative,
  onNativeEvent: async (event: string, listener: (payload: unknown) => void) => {
    platform.events.set(event, listener)
  },
  withNativeFallback: async <T>(native: () => Promise<T>, wasm: () => Promise<T>) => {
    try {
      return await native()
    } catch {
      return wasm()
    }
  },
}))
vi.mock('tesseract.js', () => ({ createWorker: tesseract.createWorker, OEM: { LSTM_ONLY: 1 } }))

const { createOcrWorker, recognizeImage, nativeWorkerMbFor } = await import('../src/index')

it('the pool plans with the native memory figure when the worker is native', async () => {
  platform.caps = caps(['eng'])
  const native = await nativeWorkerMbFor(['eng'])
  expect(native?.(8.7)).toBeCloseTo(46.1)
  expect(await nativeWorkerMbFor(['eng', 'jpn'])).toBeNull()
  platform.caps = null
  expect(await nativeWorkerMbFor(['eng'])).toBeNull()
})

const assets = { langPath: 'http://tauri.localhost/pdf/tessdata/abc123/' }
const blocks = {
  blocks: [
    {
      paragraphs: [
        {
          lines: [
            { words: [{ text: 'Hi', bbox: { x0: 1, y0: 2, x1: 3, y1: 4 }, confidence: 91 }] },
          ],
        },
      ],
    },
  ],
}
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const wasmWorker = () => ({
  recognize: vi.fn(async () => ({
    data: {
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                { words: [{ text: 'Wasm', bbox: { x0: 0, y0: 0, x1: 1, y1: 1 }, confidence: 50 }] },
              ],
            },
          ],
        },
      ],
    },
  })),
  terminate: vi.fn(async () => {}),
})
const caps = (langs: string[]) => ({
  version: 1,
  onnx: null,
  sheets: false,
  libreoffice: null,
  ocr: { version: '5.5.1', library: 'bundled', langs },
})

beforeEach(() => {
  platform.caps = null
  platform.invokeNative.mockReset()
  tesseract.createWorker.mockReset()
  tesseract.createWorker.mockImplementation(async () => wasmWorker())
})

it('uses native when caps list every language', async () => {
  platform.caps = caps(['deu', 'eng'])
  platform.invokeNative.mockResolvedValue(encode(blocks))
  const worker = await createOcrWorker(['eng', 'deu'], assets)
  const png = new Uint8Array([137, 80, 78, 71])
  const words = await recognizeImage(worker, png)
  expect(words).toEqual([
    { text: 'Hi', x0: 1, y0: 2, x1: 3, y1: 4, confidence: 91, block: 0, line: 0 },
  ])
  expect(tesseract.createWorker).not.toHaveBeenCalled()
  const [command, bytes, meta] = platform.invokeNative.mock.calls[0]!
  expect(command).toBe('native_ocr_recognize')
  expect(Array.from(bytes as Uint8Array)).toEqual([137, 80, 78, 71])
  expect(meta).toMatchObject({
    langs: ['eng', 'deu'],
    tessdata: 'pdf/tessdata/abc123',
    format: 'png',
  })
})

it('a native page reports its progress as tesseract.js does', async () => {
  platform.caps = caps(['eng'])
  const seen: unknown[] = []
  platform.invokeNative.mockImplementation(async (_command, _bytes, meta: { job: number }) => {
    const progress = platform.events.get('native-ocr-progress')!
    progress({ job: meta.job, progress: 40 })
    progress({ job: meta.job + 1000, progress: 90 }) // another page's
    progress({ job: meta.job, progress: 100 })
    return encode(blocks)
  })
  const worker = await createOcrWorker(['eng'], assets, (p) => seen.push(p))
  await recognizeImage(worker, new Uint8Array([1]))
  expect(seen).toEqual([
    { status: 'recognizing text', progress: 0.4 },
    { status: 'recognizing text', progress: 1 },
  ])
})

it('stays on tesseract.js when there are no caps or a language is missing', async () => {
  await createOcrWorker(['eng'], assets)
  platform.caps = caps(['eng'])
  await createOcrWorker(['eng', 'jpn'], assets)
  platform.caps = { ...caps([]), ocr: null }
  await createOcrWorker(['eng'], assets)
  expect(tesseract.createWorker).toHaveBeenCalledTimes(3)
  expect(platform.invokeNative).not.toHaveBeenCalled()
})

it('falls back to tesseract.js when a native page fails', async () => {
  platform.caps = caps(['eng'])
  platform.invokeNative
    .mockRejectedValueOnce(new Error('no library'))
    .mockResolvedValue(encode(blocks))
  const worker = await createOcrWorker(['eng'], assets)
  const png = new Uint8Array([1])
  expect((await recognizeImage(worker, png)).map((w) => w.text)).toEqual(['Wasm'])
  expect(tesseract.createWorker).toHaveBeenCalledTimes(1)
  // the next page tries native again; the tesseract.js worker stays for later failures
  expect((await recognizeImage(worker, png)).map((w) => w.text)).toEqual(['Hi'])
  expect(tesseract.createWorker).toHaveBeenCalledTimes(1)
})

it('terminate releases one native engine', async () => {
  platform.caps = caps(['eng'])
  platform.invokeNative
    .mockRejectedValueOnce(new Error('broken page'))
    .mockResolvedValue(new Uint8Array())
  const worker = await createOcrWorker(['eng'], assets)
  await recognizeImage(worker, new Uint8Array([1]))
  const wasm = (await tesseract.createWorker.mock.results[0]!.value) as ReturnType<
    typeof wasmWorker
  >
  await worker.terminate()
  const release = platform.invokeNative.mock.calls.at(-1)!
  expect(release[0]).toBe('native_ocr_release')
  expect(release[2]).toEqual({ langs: ['eng'], tessdata: 'pdf/tessdata/abc123' })
  expect(wasm.terminate).toHaveBeenCalled()
})
