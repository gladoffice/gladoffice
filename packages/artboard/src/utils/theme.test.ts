// SPDX-License-Identifier: Apache-2.0
// The deck's theme (docs/spec/editors.md, Shape Styles and Themes).
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createDocument, createShape, createText } from './factory'
import { applyTheme, OFFICE_THEME, THEMES, themeOf } from './theme'
import type { ShapeElement, TextElement } from '../types'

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
})
