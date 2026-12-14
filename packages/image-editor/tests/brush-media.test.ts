// SPDX-License-Identifier: Apache-2.0
// docs/spec/image-editor.md, Brush engine: tips, grain, dynamics, presets › Tip masks, Paper grain
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PAPER_IDS, TIP_IDS, loadBrushMedia, mediaFiles } from '../src/brush/media'
import { drawPaper, drawTip } from '../src/brush/draw-media'
import { encodeGray } from '../scripts/brush-media/sheet'

const committed = (file: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new URL(`../src/brush/media/${file}`, import.meta.url))),
  )

afterEach(() => vi.unstubAllGlobals())

describe('brush media', () => {
  it('the committed bitmap tips and papers are what the generator draws', () => {
    for (const id of TIP_IDS) {
      const variants = drawTip(id)
      expect(mediaFiles(id)).toHaveLength(variants.length)
      variants.forEach((map, i) => {
        expect(map.width).toBe(map.height)
        expect([64, 128, 256]).toContain(map.width)
        expect(committed(mediaFiles(id)[i]!)).toEqual(encodeGray(map))
      })
    }
    for (const id of PAPER_IDS) {
      const map = drawPaper(id)
      expect(map.width).toBe(id === 'xuan' ? 512 : 256)
      expect(committed(mediaFiles(id)[0]!)).toEqual(encodeGray(map))
    }
  })

  it('every bitmap tip and paper loads as grayscale on first use', async () => {
    const fetched: string[] = []
    vi.stubGlobal('fetch', async (url: URL) => {
      fetched.push(String(url))
      return { ok: true, blob: async () => new Blob([]) }
    })
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 1, close() {} }))
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext() {
          return {
            drawImage() {},
            getImageData: () => ({
              data: new Uint8ClampedArray([10, 10, 10, 255, 200, 200, 200, 255]),
            }),
          }
        }
      },
    )
    const splash = await loadBrushMedia('splash')
    expect(splash).toHaveLength(3)
    expect(splash[0]).toEqual({ width: 2, height: 1, data: new Uint8Array([10, 200]) })
    expect(fetched.map((u) => u.split('/').pop())).toEqual([
      'splash-1.webp',
      'splash-2.webp',
      'splash-3.webp',
    ])
    // loaded once
    expect(await loadBrushMedia('splash')).toBe(splash)
    expect(fetched).toHaveLength(3)
    for (const id of [...TIP_IDS, ...PAPER_IDS])
      expect((await loadBrushMedia(id)).length).toBe(mediaFiles(id).length)
  })

  it('a failed fetch of a tip is tried again', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 503 + calls++ }))
    // a fresh module: the test above has loaded every tip into the session's cache
    vi.resetModules()
    const fresh = await import('../src/brush/media')
    await expect(fresh.loadBrushMedia('knife')).rejects.toThrow('503')
    await expect(fresh.loadBrushMedia('knife')).rejects.toThrow('504')
    expect(calls).toBe(2)
  })

  it('the split-bristle mask changes across the stroke, not along it', () => {
    const m = drawTip('bristle-split')[0]!
    const n = m.width
    const at = (x: number, y: number) => m.data[y * n + x]!
    // x is the tip's long axis, turned across the stroke: along x the clumps and gaps
    // alternate, while down y (the stroke's direction) a hair barely changes
    let alongHair = 0
    let acrossHairs = 0
    let count = 0
    for (let y = n / 4; y < (3 * n) / 4; y++)
      for (let x = n / 4; x < (3 * n) / 4; x++) {
        acrossHairs += Math.abs(at(x + 1, y) - at(x, y))
        alongHair += Math.abs(at(x, y + 1) - at(x, y))
        count++
      }
    expect(acrossHairs / count).toBeGreaterThan(3 * (alongHair / count))
    const row = Array.from({ length: n / 2 }, (_, i) => at(n / 4 + i, n / 2))
    // the gaps hold a little ink for a wet brush, under half a clump's
    expect(Math.min(...row)).toBeLessThan(0.5 * Math.max(...row))
    expect(Math.max(...row)).toBeGreaterThan(200)
  })

  it('every paper tiles without a seam', () => {
    for (const id of PAPER_IDS) {
      const g = drawPaper(id)
      const n = g.width
      const at = (x: number, y: number) => g.data[y * n + x]!
      // the step across the tile's edge is no bigger than an ordinary step inside it
      let inside = 0
      let edge = 0
      for (let y = 0; y < n; y++) {
        edge += Math.abs(at(0, y) - at(n - 1, y)) + Math.abs(at(y, 0) - at(y, n - 1))
        inside +=
          Math.abs(at(n / 2, y) - at(n / 2 - 1, y)) + Math.abs(at(y, n / 2) - at(y, n / 2 - 1))
      }
      expect(edge, id).toBeLessThanOrEqual(1.5 * inside + 2 * n)
    }
  })
})
