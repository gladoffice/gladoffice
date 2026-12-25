// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fallbackFaces, packPages } from '../src/convert/pdf'

describe('pdf pages', () => {
  it('a joiner goes to every face that draws the text, so Marathi keeps its eyelash ra', async () => {
    const asked = new Map<string, string>()
    const fonts = {
      fallbackText: (text: string) => new Map([['Noto Sans Devanagari', new Set(text)]]),
      sfntBytes: async (family: string, _weight: number, text: string) => {
        asked.set(family, text)
        return { ok: false, reason: 'unavailable' }
      },
    } as unknown as Parameters<typeof fallbackFaces>[2]
    await fallbackFaces('दर्\u200dया', null, fonts, new Map())
    expect(asked.get('Noto Sans Devanagari')).toBe('दर्या\u200d')
  })

  it('chapters start a page and blocks are not split unless taller than a page', () => {
    const pages = packPages(
      [
        { height: 300, chapterStart: true },
        { height: 300, chapterStart: false },
        { height: 300, chapterStart: false },
        { height: 50, chapterStart: true },
        { height: 1500, chapterStart: false },
      ],
      700,
    )
    expect(pages).toEqual([
      [
        { block: 0, offset: 0 },
        { block: 1, offset: 0 },
      ],
      [{ block: 2, offset: 0 }],
      [{ block: 3, offset: 0 }],
      [{ block: 4, offset: 0 }],
      [{ block: 4, offset: 700 }],
      [{ block: 4, offset: 1400 }],
    ])
  })
})
