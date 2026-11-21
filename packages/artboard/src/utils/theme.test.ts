// SPDX-License-Identifier: Apache-2.0
// The deck's theme (docs/spec/editors.md, Shape Styles and Themes; it follows Colors).
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createChart } from '../chart/data'
import { createDocument, createShape, createText } from './factory'
import { createTable } from './table'
import { ACCENT_SLOTS, applyTheme, mapThemeColors, OFFICE_THEME, THEMES, themeOf } from './theme'
import type { ShapeElement, TextElement } from '../types'
import { restyle } from '../agent/generate'

describe('deck theme', () => {
  it('a deck theme keeps in gladoffice, and a broken one goes', () => {
    const doc = createDocument({ width: 800, height: 600 })
    expect(themeOf(doc)).toBe(OFFICE_THEME)
    doc.theme = structuredClone(OFFICE_THEME)
    expect(parseGladOfficeFile(serializeDoc(doc)).theme).toEqual(OFFICE_THEME)
    doc.theme.colors.accent1 = 'red'
    expect(parseGladOfficeFile(serializeDoc(doc)).theme).toBeUndefined()
  })

  it('a theme recolours theme colours and swaps theme fonts on every slide', () => {
    expect(THEMES).toHaveLength(8)
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements.push(
      createShape({ fill: '#4472C4', stroke: '#123456', strokeWidth: 2 }),
      createText({ text: 'Title', fontFamily: 'Calibri Light', placeholder: 'title' }),
      createText({
        text: 'Body and more',
        fontFamily: 'Calibri',
        color: '#ed7d31',
        paragraphs: [{ runs: [{ text: 'Body' }, { text: ' and more', fontFamily: 'Inter' }] }],
      }),
      createText({ text: 'Own font', fontFamily: 'Inter', placeholder: 'body' }),
    )
    const ocean = THEMES.find((th) => th.name === 'Ocean')!
    applyTheme(doc, ocean)
    const [shape, title, body, own] = doc.pages[0]!.elements as [
      ShapeElement,
      TextElement,
      TextElement,
      TextElement,
    ]
    expect(shape.fill).toBe(ocean.colors.accent1)
    expect(shape.stroke).toBe('#123456')
    expect(title.fontFamily).toBe('Montserrat')
    expect(body).toMatchObject({ fontFamily: 'Open Sans', color: ocean.colors.accent2 })
    expect(body.paragraphs![0]!.runs[1]!.fontFamily).toBe('Inter')
    // a placeholder takes the theme's body font
    expect(own.fontFamily).toBe('Open Sans')
    expect(doc.theme).toEqual(ocean)
    // and on to the next theme from there
    applyTheme(
      doc,
      THEMES.find((th) => th.name === 'Earth')!,
    )
    expect(shape.fill).toBe('#7f4f24')
    expect(title.fontFamily).toBe('Oswald')
  })

  it('a theme recolours tables, charts, pattern fills, bullets, glows and highlights', () => {
    const accent = '#4472c4'
    const doc = createDocument({ width: 1920, height: 1080 })
    const table = createTable({ rows: 1, cols: 1, color: accent })
    table.borderColor = accent
    table.rows[0]!.cells[0] = {
      text: 'c',
      fill: accent,
      borders: { top: { color: accent, width: 1 } },
      paragraphs: [{ runs: [{ text: 'c', color: accent, highlight: accent }] }],
    }
    const chart = createChart({ type: 'column' })
    chart.chart.series[0]!.color = accent
    chart.chart.series[0]!.pointColors = [accent, null]
    chart.chart.background = accent
    chart.chart.color = accent
    const pattern = createShape({
      fillPattern: { preset: 'pct50', fg: accent, bg: '#ffffff' },
      glow: { color: accent, size: 4 },
    })
    const text = createText({
      text: 'ab',
      bulletColor: accent,
      paragraphs: [{ runs: [{ text: 'a', highlight: accent }, { text: 'b' }] }],
    })
    doc.pages[0]!.elements.push(table, chart, pattern, text)
    const ocean = THEMES.find((th) => th.name === 'Ocean')!
    const to = ocean.colors.accent1
    applyTheme(doc, ocean)
    const cell = table.rows[0]!.cells[0]!
    expect([table.color, table.borderColor, cell.fill, cell.borders!.top!.color]).toEqual([
      to,
      to,
      to,
      to,
    ])
    expect(cell.paragraphs![0]!.runs[0]).toMatchObject({ color: to, highlight: to })
    const c = chart.chart
    expect([c.series[0]!.color, c.series[0]!.pointColors, c.background, c.color]).toEqual([
      to,
      [to, null],
      to,
      to,
    ])
    expect(pattern.fillPattern).toMatchObject({ fg: to, bg: '#ffffff' })
    expect(pattern.glow!.color).toBe(to)
    expect(text.bulletColor).toBe(to)
    expect(text.paragraphs![0]!.runs[0]!.highlight).toBe(to)
  })
})

describe('the deck theme follows Colors', () => {
  const swap = (from: string, to: string) => (c: string) => (c === from ? to : c)

  it('the deck theme follows a recolour: the matching slots only, the fonts stay', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.theme = structuredClone(THEMES[1]!)
    const accent1 = doc.theme.colors.accent1
    mapThemeColors(doc, swap(accent1, '#123ABC80'), ACCENT_SLOTS)
    // stored opaque, as PowerPoint's scheme holds it
    expect(doc.theme.colors.accent1).toBe('#123abc')
    expect(doc.theme.colors.accent2).toBe(THEMES[1]!.colors.accent2)
    expect(doc.theme.fonts).toEqual(THEMES[1]!.fonts)
    // an accent-only recolour leaves dk1 alone; a swatch edit (every slot) moves it
    mapThemeColors(doc, swap('#000000', '#111111'), ACCENT_SLOTS)
    expect(doc.theme.colors.dk1).toBe('#000000')
    mapThemeColors(doc, swap('#000000', '#111111'))
    expect(doc.theme.colors.dk1).toBe('#111111')
  })

  it('restyle with a palette moves the deck theme accents', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages[0]!.background = '#ffffff'
    doc.pages[0]!.elements.push(
      createShape({ fill: OFFICE_THEME.colors.accent1 }),
      createShape({ fill: OFFICE_THEME.colors.accent2 }),
    )
    restyle(doc, { palette: ['#134e4a', '#f59e0b'], mode: 'accents' })
    const [a, b] = doc.pages[0]!.elements as [ShapeElement, ShapeElement]
    expect(a.fill).not.toBe(OFFICE_THEME.colors.accent1)
    expect([doc.theme!.colors.accent1, doc.theme!.colors.accent2]).toEqual([a.fill, b.fill])
    expect(doc.theme!.colors.accent3).toBe(OFFICE_THEME.colors.accent3)
  })

  it("a deck without a theme starts from Office's when a theme colour moves; a design gets none", () => {
    const deck = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    mapThemeColors(deck, swap('#ff0000', '#00ff00'))
    expect(deck.theme).toBeUndefined()
    mapThemeColors(deck, swap(OFFICE_THEME.colors.accent1, '#00ff00'))
    expect(deck.theme).toEqual({
      ...OFFICE_THEME,
      colors: { ...OFFICE_THEME.colors, accent1: '#00ff00' },
    })
    expect(OFFICE_THEME.colors.accent1).toBe('#4472c4')
    const design = { ...createDocument({ width: 800, height: 600 }), kind: 'design' as const }
    mapThemeColors(design, swap(OFFICE_THEME.colors.accent1, '#00ff00'))
    expect(design.theme).toBeUndefined()
  })
})
