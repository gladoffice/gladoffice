// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// AI Upscale & Enhance's dialog (docs/spec/image-editor.md, AI Upscale & Enhance), with the model mocked.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({
  upscale: vi.fn(),
  isUpscaleStored: vi.fn(async () => true),
  upscaleSize: (width: number, height: number, scale: number) => ({
    width: width * scale,
    height: height * scale,
  }),
  fitsMaxSide: (width: number, height: number, scale: number, maxSide: number) =>
    width * scale <= maxSide && height * scale <= maxSide,
}))
vi.mock('../src/upscale-client', () => client)

import UpscaleDialog from '../src/UpscaleDialog.svelte'

/** a model's answer: `p` enlarged `scale` times, all grey */
const enlarged = (p: { width: number; height: number }, scale: number) => ({
  width: p.width * scale,
  height: p.height * scale,
  data: new Uint8ClampedArray(p.width * scale * p.height * scale * 4).fill(128),
})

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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData() {},
  } as never)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  client.upscale.mockReset()
  document.body.replaceChildren()
})

function open(width: number, height: number, maxSide = 4096) {
  const onDone = vi.fn()
  const pixels = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }
  const view = render(UpscaleDialog, { pixels, lang: () => 'en', maxSide, onDone })
  flushSync()
  return { onDone, view, $: (s: string) => document.body.querySelector<HTMLElement>(s) }
}
const settle = async () => {
  for (let i = 0; i < 4; i++) await tick()
}

it('a choice above the largest side is disabled with the reason', async () => {
  client.upscale.mockImplementation(async (p: { width: number; height: number }, scale: number) =>
    enlarged(p, scale),
  )
  // 1500 px: 2× is 3000 (fits), 4× is 6000 (too large)
  const { $ } = open(1500, 1000)
  await settle()
  expect($('[data-upscale-scale="2"]')!.getAttribute('aria-checked')).toBe('true')
  expect(($('[data-upscale-scale="4"]') as HTMLButtonElement).disabled).toBe(true)
  expect(($('[data-upscale-scale="1"]') as HTMLButtonElement).disabled).toBe(false)
  expect($('[data-upscale-too-large]')!.textContent).toContain('Too large: at most 4,096 px a side')
  expect($('[data-upscale-sizes]')!.textContent).toContain('1,500 × 1,000 px → 3,000 × 2,000 px')
  // the preview is the model's 4× of a 96 px crop at the centre
  expect(client.upscale).toHaveBeenCalledTimes(1)
  const [crop, scale] = client.upscale.mock.calls[0]!
  expect([crop.width, crop.height, scale]).toEqual([96, 96, 4])
  // above 2048 px a side even 2× does not fit: Keep size is the default
  document.body.replaceChildren()
  const big = open(3000, 1000)
  await settle()
  expect(big.$('[data-upscale-scale="1"]')!.getAttribute('aria-checked')).toBe('true')
  expect((big.$('[data-upscale-scale="2"]') as HTMLButtonElement).disabled).toBe(true)
})

it('Cancel before or during Apply returns null and stops the model', async () => {
  client.upscale.mockImplementation(async (p: { width: number; height: number }, scale: number) =>
    enlarged(p, scale),
  )
  const { onDone, $ } = open(64, 48)
  await settle()
  await fireEvent.click($('[data-upscale-cancel]')!)
  expect(onDone).toHaveBeenCalledWith(null)
  document.body.replaceChildren()

  // Apply runs the whole layer; Cancel (Escape) while it runs aborts it and hands back nothing
  const second = open(64, 48)
  await settle()
  let signal: AbortSignal | undefined
  client.upscale.mockImplementation(
    (
      _p: unknown,
      _scale: number,
      opts: { signal: AbortSignal; onTiles(done: number, total: number): void },
    ) => {
      signal = opts.signal
      opts.onTiles(1, 4)
      return new Promise((_, reject) =>
        opts.signal.addEventListener('abort', () => reject(opts.signal.reason)),
      )
    },
  )
  await fireEvent.click(second.$('[data-upscale-apply]')!)
  await settle()
  expect(second.$('[data-upscale-status="working"]')!.textContent).toContain('Upscaling… 1 of 4')
  await fireEvent.keyDown(window, { key: 'Escape' })
  expect(signal!.aborted).toBe(true)
  expect(second.onDone).toHaveBeenCalledWith(null)
})

it('Apply hands back the scale chosen and the whole layer upscaled', async () => {
  client.upscale.mockImplementation(async (p: { width: number; height: number }, scale: number) =>
    enlarged(p, scale),
  )
  const { onDone, $ } = open(64, 48)
  await settle()
  await fireEvent.click($('[data-upscale-scale="4"]')!)
  await fireEvent.click($('[data-upscale-apply]')!)
  await settle()
  expect(onDone).toHaveBeenCalledTimes(1)
  const result = onDone.mock.calls[0]![0]
  expect(result.scale).toBe(4)
  expect([result.pixels.width, result.pixels.height]).toEqual([256, 192])
})
