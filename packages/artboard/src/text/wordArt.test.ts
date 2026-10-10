// SPDX-License-Identifier: Apache-2.0
// WordArt (docs/spec/editors.md, WordArt).
import { describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import { OFFICE_THEME } from '../utils/theme'
import { applyWordArt, WORDART, wordArtLook } from './wordArt'

describe('WordArt', () => {
  it('twelve WordArt styles combine fill, outline and shadow in theme colours', () => {
    expect(WORDART).toHaveLength(12)
    const looks = WORDART.map((_, i) => wordArtLook(i, OFFICE_THEME, 96))
    expect(new Set(looks.map((l) => JSON.stringify(l))).size).toBe(12)
    expect(looks[1]).toMatchObject({ color: '#4472c4', shadow: { x: 4, y: 4 } })
    expect(looks[3]).toMatchObject({ color: '#ffffff', strokeColor: '#4472c4', strokeWidth: 2 })
    expect(looks[11]!.shadow).toMatchObject({ sy: -0.3, kx: -20 })
  })

  it('a WordArt style restyles the whole box', () => {
    const el = createText({
      text: 'Hi there',
      shadow: { x: 1, y: 1, blur: 1, color: '#000' },
      paragraphs: [{ runs: [{ text: 'Hi', color: '#ff0000' }, { text: ' there' }] }],
    })
    applyWordArt(el, wordArtLook(5, OFFICE_THEME, 48))
    expect(el.color).toBe('#ffffff')
    expect(el.paragraphs).toBeUndefined()
    expect(el).toMatchObject({ strokeColor: '#000000', strokeWidth: 1 })
    expect(el.shadow).toBeUndefined()
  })
})
