// SPDX-License-Identifier: Apache-2.0
// Trace image reads the picture under the app's Content-Security-Policy, whose connect-src
// has no data: (docs/spec/svg-editor.md, Trace image).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pictureOf } from './trace-dialog'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

afterEach(() => vi.unstubAllGlobals())

describe('the Trace image picture', () => {
  it('is read from its data URL without fetching it, as the app CSP requires', async () => {
    // the CSP refuses a data: fetch: any fetch of one fails the test
    const fetch = vi.fn((url: string) =>
      /^data:/i.test(String(url))
        ? Promise.reject(new TypeError('refused by connect-src'))
        : Promise.reject(new Error(`unexpected fetch ${url}`)),
    )
    vi.stubGlobal('fetch', fetch)
    const blob = await pictureOf(PNG, { width: 1, height: 1 })
    expect(fetch).not.toHaveBeenCalled()
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBeGreaterThan(60)
  })

  it('a placed SVG picture is drawn to pixels at its box size before it is traced', async () => {
    // the worker's createImageBitmap refuses a vector blob: the page draws it through an <img>
    const drawn: { canvas: [number, number]; src: string; at: number[] }[] = []
    let natural = [0, 0]
    vi.stubGlobal(
      'Image',
      class {
        src = ''
        get naturalWidth() {
          return natural[0]
        }
        get naturalHeight() {
          return natural[1]
        }
        decode = () => Promise.resolve()
      },
    )
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          readonly width: number,
          readonly height: number,
        ) {}
        getContext() {
          return {
            drawImage: (img: { src: string }, ...at: number[]) =>
              drawn.push({ canvas: [this.width, this.height], src: img.src, at }),
          }
        }
        convertToBlob = () => Promise.resolve(new Blob(['png'], { type: 'image/png' }))
      },
    )
    vi.stubGlobal('devicePixelRatio', 2)
    const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`
    // no size of its own: the box's, at the screen's pixel ratio
    const blob = await pictureOf(svg, { width: 300, height: 150 })
    expect(blob.type).toBe('image/png')
    expect(drawn.at(-1)).toEqual({ canvas: [600, 300], src: svg, at: [0, 0, 600, 300] })
    // a size of its own keeps its aspect; the long edge is capped at High quality's
    natural = [100, 50]
    await pictureOf(svg, { width: 3000, height: 3000 })
    expect(drawn.at(-1)!.canvas).toEqual([2048, 1024])
    // a raster picture is still handed over as it is
    expect((await pictureOf(PNG, { width: 300, height: 150 })).type).toBe('image/png')
    expect(drawn).toHaveLength(2)
  })
})
