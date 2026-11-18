// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  NEW_SIZES,
  canResize,
  offersNewSizes,
  resizePresets,
  sizeParam,
  startOrientation,
  turned,
} from './presets'

const KINDS = ['design', 'deck', 'video'] as const
/** a size's key in either orientation */
const shape = (w: number, h: number) => `${Math.min(w, h)}x${Math.max(w, h)}`

describe('Resize by kind (docs/spec/editors/presentation.md)', () => {
  it('resize offers design sizes in a design, slide sizes in a deck and nothing on a website or app', () => {
    const design = resizePresets('design').map((p) => p.category)
    expect(design).toContain('social')
    expect(design).toContain('presentation')
    expect(resizePresets('deck').map((p) => `${p.width}×${p.height}`)).toEqual([
      '1920×1080',
      '1440×1080',
    ])
    expect(resizePresets('site')).toEqual([])
    expect(resizePresets('app')).toEqual([])
    expect([canResize('design'), canResize('deck'), canResize('site'), canResize('app')]).toEqual([
      true,
      true,
      false,
      false,
    ])
  })

  it('a design never offers a video size', () => {
    expect(resizePresets('design').some((p) => p.category === 'video')).toBe(false)
    expect(resizePresets('video').every((p) => p.category === 'video')).toBe(true)
  })
})

describe('Size presets (docs/spec/editors/presentation.md)', () => {
  it('no two presets of a kind share a size in either orientation', () => {
    for (const kind of KINDS) {
      const shapes = resizePresets(kind).map((p) => shape(p.width, p.height))
      expect(new Set(shapes).size, kind).toBe(shapes.length)
      const ids = resizePresets(kind).map((p) => p.id)
      expect(new Set(ids).size, kind).toBe(ids.length)
    }
  })

  it('a design lists paper sizes first', () => {
    const list = resizePresets('design')
    const firstOther = list.findIndex((p) => p.category !== 'paper')
    expect(firstOther).toBeGreaterThan(0)
    expect(list.slice(firstOther).some((p) => p.category === 'paper')).toBe(false)
    expect(list.slice(0, firstOther).map((p) => p.name)).toEqual([
      'A3',
      'A4',
      'A5',
      'A6',
      'US Letter',
      'US Legal',
      'Tabloid',
    ])
    expect(list.find((p) => p.name === 'A4')).toMatchObject({ width: 794, height: 1123 })
    // the same use never lies in two entries: A4 is the flyer, the document and the menu
    expect(list.filter((p) => p.width === 794 && p.height === 1123)).toHaveLength(1)
  })

  it('a design lists the slide sizes right after business card', () => {
    const ids = resizePresets('design').map((p) => p.id)
    const at = ids.indexOf('business-card')
    expect(ids.slice(at, at + 4)).toEqual([
      'business-card',
      'presentation-16-9',
      'presentation-4-3',
      'instagram-post',
    ])
    // a deck's order stays 16:9, then 4:3
    expect(resizePresets('deck').map((p) => p.id)).toEqual([
      'presentation-16-9',
      'presentation-4-3',
    ])
  })

  it('every preset turns to the other orientation and a square one stays', () => {
    for (const kind of KINDS)
      for (const p of resizePresets(kind)) {
        const portrait = turned(p, 'portrait')
        const landscape = turned(p, 'landscape')
        expect(portrait.height).toBeGreaterThanOrEqual(portrait.width)
        expect(landscape.width).toBeGreaterThanOrEqual(landscape.height)
        expect([portrait.width, portrait.height]).toEqual([landscape.height, landscape.width])
        if (p.width === p.height) expect(portrait).toEqual(landscape)
      }
  })

  it('a named size turns its size or ratio with the orientation', () => {
    const video = resizePresets('video').find((p) => p.width === 1920 && p.height === 1080)!
    expect(video.name).toBe('{size} video')
    expect(sizeParam(video, 'landscape')).toBe('16:9')
    expect(sizeParam(video, 'portrait')).toBe('9:16')
    const poster = resizePresets('design').find((p) => p.name === '{size} in poster')!
    expect(sizeParam(poster, 'portrait')).toBe('18 × 24')
    expect(sizeParam(poster, 'landscape')).toBe('24 × 18')
    // names put the size first: no English name ends in a paper size or a ratio
    for (const kind of KINDS)
      for (const p of resizePresets(kind)) expect(p.name).not.toMatch(/ (A\d|\d+:\d+|\d+×\d+)$/)
  })

  it('the Resize dialog starts on the document orientation, portrait for a square one', () => {
    expect(startOrientation(794, 1123)).toBe('portrait')
    expect(startOrientation(1920, 1080)).toBe('landscape')
    expect(startOrientation(1080, 1080)).toBe('portrait')
  })

  it('a new design offers A4 portrait, A4 landscape and Square; a video 16:9, 9:16 and 1:1', () => {
    expect(NEW_SIZES.design.map((s) => `${s.width}×${s.height}`)).toEqual([
      '794×1123',
      '1123×794',
      '1080×1080',
    ])
    expect(NEW_SIZES.video.map((s) => s.id)).toEqual(['16:9', '9:16', '1:1'])
  })

  it('a new design or video offers its sizes while its one page is empty', () => {
    const page = (n: number) => ({ elements: Array.from({ length: n }, () => ({})) })
    const doc = (kind: string | undefined, pages: number[]) => ({ kind, pages: pages.map(page) })
    expect(offersNewSizes(doc('design', [0]))).toBe(true)
    expect(offersNewSizes(doc(undefined, [0]))).toBe(true)
    expect(offersNewSizes(doc('video', [0]))).toBe(true)
    expect(offersNewSizes(doc('design', [1]))).toBe(false)
    expect(offersNewSizes(doc('design', [0, 0]))).toBe(false)
    for (const kind of ['deck', 'site', 'app']) expect(offersNewSizes(doc(kind, [0]))).toBe(false)
  })
})
