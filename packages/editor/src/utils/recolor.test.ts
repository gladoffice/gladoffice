import { describe, expect, it } from 'vitest'
import { createDocument, createShape, createText } from './factory'
import {
  designPalette,
  isNeutral,
  mapDocColors,
  mappingFn,
  paletteMapping,
  replaceColorFn,
} from './recolor'
import { colorKey, formatColor, parseColor } from './color'

describe('color parsing', () => {
  it('normalizes hex and rgba', () => {
    expect(colorKey('#ABC')).toBe('#aabbcc')
    expect(colorKey('rgba(255, 0, 0, 0.5)')).toBe('#ff0000')
    expect(formatColor(parseColor('rgba(255,0,0,0.5)')!)).toBe('#ff000080')
    expect(parseColor('hsl(0 0% 0%)')).toBeNull()
  })
})

describe('recolor', () => {
  const doc = () => {
    const d = createDocument({ width: 100, height: 100 })
    d.pages[0].background = '#ffffff'
    d.pages[0].elements.push(
      createShape({
        fill: {
          type: 'linear',
          angle: 0,
          stops: [
            { color: '#ff0000', offset: 0 },
            { color: 'rgba(255,0,0,0.4)', offset: 1 },
          ],
        },
      }),
      createText({ color: '#1f232d' }),
      createShape({ fill: '#0000ff' }),
    )
    return d
  }

  it('lists the palette by use, alpha variants merged', () => {
    const p = designPalette(doc())
    expect(p[0]).toBe('#ff0000')
    expect(p).toContain('#0000ff')
    expect(p).toContain('#ffffff')
  })

  it('replaces a color everywhere and keeps alpha', () => {
    const d = doc()
    mapDocColors(d, replaceColorFn('#ff0000', '#00ff00'))
    const fill = d.pages[0].elements[0].type === 'shape' ? d.pages[0].elements[0].fill : null
    expect(fill).toMatchObject({ stops: [{ color: '#00ff00' }, { color: '#00ff0066' }] })
  })

  it('maps accents onto a palette by lightness and keeps neutrals', () => {
    const map = paletteMapping(['#ffffff', '#1f232d', '#ff0000', '#0000ff'], ['#00aa00', '#ffcc00'])
    expect(map.has('#ffffff')).toBe(false)
    expect(map.has('#1f232d')).toBe(false)
    expect(map.size).toBe(2)
    // darker accent (blue) → darker palette color (green), lighter (red) → yellow
    expect(map.get('#0000ff')).toBe('#00aa00')
    expect(map.get('#ff0000')).toBe('#ffcc00')
    const d = doc()
    mapDocColors(d, mappingFn(map))
    expect(d.pages[0].background).toBe('#ffffff')
  })

  it('treats tinted paper and ink as neutrals', () => {
    expect(isNeutral('#f5ecd7')).toBe(true) // cream paper
    expect(isNeutral('#0f172a')).toBe(true) // navy ink
    expect(isNeutral('#2d6a4f')).toBe(false) // forest green accent
    expect(isNeutral('#ffba08')).toBe(false)
  })
})
