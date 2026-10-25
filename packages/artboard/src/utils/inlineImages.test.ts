// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it, vi } from 'vitest'
import { inlineTemplateImages } from './inlineImages'
import type { Page } from '../types'

const image = (id: string, src: string) =>
  ({
    id,
    type: 'image',
    x: 0,
    y: 0,
    width: 1,
    height: 1,
    rotation: 0,
    opacity: 1,
    src,
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
    flipH: false,
    flipV: false,
    filters: {
      brightness: 100,
      contrast: 100,
      saturate: 100,
      blur: 0,
      grayscale: 0,
      sepia: 0,
      hueRotate: 0,
    },
  }) as const

const doc = (pages: Page[]) => ({ pages })
/** loose view of an element for assertions */
type El = { src: string; children: El[] }

describe('inlineTemplateImages', () => {
  it('turns URLs into data URLs, once per unique URL, leaving placeholders and data URLs alone', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })),
    )
    const t = doc([
      {
        id: 'p',
        background: '#fff',
        elements: [
          image('a', '/assets/x.webp'),
          image('b', '/assets/x.webp'),
          image('c', ''),
          image('d', 'data:image/png;base64,AA'),
          {
            id: 'g',
            type: 'group',
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            rotation: 0,
            opacity: 1,
            children: [image('e', '/assets/x.webp')],
          },
        ] as Page['elements'],
      },
    ])
    const out = await inlineTemplateImages(t, fetchImpl as unknown as typeof fetch)
    const els = out.pages[0].elements as unknown as El[]
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(els[0].src).toBe('data:image/webp;base64,AQID')
    expect(els[1].src).toBe(els[0].src)
    expect(els[2].src).toBe('')
    expect(els[3].src).toBe('data:image/png;base64,AA')
    expect(els[4].children[0].src).toBe(els[0].src)
    expect((t.pages[0].elements[0] as unknown as El).src).toBe('/assets/x.webp') // input untouched
  })

  it('reports the pictures it could not inline', async () => {
    // a picture whose download was cut, one the host lacks, and one that arrived
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('cut')) throw new TypeError('Failed to fetch')
      if (url.includes('gone')) return new Response('nope', { status: 404 })
      return new Response(new Blob([new Uint8Array([1])], { type: 'image/webp' }))
    })
    const missing = vi.fn()
    await inlineTemplateImages(
      doc([
        {
          id: 'p',
          background: '#fff',
          elements: [
            image('a', '/assets/cut.webp'),
            image('b', 'https://img0.gladoffice.test/gone.webp'),
            image('c', '/assets/fine.webp'),
          ] as Page['elements'],
        },
      ]),
      fetchImpl as unknown as typeof fetch,
      missing,
    )
    expect(missing).toHaveBeenCalledOnce()
    expect(missing).toHaveBeenCalledWith([
      '/assets/cut.webp',
      'https://img0.gladoffice.test/gone.webp',
    ])
    // nothing to report: not called
    missing.mockClear()
    await inlineTemplateImages(
      doc([
        {
          id: 'p',
          background: '#fff',
          elements: [image('c', '/assets/fine.webp')] as Page['elements'],
        },
      ]),
      fetchImpl as unknown as typeof fetch,
      missing,
    )
    expect(missing).not.toHaveBeenCalled()
  })

  it('falls back to an empty placeholder when a fetch fails', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 404 }))
    const out = await inlineTemplateImages(
      doc([{ id: 'p', background: '#fff', elements: [image('a', '/x.webp')] as Page['elements'] }]),
      fetchImpl as unknown as typeof fetch,
    )
    expect((out.pages[0].elements[0] as unknown as El).src).toBe('')
  })

  it("keeps a host's cross-origin image URL when it cannot be fetched (e.g. no CORS)", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const out = await inlineTemplateImages(
      doc([
        {
          id: 'p',
          background: '#fff',
          elements: [
            image('a', 'https://cdn.example.com/photo.jpg'),
            image('b', '/assets/bundled.webp'),
          ] as Page['elements'],
        },
      ]),
      fetchImpl as unknown as typeof fetch,
    )
    const els = out.pages[0].elements as unknown as El[]
    expect(els[0].src).toBe('https://cdn.example.com/photo.jpg')
    expect(els[1].src).toBe('')
  })
})
