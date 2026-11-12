// SPDX-License-Identifier: Apache-2.0
// All pages as one ZIP (docs/spec/conversions.md, 7. Slides and Design).
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { pictureName, zipPictures } from './images'

describe('PNG and JPG export of several pages', () => {
  it('several pages export as one ZIP of numbered pictures', async () => {
    const pictures = [1, 2, 3].map(
      (n) => new Blob([new Uint8Array([n, n, n])], { type: 'image/png' }),
    )
    const zip = await zipPictures('Deck', 'png', pictures)
    expect(zip.type).toBe('application/zip')
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    expect(Object.keys(files)).toEqual(['Deck-01.png', 'Deck-02.png', 'Deck-03.png'])
    expect([...files['Deck-02.png']!]).toEqual([2, 2, 2])
  })

  it('numbers keep their order past 99 pages', () => {
    expect(pictureName('A', 'jpg', 0, 9)).toBe('A-01.jpg')
    expect(pictureName('A', 'jpg', 4, 120)).toBe('A-005.jpg')
  })
})
