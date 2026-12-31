// SPDX-License-Identifier: Apache-2.0
// Gallery addresses (docs/spec/shell.md, Home › Templates › Links › Gallery addresses).
import { describe, expect, it } from 'vitest'
import {
  GALLERY_DEFAULTS,
  decodeGalleryFilters,
  encodeGalleryFilters,
  galleryHref,
  templateHref,
  type GalleryFilters,
} from './galleryUrl'

const every: GalleryFilters = {
  query: 'night café',
  category: 'business-card',
  tag: 'true crime',
  size: 's:525x300',
  authors: ['GPT 6 Astra xhigh', 'Opus 4.8 max O'],
  style: 'photo-lowkey',
  looks: ['full-bleed', 'split-layout'],
  motions: ['line-draw', 'match-cut'],
  uses: ['cafe', 'wedding-celebration'],
  language: 'all',
}

describe('gallery addresses', () => {
  it('a gallery address round-trips every filter', () => {
    const encoded = encodeGalleryFilters(every)
    expect(encoded).toBe(
      'q=night+caf%C3%A9&category=business-card&tag=true+crime&size=525x300' +
        '&model=GPT+6+Astra+xhigh&model=Opus+4.8+max+O&style=photo-lowkey&look=full-bleed' +
        '&look=split-layout&motion=line-draw&motion=match-cut&use=cafe&use=wedding-celebration&language=all',
    )
    expect(decodeGalleryFilters(encoded)).toEqual(every)
    expect(decodeGalleryFilters(`?${encoded}`)).toEqual(every)
    // a language code filters to designs in it
    const french = { ...GALLERY_DEFAULTS, language: 'fr' }
    expect(decodeGalleryFilters(encodeGalleryFilters(french))).toEqual(french)
    expect(galleryHref(every)).toBe(`#/templates?${encoded}`)
  })

  it('a list is sorted, without repeats, and a comma separates values too', () => {
    expect(encodeGalleryFilters({ authors: ['B', 'A', 'B'], looks: ['z', 'a'] })).toBe(
      'model=A&model=B&look=a&look=z',
    )
    expect(decodeGalleryFilters('model=B,A&model=C&model=A').authors).toEqual(['A', 'B', 'C'])
    // one model, as the preview's author link names it
    expect(decodeGalleryFilters('model=GPT+6+Astra+xhigh').authors).toEqual(['GPT 6 Astra xhigh'])
    expect(galleryHref({ authors: ['GPT 6 Astra xhigh'] })).toBe(
      '#/templates?model=GPT+6+Astra+xhigh',
    )
  })

  it('a gallery address leaves out the defaults', () => {
    expect(encodeGalleryFilters(GALLERY_DEFAULTS)).toBe('')
    expect(encodeGalleryFilters({})).toBe('')
    expect(encodeGalleryFilters({ query: '  ', looks: [] })).toBe('')
    expect(encodeGalleryFilters({ category: 'poster' })).toBe('category=poster')
    expect(galleryHref()).toBe('#/templates')
    expect(galleryHref({ category: 'poster' })).toBe('#/templates?category=poster')
    expect(decodeGalleryFilters('')).toEqual(GALLERY_DEFAULTS)
    expect(templateHref('a b')).toBe('#/templates/a%20b')
  })

  it('a gallery address ignores unknown values', () => {
    expect(
      decodeGalleryFilters(
        'size=huge&language=%3Cscript%3E&category=..%2Fx&look=&look=ok&look=ok' +
          '&style=Not+An+Id&model=&tag=&other=1&q=',
      ),
    ).toEqual({ ...GALLERY_DEFAULTS, looks: ['ok'] })
    // one bad value leaves the others
    expect(decodeGalleryFilters('size=0x0&category=poster')).toEqual({
      ...GALLERY_DEFAULTS,
      category: 'poster',
    })
  })

  it("an old address's colour is ignored and the rest still applies", () => {
    // the colour filter is gone (owner decision, 2026-10-31); old links still open
    expect(decodeGalleryFilters('category=poster&color=blue&size=portrait')).toEqual({
      ...GALLERY_DEFAULTS,
      category: 'poster',
      size: 'o:portrait',
    })
    expect(decodeGalleryFilters('color=red')).toEqual(GALLERY_DEFAULTS)
  })

  it('sizes are addressed by orientation, format or exact dimensions', () => {
    const size = (value: string) => decodeGalleryFilters(`size=${value}`).size
    expect(size('portrait')).toBe('o:portrait')
    expect(size('square')).toBe('o:square')
    expect(size('business-card')).toBe('f:business-card')
    expect(size('other')).toBe('f:other')
    expect(size('1080x1920')).toBe('s:1080x1920')
    expect(size('all')).toBe('all')
    expect(encodeGalleryFilters({ size: 'o:landscape' })).toBe('size=landscape')
    expect(encodeGalleryFilters({ size: 'f:poster' })).toBe('size=poster')
    expect(encodeGalleryFilters({ size: 's:525x300' })).toBe('size=525x300')
  })
})
