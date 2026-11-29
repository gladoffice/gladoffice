// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fixed camera's layer and stills (docs/spec/fly-through.md, 13.4).
import { describe, expect, it, vi } from 'vitest'
import type { FixedFlyThrough } from '../../types-fly-through'
import { createShape } from '../../utils/factory'
import { setCanvasArt } from '../canvas/paint'
import { canvasArt } from '../canvas/art'
import { flyThroughTrack } from '../track'
import { kind } from './index'
import * as layersCode from '../layers/part'
import { setLayersPart } from '../layers/hook'

const frame = { width: 1920, height: 1080 }
const refs = [{ id: 'a' }, { id: 'b' }]
const flyThrough: FixedFlyThrough = {
  kind: 'fixed',
  backdrop: '#102030',
  objects: [
    {
      element: {
        ...createShape({ fill: '#ffcc00' }),
        id: 'sun',
        x: 100,
        y: 100,
        width: 200,
        height: 200,
      },
      states: { b: { x: 900, rotation: 90, opacity: 0.5, fill: '#000000' } },
    },
  ],
}
setCanvasArt(canvasArt)
setLayersPart(layersCode)

describe('the fixed camera layer', () => {
  it('draws the backdrop and each object at its state, its looks blended on draw', async () => {
    const host = document.createElement('div')
    const track = flyThroughTrack(flyThrough, refs, { width: 960, height: 540 })
    const layer = kind.mount(host, flyThrough, track, {
      width: 960,
      height: 540,
      mode: 'show',
      reduced: false,
      light: false,
    })
    await layer.ready
    const box = host.querySelector<HTMLElement>('[data-fixed-object="sun"]')!
    const looks = box.querySelectorAll<HTMLElement>('[data-look]')
    expect((host.firstElementChild as HTMLElement).style.background).toMatch(
      /rgb\(16, 32, 48\)|#102030/,
    )
    expect(looks).toHaveLength(2)
    expect(looks[0]!.querySelector('svg')).not.toBeNull()
    layer.draw(0)
    // half a unit a px on a 540 px high frame
    expect([box.style.left, box.style.top, box.style.width]).toEqual(['50px', '50px', '100px'])
    expect(looks[1]!.style.display).toBe('none')
    layer.draw(0.5, true)
    expect(box.style.left).toBe('250px')
    expect(box.style.transform).toBe('rotate(45deg)')
    expect(box.style.opacity).toBe('0.75')
    expect(looks[1]!.style.opacity).toBe('0.5')
    layer.draw(1)
    expect(looks[1]!.style.opacity).toBe('')
    layer.destroy()
    expect(host.childElementCount).toBe(0)
  })

  it('the background layers stand behind and in front of the objects, a drifting one on its clock', () => {
    const layered: FixedFlyThrough = {
      ...flyThrough,
      layers: [{ colors: ['#112233'] }, { colors: ['#445566'], depth: 1.5, drift: 0.1 }],
    }
    const host = document.createElement('div')
    const track = flyThroughTrack(layered, refs, frame)
    kind.mount(host, layered, track, { ...frame, mode: 'edit', reduced: false, light: false })
    const parts = [...host.firstElementChild!.children].map((el) =>
      el.tagName.toLowerCase() === 'svg' ? 'layers' : (el as HTMLElement).dataset.fixedObject,
    )
    expect(parts).toEqual(['layers', 'sun', 'layers'])
    const front = host.firstElementChild!.lastElementChild!.querySelector('[data-back-layer="1"]')!
    expect(front.getAttribute('transform')).toMatch(/^matrix\(1 0 0 1 /)
  })

  it('a drifting picture slides on its clock and wraps at its own period, hours on', () => {
    const band =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><rect width="400" height="100"/></svg>'
    // 0.2 of the 1080 px frame is 216 px tall, 864 wide: its tile; one picture drawn once is 1920 + 216 × 4
    const layered: FixedFlyThrough = {
      ...flyThrough,
      assets: { band },
      layers: [
        { asset: 'band', height: 0.2, drift: 0.01 },
        { asset: 'band', height: 0.2, repeat: 'none', drift: 0.01, depth: 1.5 },
      ],
    }
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    try {
      const host = document.createElement('div')
      const track = flyThroughTrack(layered, refs, frame)
      kind.mount(host, layered, track, { ...frame, mode: 'show', reduced: false, light: false })
      const offset = (index: number, seconds: number) => {
        now = 1000 + seconds * 1000
        frames.splice(0).forEach((f) => f(now))
        const g = host.querySelector(`[data-back-layer="${index}"]`)!
        return Number(g.getAttribute('transform')!.split(' ')[4])
      }
      // 19.2 px a second; the tile is 864 px wide (the band's 4 : 1 at 216 px tall), the other
      // layer's picture is drawn once: its period is the frame and the picture, 2784 px
      expect(offset(0, 10)).toBeCloseTo(-192)
      expect(offset(0, 45)).toBeCloseTo(-0)
      expect(offset(1, 10)).toBeCloseTo(-192)
      expect(offset(1, 145)).toBeCloseTo(0)
      for (const hours of [1, 9, 40]) {
        const e0 = offset(0, hours * 3600 + 7)
        const e1 = offset(1, hours * 3600 + 7)
        expect(e0).toBeLessThanOrEqual(0)
        expect(e0).toBeGreaterThan(-864)
        expect(e1).toBeLessThanOrEqual(0)
        expect(e1).toBeGreaterThan(-2784)
      }
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })

  it('a fixed still is SVG made without a canvas, the objects at their states', async () => {
    const track = flyThroughTrack(flyThrough, refs, frame)
    const url = await kind.still(flyThrough, track, 1, { width: 480, height: 270 })
    expect(url.startsWith('data:image/svg+xml')).toBe(true)
    const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1))
    expect(svg).toContain('viewBox="0 0 1920 1080"')
    expect(svg).toContain('fill="#102030"')
    expect(svg).toContain('translate(900 100) rotate(90 100 100)')
    expect(svg).toContain('opacity="0.5"')
  })
})
