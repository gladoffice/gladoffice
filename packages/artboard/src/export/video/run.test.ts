// SPDX-License-Identifier: Apache-2.0
// The video export's clip reader (run.ts): a clip it cannot decode lets its input go.
import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ disposed: 0, track: null as unknown }))

vi.mock('./media', () => {
  class Input {
    async getPrimaryVideoTrack() {
      return state.track
    }
    dispose() {
      state.disposed++
    }
  }
  class BlobSource {}
  return { Input, BlobSource, CanvasSink: class {}, MP4: {}, QTFF: {}, WEBM: {}, MATROSKA: {} }
})

import { filterSteps, type FilterPass } from './canvas-filters'
import { clipReader, contextOf, filtersHere } from './run'

describe('a browser without canvas filters', () => {
  const on = (ctx: object, missed: () => void, pass?: FilterPass) =>
    contextOf({ getContext: () => ctx } as never, missed, pass)
  const bare = () => ({ save: vi.fn(), restore: vi.fn(), drawImage: vi.fn() })
  const picture = {} as CanvasImageSource

  it('says so once a picture needs one, and draws it without', () => {
    const missed = vi.fn()
    const own = bare()
    const { drawImage } = own
    const ctx = on(own, missed)
    ctx.filter = 'none'
    ctx.drawImage(picture, 1, 2)
    expect(missed).not.toHaveBeenCalled()
    ctx.filter = 'blur(4px)'
    ctx.drawImage(picture, 3, 4)
    expect(missed).toHaveBeenCalledOnce()
    expect(drawImage.mock.calls).toEqual([
      [picture, 1, 2],
      [picture, 3, 4],
    ])
  })

  it('hands a picture with a filter to the pass, until restore takes the filter back', () => {
    const missed = vi.fn()
    const pass = vi.fn(() => true)
    const own = bare()
    const { drawImage } = own
    const ctx = on(own, missed, pass)
    ctx.save()
    ctx.filter = 'blur(4px)'
    ctx.drawImage(picture, 1, 2)
    ctx.restore()
    expect(pass.mock.calls).toEqual([[ctx, 'blur(4px)', [picture, 1, 2]]])
    expect(drawImage).not.toHaveBeenCalled()
    ctx.drawImage(picture, 3, 4)
    expect(pass).toHaveBeenCalledOnce()
    expect(drawImage).toHaveBeenCalledOnce()
    expect(missed).not.toHaveBeenCalled()
  })

  it('a picture the pass cannot draw is drawn without its filter, and said', () => {
    const missed = vi.fn()
    const own = bare()
    const { drawImage } = own
    const ctx = on(own, missed, () => false)
    ctx.filter = 'blur(4px)'
    ctx.drawImage(picture, 1, 2)
    expect(missed).toHaveBeenCalledOnce()
    expect(drawImage).toHaveBeenCalledOnce()
  })

  it('knows whether filters can be drawn here: by the browser, or through WebGL2', () => {
    const here = (contexts: Record<string, object | null>) => {
      class Fake {
        getContext = (kind: string) => contexts[kind] ?? null
      }
      vi.stubGlobal('OffscreenCanvas', Fake)
      const out = filtersHere()
      vi.unstubAllGlobals()
      return out
    }
    expect(here({ '2d': { filter: 'none' } })).toBe(true)
    expect(here({ '2d': {}, webgl2: {} })).toBe(true)
    // WebKit's workers on Linux
    expect(here({ '2d': {} })).toBe(false)
  })

  it('reads every filter the export writes', () => {
    const kinds = (filter: string) => filterSteps(filter).map((s) => s.kind)
    expect(kinds('brightness(1.2) contrast(90%) saturate(0) grayscale(1) sepia(20%)')).toEqual(
      Array(5).fill('colour'),
    )
    expect(kinds('hue-rotate(40deg) blur(3px) blur(0px)')).toEqual(['colour', 'blur'])
    expect(filterSteps('drop-shadow(1px -2.5px 3px rgba(0, 0, 0, 0.2)) blur(4px)')).toEqual([
      { kind: 'shadow', x: 1, y: -2.5, sigma: 3, colour: 'rgba(0, 0, 0, 0.2)' },
      { kind: 'blur', sigma: 4 },
    ])
    // a colour step leaves white white, whatever its amount, except by its own factor
    for (const f of ['saturate(3)', 'grayscale(40%)', 'hue-rotate(77deg)']) {
      const [s] = filterSteps(f)
      const m = s?.kind === 'colour' ? s.matrix : []
      for (const i of [0, 3, 6]) expect(m[i]! + m[i + 1]! + m[i + 2]!).toBeCloseTo(1, 6)
    }
  })

  it('a browser with them keeps its own', () => {
    const missed = vi.fn()
    const ctx = on({ filter: 'none' }, missed)
    ctx.filter = 'blur(4px)'
    expect(ctx.filter).toBe('blur(4px)')
    expect(missed).not.toHaveBeenCalled()
  })
})

describe('the clip reader', () => {
  it('a clip without a video track is let go', async () => {
    state.disposed = 0
    state.track = null
    expect(await clipReader(new Blob(['x']), false)).toBeNull()
    expect(state.disposed).toBe(1)
  })

  it('a clip the browser cannot decode is let go', async () => {
    state.disposed = 0
    state.track = { canDecode: async () => false }
    expect(await clipReader(new Blob(['x']), false)).toBeNull()
    expect(state.disposed).toBe(1)
  })
})
