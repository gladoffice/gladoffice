// SPDX-License-Identifier: Apache-2.0
// The score's zoom (docs/spec/music.md, Zoom and system spacing): 50–200 % in ten-point
// steps, the systems laid out for the page's width divided by the zoom, the one fit and
// the keys.
import { describe, expect, it } from 'vitest'
import { parseMusicFile } from '@gladoffice/music-core'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { layoutScore } from '../src/full-score'
import { entryAction } from '../src/entry'
import {
  PAGE_MAX,
  ZOOM_MAX,
  ZOOM_MIN,
  fitWidthZoom,
  layoutWidth,
  zoomStep,
  zoomTo,
} from '../src/zoom'
import { zoomKey } from '@gladoffice/ui/zoom-keys'

const press = (key: string, code: string, options: Partial<KeyboardEventInit> = {}) =>
  new KeyboardEvent('keydown', { key, code, ...options })

describe('music zoom', () => {
  it('music zoom steps ten points within 50–200 %', () => {
    expect([ZOOM_MIN, ZOOM_MAX]).toEqual([0.5, 2])
    expect(zoomStep(1, 1)).toBe(1.1)
    expect(zoomStep(1, -1)).toBe(0.9)
    expect(zoomStep(1.95, 1)).toBe(2)
    expect(zoomStep(2, 1)).toBe(2)
    expect(zoomStep(0.55, -1)).toBe(0.5)
    expect(zoomStep(0.5, -1)).toBe(0.5)
    // ten steps from 100 % land on whole percents, never drifting
    let z = 1
    for (let i = 0; i < 7; i++) z = zoomStep(z, -1)
    expect(z).toBe(0.5)
    // a typed or dragged zoom is clamped to whole percents in range
    expect(zoomTo(3)).toBe(2)
    expect(zoomTo(0.1)).toBe(0.5)
    expect(zoomTo(1.234)).toBe(1.23)
  })

  it('music zoom lays systems out for the width divided by the zoom', () => {
    expect(layoutWidth(960, 1)).toBe(960)
    expect(layoutWidth(960, 2)).toBe(480)
    expect(layoutWidth(960, 0.5)).toBe(1920)
    // the page is at most PAGE_MAX wide on screen, at any zoom
    expect(layoutWidth(1600, 1)).toBe(PAGE_MAX)
    expect(layoutWidth(1600, 0.5)).toBe(PAGE_MAX * 2)
    const doc = parseMusicFile(sample)
    const at = (zoom: number) => layoutScore(doc, layoutWidth(960, zoom))
    for (const zoom of [0.5, 1, 2])
      for (const system of at(zoom))
        expect(system.spec.width).toBeLessThanOrEqual(layoutWidth(960, zoom))
    // zooming in puts fewer bars on a line, zooming out more
    expect(at(2).length).toBeGreaterThan(at(1).length)
    expect(at(1).length).toBeGreaterThan(at(0.5).length)
  })

  it('music Fit width fits a full page to the width, at most 100 % and at least 50 %', () => {
    expect(fitWidthZoom(PAGE_MAX)).toBe(1)
    expect(fitWidthZoom(1600)).toBe(1)
    expect(fitWidthZoom(960)).toBe(0.87)
    expect(fitWidthZoom(945)).toBe(0.85)
    expect(fitWidthZoom(300)).toBe(0.5)
    // nothing measured yet: 100 %
    expect(fitWidthZoom(0)).toBe(1)
    // the full page's systems at that zoom fit the width
    expect(layoutWidth(960, fitWidthZoom(960)) * fitWidthZoom(960)).toBeLessThanOrEqual(960)
  })

  it('music plain +, = and − stay the sharpen and flatten keys, never zoom keys', () => {
    // the zoom keys themselves: @gladoffice/ui's tests/zoom-keys.test.ts
    for (const [key, code] of [
      ['+', 'Equal'],
      ['=', 'Equal'],
      ['-', 'Minus'],
    ] as const) {
      expect(zoomKey(press(key, code))).toBeUndefined()
      expect(entryAction(press(key, code))).toEqual({
        kind: 'accidental',
        semitones: key === '-' ? -1 : 1,
      })
    }
  })
})
