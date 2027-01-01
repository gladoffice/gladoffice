// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import { createChart } from '../chart/data'
import { createDocument, createImage, createShape, createText } from './factory'
import {
  designPalette,
  fixTextContrast,
  isNeutral,
  lowContrastTexts,
  mapDocColors,
  mappingFn,
  paletteMapping,
  replaceColorFn,
  wholePaletteMapping,
} from './recolor'
import { colorKey, contrastRatio, formatColor, luminance, parseColor } from './color'
import type { TextElement } from '../types'
import { styleRange } from '../text/runs'
import { restyle } from '../agent/generate'
import { applyDesignOps } from '../agent/design-ops'

describe('color parsing', () => {
  it('normalizes hex and rgba', () => {
    expect(colorKey('#ABC')).toBe('#aabbcc')
    expect(colorKey('rgba(255, 0, 0, 0.5)')).toBe('#ff0000')
    expect(formatColor(parseColor('rgba(255,0,0,0.5)')!)).toBe('#ff000080')
    // hsl() reads too (@gladoffice/ui/color); keywords that are no colour do not
    expect(parseColor('hsl(0 0% 0%)')).toEqual({ r: 0, g: 0, b: 0, a: 1 })
    expect(parseColor('currentColor')).toBeNull()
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

describe('contrastRatio', () => {
  it('follows the WCAG formula', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5)
  })
})

describe('whole-design palette', () => {
  it('maps light and dark neutrals too, keeping lightness order', () => {
    const map = wholePaletteMapping(
      ['#faf6ee', '#1a1a1a', '#c0392b'],
      ['#03045e', '#0077b6', '#90e0ef'],
    )
    const bg = map.get('#faf6ee')!
    const ink = map.get('#1a1a1a')!
    const accent = map.get('#c0392b')!
    expect(luminance(bg)).toBeGreaterThan(luminance(accent))
    expect(luminance(accent)).toBeGreaterThan(luminance(ink))
    expect(bg).not.toBe('#faf6ee')
  })
  it('a palette with its own dark and light ends gives exactly its colours', () => {
    const palette = ['#dff0ea', '#10302a', '#2f8f83']
    const design = ['#ffffff', '#ffd0a0', '#808080', '#c0392b', '#000000']
    const given = new Set(wholePaletteMapping(design, palette).values())
    expect([...given].sort()).toEqual([...palette].sort())
  })
  it('handles a single design color and a single palette color', () => {
    expect(wholePaletteMapping(['#ffffff'], ['#ff0000']).size).toBe(1)
  })
})

describe('charts under a smaller palette', () => {
  it('the series of a chart keep colours of their own, none of them its ground', () => {
    const d = createDocument({ width: 800, height: 600 })
    const chart = createChart({ type: 'line', width: 400, height: 300 })
    const colors = ['#c8553d', '#2f7e9e', '#8aa1b1', '#dfe8ec']
    chart.chart.series = colors.map((color, i) => ({ name: `S${i}`, values: [i, 2], color }))
    d.pages[0].background = '#eaf1f4'
    d.pages[0].elements = [chart, createText({ text: 'T', color: '#163a5f' })]
    restyle(d, { palette: ['#f4f1e6', '#1f4d3a', '#e0a526'] })
    const now = chart.chart.series.map((s) => colorKey(s.color!))
    expect(new Set([...now, colorKey(d.pages[0].background as string)]).size).toBe(5)
  })
})

describe('fixTextContrast', () => {
  const doc = () => createDocument({ name: 'x', width: 200, height: 200 })
  const text = (over = {}) =>
    createText({ x: 10, y: 10, width: 100, height: 20, color: '#eeeeee', ...over })
  it('recolors text that became unreadable on the page background', () => {
    const d = doc()
    d.pages[0].background = '#ffffff'
    d.pages[0].elements = [text()]
    fixTextContrast(d, ['#ffffff', '#111111'])
    expect((d.pages[0].elements[0] as TextElement).color).toBe('#111111')
  })
  it('uses the opaque shape under the text, skipping translucent ones', () => {
    const d = doc()
    d.pages[0].background = '#ffffff'
    d.pages[0].elements = [
      createShape({ x: 0, y: 0, width: 200, height: 200, fill: '#000000' }),
      createShape({ x: 0, y: 0, width: 200, height: 200, fill: 'rgba(255,255,255,0.3)' }),
      text({ color: '#eeeeee' }),
    ]
    fixTextContrast(d, ['#ffffff', '#111111'])
    expect((d.pages[0].elements[2] as TextElement).color).toBe('#eeeeee')
  })
  it('uses the text highlight as its backdrop', () => {
    const doc = createDocument({ width: 200, height: 200 })
    doc.pages[0].background = '#ffffff'
    doc.pages[0].elements = [text({ color: '#f5f5f5', backgroundColor: '#1a1a1a' })]
    fixTextContrast(doc, ['#ffffff', '#111111'])
    expect((doc.pages[0].elements[0] as TextElement).color).toBe('#f5f5f5')
  })

  it('leaves text over an image alone', () => {
    const d = doc()
    d.pages[0].background = '#ffffff'
    d.pages[0].elements = [
      createImage({ x: 0, y: 0, width: 200, height: 200, src: 'data:x' }),
      text(),
    ]
    fixTextContrast(d, ['#111111'])
    expect((d.pages[0].elements[1] as TextElement).color).toBe('#eeeeee')
  })
  it('averages a gradient background and keeps text alpha', () => {
    const d = doc()
    d.pages[0].background = {
      type: 'linear',
      angle: 0,
      stops: [
        { color: '#ffffff', offset: 0 },
        { color: '#dddddd', offset: 1 },
      ],
    }
    d.pages[0].elements = [text({ color: 'rgba(238,238,238,0.5)' })]
    fixTextContrast(d, ['#111111'])
    expect((d.pages[0].elements[0] as TextElement).color).toBe('#11111180')
  })
  it('checks text inside groups in page coordinates', () => {
    const d = doc()
    d.pages[0].background = '#ffffff'
    d.pages[0].elements = [
      createShape({ x: 100, y: 100, width: 100, height: 100, fill: '#000000' }),
      {
        id: 'g',
        type: 'group',
        x: 100,
        y: 100,
        width: 100,
        height: 100,
        rotation: 0,
        opacity: 1,
        children: [text({ x: 10, y: 10, width: 50, height: 20, color: '#eeeeee' })],
      } as never,
    ]
    fixTextContrast(d, ['#111111', '#ffffff'])
    expect((d.pages[0].elements[1] as never as { children: TextElement[] }).children[0].color).toBe(
      '#eeeeee',
    )
  })
})

describe('recolour with text runs', () => {
  const doc = () => {
    const d = createDocument({ width: 100, height: 100 })
    d.pages[0].background = '#ffffff'
    const el = createText({ text: 'Hello world', color: '#1f232d' })
    styleRange(el, 6, 11, { color: '#ff0000' })
    d.pages[0].elements.push(el)
    return { d, el: () => d.pages[0].elements[0] as TextElement }
  }

  it('recolour maps run colours and the palette lists them', () => {
    const { d, el } = doc()
    expect(designPalette(d)).toContain('#ff0000')
    mapDocColors(d, replaceColorFn('#ff0000', '#00ff00'))
    expect(el().paragraphs?.[0].runs[1].color).toBe('#00ff00')
  })

  it('makes run colours readable too', () => {
    const { d, el } = doc()
    mapDocColors(d, replaceColorFn('#ff0000', '#fefefe'))
    fixTextContrast(d, ['#000000', '#ffffff'])
    expect(el().paragraphs?.[0].runs[1].color).toBe('#000000')
  })
})

describe('contrast after a brand colour', () => {
  /** a lime headline on a near-black band */
  const banded = () => {
    const d = createDocument({ width: 400, height: 300 })
    d.pages[0]!.background = '#ffffff'
    d.pages[0]!.elements.push(
      createShape({ x: 0, y: 0, width: 400, height: 150, fill: '#0b0f1a' }),
      createText({ x: 20, y: 40, width: 300, height: 60, text: 'Code Club', color: '#c6f432' }),
    )
    return d
  }

  it('restyle_design accents mode keeps text readable', () => {
    const d = banded()
    restyle(d, { palette: ['#134e4a', '#042f2e'], mode: 'accents' })
    const text = d.pages[0]!.elements[1] as TextElement
    expect(text.color).not.toBe('#c6f432')
    expect(contrastRatio(text.color, '#0b0f1a')).toBeGreaterThanOrEqual(3)
    expect(lowContrastTexts(d)).toEqual([])
  })

  it('lists the texts that read below 3:1 against their backdrop', () => {
    const d = banded()
    const text = d.pages[0]!.elements[1] as TextElement
    text.color = '#134e4a'
    expect(lowContrastTexts(d)).toEqual([
      expect.objectContaining({ page: 0, id: text.id, color: '#134e4a', backdrop: '#0b0f1a' }),
    ])
  })
})

// AI evaluation 2026-11-05 (slides t07): imported bullet squares kept their teal after a
// warm restyle and after updateElement bulletColor, while the reply said they were orange
describe('imported list markers', () => {
  const marked = () => {
    const d = createDocument({ width: 100, height: 100 })
    d.pages[0].background = '#ffffff'
    const text = createText({ text: 'One\nTwo', color: '#222222' }) as TextElement
    const marker = { text: '■', x: 0, indent: 20, width: 10, height: 10, color: '#0e7490' }
    text.paragraphs = ['One', 'Two'].map((line) => ({ runs: [{ text: line }], marker }))
    d.pages[0].elements.push(text)
    return { d, text: () => d.pages[0].elements[0] as TextElement }
  }
  it('a palette restyle maps the colour of a paragraph’s own marker', () => {
    const { d, text } = marked()
    expect(designPalette(d)).toContain('#0e7490')
    mapDocColors(d, (c) => (colorKey(c) === '#0e7490' ? '#ea580c' : c))
    expect(text().paragraphs!.map((p) => p.marker?.color)).toEqual(['#ea580c', '#ea580c'])
  })
  it('updateElement bulletColor recolours the paragraphs’ own markers', () => {
    const { d } = marked()
    const id = d.pages[0].elements[0]!.id
    const result = applyDesignOps(d, [{ op: 'updateElement', id, set: { bulletColor: '#ea580c' } }])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    const el = result.doc.pages[0].elements[0] as TextElement
    expect(el.bulletColor).toBe('#ea580c')
    expect(el.paragraphs!.map((p) => p.marker?.color)).toEqual(['#ea580c', '#ea580c'])
  })
})
