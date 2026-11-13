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
  fitZoom,
  layoutWidth,
  zoomKey,
  zoomStep,
  zoomTo,
} from '../src/zoom'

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

  it('music fit width & height fits the tallest system, at most 100 %', () => {
    expect(fitZoom(300, 600)).toBe(1)
    expect(fitZoom(800, 600)).toBe(0.75)
    expect(fitZoom(900, 600)).toBe(0.66)
    expect(fitZoom(5000, 600)).toBe(0.5)
    // no score or no measured view yet: 100 %
    expect(fitZoom(0, 600)).toBe(1)
    expect(fitZoom(800, 0)).toBe(1)
    // the fitted system really fits
    expect(800 * fitZoom(800, 613)).toBeLessThanOrEqual(613)
  })

  it('music zoom keys: Ctrl+=, Ctrl+−, Ctrl+0 and Ctrl+Alt+1 by key code, not in a text field, plain +/− still sharpen and flatten', () => {
    const ctrl = { ctrlKey: true }
    expect(zoomKey(press('=', 'Equal', ctrl))).toBe('in')
    expect(zoomKey(press('+', 'Equal', { ctrlKey: true, shiftKey: true }))).toBe('in')
    expect(zoomKey(press('+', 'NumpadAdd', ctrl))).toBe('in')
    expect(zoomKey(press('=', 'Equal', { metaKey: true }))).toBe('in')
    expect(zoomKey(press('-', 'Minus', ctrl))).toBe('out')
    expect(zoomKey(press('-', 'NumpadSubtract', ctrl))).toBe('out')
    expect(zoomKey(press('0', 'Digit0', ctrl))).toBe('fit')
    expect(zoomKey(press('0', 'Numpad0', ctrl))).toBe('fit')
    expect(zoomKey(press('1', 'Digit1', { ctrlKey: true, altKey: true }))).toBe('actual')
    // by key code: another layout's characters on the same keys (AZERTY: à is 0, & is 1, ) is −)
    expect(zoomKey(press('à', 'Digit0', ctrl))).toBe('fit')
    expect(zoomKey(press('&', 'Digit1', { ctrlKey: true, altKey: true }))).toBe('actual')
    expect(zoomKey(press(')', 'Minus', ctrl))).toBe('out')
    // Ctrl+1 alone and Ctrl+Alt+0 are not zoom keys
    expect(zoomKey(press('1', 'Digit1', ctrl))).toBeUndefined()
    expect(zoomKey(press('0', 'Digit0', { ctrlKey: true, altKey: true }))).toBeUndefined()
    // plain +, = and − stay the sharpen and flatten keys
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
    // a text field keeps the keys for its own text
    for (const field of [
      Object.assign(document.createElement('input'), { type: 'text' }),
      document.createElement('textarea'),
    ]) {
      document.body.append(field)
      const event = new KeyboardEvent('keydown', {
        key: '=',
        code: 'Equal',
        ctrlKey: true,
        bubbles: true,
      })
      let seen: string | undefined = 'none'
      field.addEventListener('keydown', (e) => (seen = zoomKey(e as KeyboardEvent)))
      field.dispatchEvent(event)
      expect(seen).toBeUndefined()
      field.remove()
    }
    // a range input or a button is not a text field
    const slider = Object.assign(document.createElement('input'), { type: 'range' })
    document.body.append(slider)
    let seen: string | undefined
    slider.addEventListener('keydown', (e) => (seen = zoomKey(e as KeyboardEvent)))
    slider.dispatchEvent(
      new KeyboardEvent('keydown', { key: '-', code: 'Minus', ctrlKey: true, bubbles: true }),
    )
    expect(seen).toBe('out')
    slider.remove()
  })
})
