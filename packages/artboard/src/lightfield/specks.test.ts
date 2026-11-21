// SPDX-License-Identifier: Apache-2.0
// Dust drawn into a float buffer (docs/spec/video.md, 14, Dust and Cost).
import { describe, expect, it } from 'vitest'
import { fnv1a } from '../animation/random'
import type { LightField } from '../types-lightfield'
import type { AnyCanvas, Ctx2D } from './draw'
import { drawField } from './draw'

/** a canvas whose context keeps what is written with putImageData and every drawImage */
function canvases() {
  const puts: {
    x: number
    y: number
    data: { width: number; height: number; data: Uint8ClampedArray }
  }[] = []
  const draws: number[][] = []
  const ctx = new Proxy(
    {},
    {
      get(_t, key: string) {
        if (key === 'createImageData')
          return (width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          })
        if (key === 'putImageData')
          return (data: (typeof puts)[0]['data'], x: number, y: number) => puts.push({ x, y, data })
        if (key === 'drawImage') return (...a: unknown[]) => draws.push(a.slice(1).map(Number))
        if (key === 'createLinearGradient' || key === 'createRadialGradient')
          return () => ({ addColorStop() {} })
        return () => undefined
      },
      set: () => true,
    },
  ) as unknown as Ctx2D
  const make = (width: number, height: number) =>
    ({ width, height, getContext: () => ctx }) as unknown as AnyCanvas
  return { ctx, make, puts, draws }
}

/** the light written: the sum of the alpha of every pixel */
const light = (d: Uint8ClampedArray) => {
  let s = 0
  for (let i = 3; i < d.length; i += 4) s += d[i]!
  return s
}

describe('dust', () => {
  it('specks and their trails are added into one buffer over the box they light, written once', () => {
    const field = (trail: number, count = 5000): LightField => ({
      seed: 2,
      bloom: 0,
      layers: [{ kind: 'dust', count, radius: 200, curl: 600, alpha: 0.3, trail, twinkle: 0 }],
    })
    // each draw a size of its own: the drawing keeps its scratch canvases by size
    let width = 640
    const draw = (trail: number, count?: number) => {
      const c = canvases()
      drawField(c.ctx, field(trail, count), 1500, ++width, 360, c.make)
      return c
    }
    // a few specks without trails: a fillRect each, nothing written
    expect(draw(0, 400).puts).toHaveLength(0)
    const still = draw(0)
    expect(still.puts).toHaveLength(1)
    const box = still.puts[0]!
    // the box lit, not the frame
    expect(box.data.width).toBeLessThan(600)
    expect(box.data.width).toBeGreaterThan(50)
    expect(light(box.data.data)).toBeGreaterThan(0)
    const trailed = draw(0.12)
    expect(trailed.puts).toHaveLength(1)
    // a trail adds light behind each speck
    expect(light(trailed.puts[0]!.data.data)).toBeGreaterThan(light(box.data.data) * 1.3)
    // the same moment, the same pixels
    const again = canvases()
    drawField(again.ctx, field(0.12), 1500, 700, 360, again.make)
    drawField(again.ctx, field(0.12), 1500, 700, 360, again.make)
    expect(again.puts).toHaveLength(2)
    const hash = (d: Uint8ClampedArray) => fnv1a(String(d))
    expect(hash(again.puts[1]!.data.data)).toBe(hash(again.puts[0]!.data.data))
  })
})
