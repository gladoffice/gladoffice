// SPDX-License-Identifier: Apache-2.0
// The agent's reader (docs/spec/viewers.md, Fixed-page documents › AI), DOM-free.
import { describe, expect, it } from 'vitest'
import { pagedReader } from '../src/reader'
import { xpsPages } from '../src/xps/package'
import { fakeDocument, fixedPage, xps } from './fixtures'

describe('reader', () => {
  it('the reader describes the file and reads each part', async () => {
    const glyphs = (y: number, s: string) =>
      `<Glyphs Fill="#FF000000" FontRenderingEmSize="12" OriginX="10" OriginY="${y}" UnicodeString="${s}"/>`
    const bytes = xps([
      fixedPage(glyphs(20, 'Hello') + glyphs(20, 'world') + glyphs(40, 'Next line')),
      fixedPage('', undefined, 'Width="1056" Height="816"'),
    ])
    const reader = pagedReader(xpsPages(bytes))
    expect(await reader.info()).toEqual({
      format: 'XPS',
      pages: 2,
      pageSizes: [
        { pages: '1', width: 8.5, height: 11 },
        { pages: '2', width: 11, height: 8.5 },
      ],
      sizeUnit: 'in',
      hasText: true,
      parts: ['info', 'page:<n>'],
    })
    expect(await reader.read({ part: 'page:1', limit: 20000 })).toEqual({
      text: 'Hello world\nNext line',
    })
    expect(await reader.read({ part: 'page:2', limit: 20000 })).toEqual({ text: '' })
    await expect(reader.read({ part: 'page:3', limit: 20000 })).rejects.toThrow(/no page 3/)
    await expect(reader.read({ part: 'toc', limit: 20000 })).rejects.toThrow(/Unknown part/)

    const djvu = pagedReader(fakeDocument(4))
    expect(await djvu.info()).toMatchObject({
      format: 'DjVu',
      pages: 4,
      pageSizes: [{ pages: '1-4', width: 8.33, height: 10.42 }],
      hasText: true,
    })
    expect(await djvu.read({ limit: 20000 })).toEqual({ text: '' })
    expect(await djvu.read({ part: 'page:2', limit: 20000 })).toEqual({ text: 'Text of page 2' })
  })
})
