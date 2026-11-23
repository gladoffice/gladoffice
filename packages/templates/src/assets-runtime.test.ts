// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import type { Page } from '@gladoffice/artboard/model'
import { resolveAssetRefs } from './assets'

/** loose view of an element for assertions */
type El = { src: string; children: El[] }

describe('resolveAssetRefs', () => {
  it('maps asset: refs to URLs, unknown ones to empty placeholders, and never mutates the input', () => {
    const t = {
      pages: [
        {
          id: 'p',
          background: '#fff',
          elements: [
            { id: 'a', type: 'image', src: 'asset:known.webp' },
            { id: 'b', type: 'image', src: 'asset:gone.webp' },
            { id: 'c', type: 'image', src: '' },
            {
              id: 'g',
              type: 'group',
              children: [{ id: 'd', type: 'image', src: 'asset:known.webp' }],
            },
          ],
        },
      ],
    } as unknown as { pages: Page[] }
    const out = resolveAssetRefs(t, (n) =>
      n === 'known.webp' ? '/built/known-abc.webp' : undefined,
    )
    const els = out.pages[0].elements as unknown as El[]
    expect(els[0].src).toBe('/built/known-abc.webp')
    expect(els[1].src).toBe('')
    expect(els[2].src).toBe('')
    expect(els[3].children[0].src).toBe('/built/known-abc.webp')
    expect((t.pages[0].elements[0] as unknown as El).src).toBe('asset:known.webp')
  })

  it('resolves page backgrounds and picture or texture fills, dropping one it cannot resolve', () => {
    const t = {
      pages: [
        {
          id: 'p',
          background: '#fff',
          backgroundImage: { src: 'asset:paper.webp', mode: 'tile', tile: { width: 9, height: 9 } },
          elements: [
            { id: 'a', type: 'shape', fillImage: { src: 'asset:paper.webp', mode: 'stretch' } },
            {
              id: 'g',
              type: 'group',
              children: [
                { id: 'b', type: 'shape', fillImage: { src: 'asset:gone.webp', mode: 'tile' } },
              ],
            },
            {
              id: 'c',
              type: 'shape',
              fillImage: { src: 'data:image/png;base64,AA', mode: 'tile' },
            },
          ],
        },
        {
          id: 'q',
          background: '#fff',
          backgroundImage: { src: 'asset:gone.webp', mode: 'stretch' },
          elements: [],
        },
      ],
    } as unknown as { pages: Page[] }
    const out = resolveAssetRefs(t, (n) => (n === 'paper.webp' ? '/img/paper.webp' : undefined))
    type Shape = { fillImage?: { src: string }; picture?: string; children: Shape[] }
    const els = out.pages[0].elements as unknown as Shape[]
    expect(out.pages[0].backgroundImage?.src).toBe('/img/paper.webp')
    expect(els[0].fillImage?.src).toBe('/img/paper.webp')
    // a fill is not a library picture
    expect(els[0].picture).toBeUndefined()
    expect(els[1].children[0].fillImage).toBeUndefined()
    expect(els[2].fillImage?.src).toBe('data:image/png;base64,AA')
    expect(out.pages[1].backgroundImage).toBeUndefined()
    expect(t.pages[0].backgroundImage?.src).toBe('asset:paper.webp')
  })

  it("a template's sound file points at its picture URL", () => {
    const clip = (id: string, src: string) => ({ id, track: 'music', src, name: id, start: 0 })
    const t = {
      pages: [],
      audio: [
        clip('score', 'asset:video-x.mp3'),
        clip('gone', 'asset:gone.mp3'),
        { ...clip('whoosh', 'whoosh'), track: 'sfx' },
      ],
    } as unknown as { pages: Page[]; audio: { id: string; src: string }[] }
    const out = resolveAssetRefs(t, (n) => (n === 'video-x.mp3' ? '/img/video-x.mp3' : undefined))
    // one that cannot be named is left out; built-in sounds stay as they are
    expect(out.audio.map((c) => [c.id, c.src])).toEqual([
      ['score', '/img/video-x.mp3'],
      ['whoosh', 'whoosh'],
    ])
    expect(t.audio[0]!.src).toBe('asset:video-x.mp3')
  })
})
