// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Smart Upscale & Enhance's dialog (docs/spec/image-editor.md, Smart Upscale & Enhance), with the model mocked.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({
  upscale: vi.fn(),
  denoise: vi.fn(),
  firstUseMegabytes: vi.fn(async () => 0),
  upscaleSize: (width: number, height: number, scale: number) => ({
    width: width * scale,
    height: height * scale,
  }),
  fitsLimits: (width: number, height: number, scale: number, maxSide: number, maxArea = Infinity) =>
    width * scale <= maxSide && height * scale <= maxSide && width * height * scale ** 2 <= maxArea,
  // the input pixels of a job: the picture's own (tiles and margins are upscale-tiles' tests)
  workPixels: (width: number, height: number) => width * height,
  formatDuration: (ms: number) => `${Math.round(ms / 1000)} s`,
  isDownloadError: (error: unknown) => String(error).includes('Cannot load'),
}))
vi.mock('../src/upscale-client', () => client)
/** Colorize's model: warm everywhere (a* = b* = 30); the merge is the real one */
const colorizeAb = vi.hoisted(() => vi.fn())
vi.mock('../src/colorize-client', async () => ({
  colorizeAb,
  mergeChroma: (await import('../src/colorize')).mergeChroma,
}))

import UpscaleDialog from '../src/UpscaleDialog.svelte'
import { alphaAt } from '../src/upscale-tiles'

/** a model's answer: `p` enlarged `scale` times, grey, with `p`'s alpha; 1 ms a pixel */
const enlarged = (p: { width: number; height: number; data: Uint8ClampedArray }, scale: number) => {
  const width = p.width * scale
  const height = p.height * scale
  const data = new Uint8ClampedArray(width * height * 4).fill(128)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data[(y * width + x) * 4 + 3] =
        p.data[(Math.floor(y / scale) * p.width + Math.floor(x / scale)) * 4 + 3]!
  return { width, height, data, ms: p.width * p.height }
}

beforeEach(() => {
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  )
  client.upscale.mockImplementation(async (p: never, scale: number) => enlarged(p, scale))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  client.upscale.mockReset()
  client.denoise.mockReset()
  document.body.replaceChildren()
})

/** the dialog on a `width` × `height` picture; `drawn` collects what the preview draws */
function open(
  width: number,
  height: number,
  maxSide = 4096,
  alpha: number | ((x: number, y: number) => number) = 255,
  maxArea = Infinity,
) {
  const drawn: { data: Uint8ClampedArray; width: number }[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData(image: { data: Uint8ClampedArray; width: number }) {
      drawn.push(image)
    },
  } as never)
  const onDone = vi.fn()
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let i = 3; i < data.length; i += 4)
    data[i] =
      typeof alpha === 'number'
        ? alpha
        : alpha(((i - 3) / 4) % width, Math.floor((i - 3) / 4 / width))
  const pixels = { width, height, data }
  const view = render(UpscaleDialog, { pixels, lang: () => 'en', maxSide, maxArea, onDone })
  flushSync()
  return { onDone, view, drawn, $: (s: string) => document.body.querySelector<HTMLElement>(s) }
}
const settle = async () => {
  for (let i = 0; i < 4; i++) await tick()
}

it('a choice above the largest side is disabled with the reason', async () => {
  // 1500 px: 2× is 3000 (fits), 4× is 6000 (too large)
  const { $ } = open(1500, 1000)
  await settle()
  expect($('[data-upscale-scale="2"]')!.getAttribute('aria-checked')).toBe('true')
  expect(($('[data-upscale-scale="4"]') as HTMLButtonElement).disabled).toBe(true)
  expect(($('[data-upscale-scale="1"]') as HTMLButtonElement).disabled).toBe(false)
  expect($('[data-upscale-too-large]')!.textContent).toContain('Too large: at most 4,096 px a side')
  expect($('[data-upscale-sizes]')!.textContent).toContain('1,500 × 1,000 px → 3,000 × 2,000 px')
  // the preview is the model's 4× of a 96 px crop at the centre, with 34 px of context round it
  expect(client.upscale).toHaveBeenCalledTimes(1)
  const [crop, scale] = client.upscale.mock.calls[0]!
  expect([crop.width, crop.height, scale]).toEqual([164, 164, 4])
  // above 2048 px a side even 2× does not fit: Keep size is the default
  document.body.replaceChildren()
  const big = open(3000, 1000)
  await settle()
  expect(big.$('[data-upscale-scale="1"]')!.getAttribute('aria-checked')).toBe('true')
  expect((big.$('[data-upscale-scale="2"]') as HTMLButtonElement).disabled).toBe(true)
})

it("a choice above the editor's largest area is disabled, though each side fits", async () => {
  // Chromium's 8192 px a side and 50 MP: 2048² at 4× is 8192², 67 MP; at 2× it is 17 MP
  const { $ } = open(2048, 2048, 8192, 255, 50_000_000)
  await settle()
  expect(($('[data-upscale-scale="4"]') as HTMLButtonElement).disabled).toBe(true)
  expect(($('[data-upscale-scale="2"]') as HTMLButtonElement).disabled).toBe(false)
  expect($('[data-upscale-too-large]')!.textContent).toContain(
    'Too large: at most 8,192 px a side and 50 megapixels',
  )
})

it('Cancel and Escape close it and change nothing', async () => {
  const first = open(64, 48)
  await settle()
  await fireEvent.click(first.$('[data-upscale-cancel]')!)
  expect(first.onDone).toHaveBeenCalledWith(null)
  document.body.replaceChildren()
  const second = open(64, 48)
  await settle()
  await fireEvent.keyDown(window, { key: 'Escape' })
  expect(second.onDone).toHaveBeenCalledWith(null)
})

it('Apply closes it with the scale chosen and the estimate', async () => {
  const { onDone, $ } = open(64, 48)
  await settle()
  // the preview ran 64 × 48 pixels (the whole small picture with its context) in 3,072 ms:
  // 1 ms a pixel, so the job of 3,072 pixels takes about 3 s
  expect($('[data-upscale-estimate]')!.textContent).toContain('About 3 s on this device')
  await fireEvent.click($('[data-upscale-scale="4"]')!)
  await fireEvent.click($('[data-upscale-apply]')!)
  expect(onDone).toHaveBeenCalledWith({ scale: 4, estimateMs: 3072 })
})

it('the preview shows the alpha the job keeps', async () => {
  const { drawn } = open(16, 16, 4096, 0)
  await settle()
  // the "after" half is as transparent as the picture, not a solid background
  const last = drawn.at(-1)!
  const right = (last.width - 1) * 4
  expect(last.data[right + 3]).toBe(0)
})

it('the Keep size preview shows the alpha the job keeps, not the 4x one averaged', async () => {
  // the worker's answer: its alpha is the picture's, bilinear at the size asked (writeTile)
  client.upscale.mockImplementation(async (p: never, scale: 1 | 2 | 4) => {
    const result = enlarged(p, scale)
    for (let y = 0; y < result.height; y++)
      for (let x = 0; x < result.width; x++)
        result.data[(y * result.width + x) * 4 + 3] = alphaAt(p, scale, x, y)
    return result
  })
  // a 1 px opaque column (x = 6) in a transparent picture: Keep size keeps it opaque
  const { drawn, $ } = open(9, 9, 4096, (x) => (x === 6 ? 255 : 0))
  await settle()
  await fireEvent.click($('[data-upscale-scale="1"]')!)
  await settle()
  const last = drawn.at(-1)!
  expect(last.width).toBe(9)
  // the "after" half: the column as opaque as the job leaves it, its neighbour as transparent
  expect(last.data[(4 * 9 + 6) * 4 + 3]).toBe(255)
  expect(last.data[(4 * 9 + 7) * 4 + 3]).toBe(0)
})

it('Tab stays in the dialog: past the last control it wraps to the first', async () => {
  const { $ } = open(64, 48)
  await settle()
  const panel = $('[data-upscale]')!
  const items = [...panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(
    (b) => b.tabIndex >= 0,
  )
  items.at(-1)!.focus()
  await fireEvent.keyDown(items.at(-1)!, { key: 'Tab' })
  expect(document.activeElement).toBe(items[0])
  await fireEvent.keyDown(items[0]!, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(items.at(-1))
})

it('a failed download offers a retry', async () => {
  client.upscale.mockImplementationOnce(async () => {
    throw new Error('Cannot load https://example.invalid/cutout/x/model.onnx')
  })
  const { $ } = open(64, 48)
  await settle()
  expect($('[data-upscale-status]')!.textContent).toContain('could not be downloaded')
  expect(($('[data-upscale-apply]') as HTMLButtonElement).disabled).toBe(true)
  await fireEvent.click($('[data-upscale-retry]')!)
  await settle()
  expect(client.upscale).toHaveBeenCalledTimes(2)
  expect(($('[data-upscale-apply]') as HTMLButtonElement).disabled).toBe(false)
})

it('the first-use note keeps its size while the download runs, whatever the worker counts', async () => {
  // WebGPU with its runtime stored: only the model travels; the worker counts the runtime it reads
  client.firstUseMegabytes.mockImplementationOnce(async () => 2.4)
  client.upscale.mockImplementationOnce(
    (_: never, __: number, o: { onDownload(loaded: number, total: number): void }) => {
      o.onDownload(1_000_000, 30_000_000)
      return new Promise(() => {})
    },
  )
  const { $ } = open(64, 48)
  await settle()
  expect($('[data-upscale-first-use]')!.textContent).toContain('2.4 MB')
})

it('stays usable over a busy editor: the panel is marked data-busy-exempt', () => {
  const { $ } = open(8, 6)
  expect($('[data-upscale]')!.hasAttribute('data-busy-exempt')).toBe(true)
})

it("Smart Denoise's dialog previews, mixes Keep grain and applies with its value", async () => {
  // the model's answer: every colour 0, the picture's alpha; 1 ms a pixel
  client.denoise.mockImplementation(
    async (p: { width: number; height: number; data: Uint8ClampedArray }) => {
      const data = new Uint8ClampedArray(p.data)
      for (let i = 0; i < data.length; i += 4) data.fill(0, i, i + 3)
      return { width: p.width, height: p.height, data, ms: p.width * p.height }
    },
  )
  const drawn: { data: Uint8ClampedArray; width: number }[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData(image: { data: Uint8ClampedArray; width: number }) {
      drawn.push(image)
    },
  } as never)
  const onDone = vi.fn()
  const pixels = { width: 300, height: 200, data: new Uint8ClampedArray(300 * 200 * 4).fill(200) }
  render(UpscaleDialog, { pixels, lang: () => 'en', kind: 'denoise', onDone })
  flushSync()
  await settle()
  const $ = (s: string) => document.body.querySelector<HTMLElement>(s)
  expect($('h2')!.textContent).toBe('Smart Denoise')
  expect($('[data-upscale-scale="2"]')).toBeNull()
  // a 192 px crop at the centre with the denoiser's 32 px margin round it, at its own size
  expect(client.upscale).not.toHaveBeenCalled()
  const [crop] = client.denoise.mock.calls[0]!
  expect([crop.width, crop.height]).toEqual([256, 200])
  // the preview at 1:1: the before half the picture's 200, the after half the model's 0
  let last = drawn.at(-1)!
  expect(last.width).toBe(192)
  expect(last.data[0]).toBe(200)
  expect(last.data[191 * 4]).toBe(0)
  // Keep grain 50 % mixes half of the picture back, without running the model again
  const field = $('[data-denoise-grain]') as HTMLInputElement
  await fireEvent.input(field, { target: { value: '50' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  flushSync()
  last = drawn.at(-1)!
  expect(last.data[191 * 4]).toBe(100)
  expect(client.denoise).toHaveBeenCalledTimes(1)
  await fireEvent.click($('[data-upscale-apply]')!)
  expect(onDone).toHaveBeenCalledWith({ keepGrain: 50, estimateMs: 300 * 200 })
})

it("Colorize's dialog runs the model once on the whole layer and mixes the strength", async () => {
  const ab = new Float32Array(2 * 512 * 512).fill(30)
  colorizeAb.mockResolvedValue({ ab, ms: 5 })
  const drawn: { data: Uint8ClampedArray; width: number }[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData(image: { data: Uint8ClampedArray; width: number }) {
      drawn.push(image)
    },
  } as never)
  const onDone = vi.fn()
  const pixels = { width: 800, height: 400, data: new Uint8ClampedArray(800 * 400 * 4).fill(128) }
  render(UpscaleDialog, { pixels, lang: () => 'en', kind: 'colorize', onDone })
  flushSync()
  await settle()
  const $ = (s: string) => document.body.querySelector<HTMLElement>(s)
  expect($('h2')!.textContent).toBe('Colorize')
  // the whole layer goes to the model; the preview is the layer at 384 px on its long side
  expect(colorizeAb.mock.calls[0]![0]).toBe(pixels)
  let last = drawn.at(-1)!
  expect(last.width).toBe(384)
  const chroma = (i: number) =>
    Math.max(last.data[i]!, last.data[i + 1]!, last.data[i + 2]!) -
    Math.min(last.data[i]!, last.data[i + 1]!, last.data[i + 2]!)
  // before half grey, after half coloured
  expect(chroma(0)).toBe(0)
  expect(chroma(383 * 4)).toBeGreaterThan(20)
  expect($('[data-upscale-estimate]')).toBeNull()
  // strength 0 gives grey again, without running the model again
  const field = $('[data-colorize-strength]') as HTMLInputElement
  await fireEvent.input(field, { target: { value: '0' } })
  await fireEvent.keyDown(field, { key: 'Enter' })
  flushSync()
  last = drawn.at(-1)!
  expect(chroma(383 * 4)).toBeLessThanOrEqual(1)
  expect(colorizeAb).toHaveBeenCalledTimes(1)
  await fireEvent.click($('[data-upscale-apply]')!)
  expect(onDone).toHaveBeenCalledWith({ strength: 0, ab })
})
