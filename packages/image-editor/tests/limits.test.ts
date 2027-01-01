// SPDX-License-Identifier: Apache-2.0
// The editor's largest picture by engine (docs/spec/image-editor.md, Document).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editorLimits, fitScale } from '../src/doc'
import { layersScale } from '../src/size/fit-editor'

describe('editor limits', () => {
  it('a Chromium engine edits 8192 px a side and 50 MP; phones, WebKit, Firefox and the command line 4096 px', () => {
    const chromium = editorLimits({
      userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Microsoft Edge WebView2' }] },
    })
    expect(chromium).toEqual({ side: 8192, area: 50_000_000 })
    // Android Chrome and WebView: a phone's memory, as on iOS
    const phone = { brands: [{ brand: 'Chromium' }], mobile: true }
    expect(editorLimits({ userAgentData: phone })).toEqual({ side: 4096, area: 4096 * 4096 })
    expect(editorLimits({})).toEqual({ side: 4096, area: 4096 * 4096 })
    expect(editorLimits(undefined)).toEqual({ side: 4096, area: 4096 * 4096 })
    // a 48 MP photo opens whole; a 8192 px square is held to 50 MP; 4096 px elsewhere
    expect(fitScale(8000, 6000, chromium)).toBe(1)
    expect(8192 * 8192 * fitScale(8192, 8192, chromium) ** 2).toBeCloseTo(50_000_000, -3)
    expect(fitScale(9000, 7000, editorLimits({}))).toBeCloseTo(4096 / 9000, 6)
  })
})

describe('a layered file', () => {
  const chromium = { side: 8192, area: 50_000_000 }
  const layer = { pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } }
  const layers = (n: number) => Array.from({ length: n }, () => layer)

  it('opens whole while its layers hold at most 500 MP together, and scaled down past that', () => {
    expect(layersScale(8000, 6000, layers(10), chromium)).toBe(1)
    const k = layersScale(8000, 6000, layers(20), chromium)
    expect(20 * 48_000_000 * k ** 2).toBeCloseTo(500_000_000, -3)
    // a mask counts as a layer, a group or an adjustment does not
    const masked = layers(10).map((l) => ({ ...l, mask: {} }))
    expect(layersScale(8000, 6000, masked, chromium)).toBe(k)
    const group = { pixels: { width: 0, height: 0, data: new Uint8ClampedArray() } }
    expect(layersScale(8000, 6000, [...layers(10), group], chromium)).toBe(1)
  })

  it('a picture written at the size it was scaled to opens whole', () => {
    for (const [w, h] of [
      [8000, 6000],
      [8192, 4096],
      [8192, 5000],
      [8192, 2100],
    ] as const) {
      const k = layersScale(w, h, layers(40), chromium)
      const side = (n: number) => Math.floor(n * k + 1e-6)
      expect(layersScale(side(w), side(h), layers(40), chromium), `${w} × ${h}`).toBe(1)
    }
  })

  it('never opens smaller than in the other engines', () => {
    expect(layersScale(4096, 4096, layers(100), chromium)).toBe(1)
    expect(layersScale(4096, 4096, layers(100), editorLimits({}))).toBe(1)
  })
})

describe('in a Chromium engine', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it("the agent's size ops take the editor's largest side", async () => {
    vi.stubGlobal('navigator', { userAgentData: { brands: [{ brand: 'Chromium' }] } })
    vi.resetModules()
    const { imageOps } = await import('../src/agent/catalog')
    const ops = new Map(imageOps().map((d) => [d.op, d.fields]))
    for (const [op, fields] of [
      ['imageSize', ['width', 'height']],
      ['canvasSize', ['width', 'height']],
      ['move', ['dx', 'dy']],
      ['newImage', ['width', 'height']],
    ] as const)
      for (const name of fields)
        expect(ops.get(op)?.[name], `${op}.${name}`).toMatchObject({ max: 8192 })
  })

  it('the agent refuses an upscale above the largest area, though each side fits, and its guide names both limits', async () => {
    vi.stubGlobal('navigator', { userAgentData: { brands: [{ brand: 'Chromium' }] } })
    vi.resetModules()
    const [{ imageOps }, { applyImageOps }, { PictureDoc }, { blank }] = await Promise.all([
      import('../src/agent/catalog'),
      import('../src/agent/apply'),
      import('../src/doc'),
      import('../src/pixels'),
    ])
    const upscale = vi.fn()
    const result = await applyImageOps(
      new PictureDoc(4000, 4000, blank(4000, 4000)),
      [{ op: 'upscale', scale: 2 }],
      { upscale },
    )
    const limits = 'at most 8192 px a side and 50 megapixels'
    expect(result).toMatchObject({
      failure: { reason: 'out_of_range', error: expect.stringContaining(limits) },
    })
    expect(upscale).not.toHaveBeenCalled()
    for (const op of ['upscale', 'revealAll'])
      expect(imageOps().find((d) => d.op === op)!.note, op).toContain(
        '8192 px a side and 50 megapixels',
      )
  })
})
