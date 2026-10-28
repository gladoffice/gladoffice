// SPDX-License-Identifier: Apache-2.0
// Light and dark colours (docs/spec/editors.md, Light and dark colours): swapping a document's
// role colours and editing a role.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ColorScheme, ImageElement, ShapeElement, TextElement } from '../types'
import { createDocument, createImage, createShape, createText } from './factory'
import { createIconImage, createQrImage } from './generated'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { keptElements, roleOfColour, schemeMap, setSchemeColour, swapPage, useScheme } from './scheme'

const scheme: ColorScheme = {
  light: {
    ground: '#ffffff',
    text: '#111111',
    primary: '#2255cc',
    surface: '#f2f2f2',
    muted: '#555555',
    accent: '#2255cc',
    accent2: '#cc5522',
    line: '#dddddd',
  },
  dark: {
    ground: '#101418',
    text: '#eeeeee',
    primary: '#88aaff',
    surface: '#1c2128',
    muted: '#aaaaaa',
    accent: '#ffcc66',
    accent2: '#ff9966',
    line: '#333a44',
  },
}

function sample(): ArtboardDocument {
  const doc = createDocument({ width: 800, height: 600, name: 'S' })
  doc.kind = 'site'
  doc.pages[0]!.background = '#FFFFFF'
  doc.pages[0]!.elements = [
    createShape({ id: 'card', fill: '#f2f2f2', stroke: '#dddddd', strokeWidth: 1 }),
    createShape({
      id: 'grad',
      x: 200,
      fill: {
        type: 'linear',
        angle: 0,
        stops: [
          { offset: 0, color: '#2255cc' },
          { offset: 1, color: '#cc552280' },
        ],
      } as ShapeElement['fill'],
    }),
    createShape({ id: 'odd', fill: '#7a3e9d', x: 600, y: 500, width: 50, height: 50 }),
    createText({ id: 'body', text: '#111111 is a colour', color: '#111111', x: 300, y: 300, width: 100, height: 40 }),
    createImage({ id: 'photo', src: 'data:image/png;base64,AAAA', borderColor: '#dddddd', x: 450, y: 300, width: 100, height: 100 }),
  ]
  return doc
}

describe('light and dark colours', () => {
  it('a scheme map sends each role colour of the shown set to the other set, the first role winning a shared colour', () => {
    const map = schemeMap(scheme, 'light', 'dark')
    expect(map.fill.get('#ffffff')).toBe('#101418')
    // primary and accent share #2255cc: primary comes first
    expect(roleOfColour(scheme).fill.get('#2255cc')).toBe('primary')
    expect(map.fill.get('#2255cc')).toBe('#88aaff')
    expect(schemeMap(scheme, 'dark', 'light').fill.get('#ffcc66')).toBe('#2255cc')
    // the text colour is an ink's role, never a fill's
    expect(map.text.get('#111111')).toBe('#eeeeee')
    expect(map.fill.has('#111111')).toBe(false)
  })

  it('swapping the scheme repaints role colours everywhere and keeps alpha and other colours', () => {
    const dark = useScheme(sample(), 'dark', scheme)
    const page = dark.pages[0]!
    const [card, grad, odd, body] = page.elements as [ShapeElement, ShapeElement, ShapeElement, TextElement]
    expect(page.background).toBe('#101418')
    expect(card.fill).toBe('#1c2128')
    expect(card.stroke).toBe('#333a44')
    const stops = (grad.fill as { stops: { color: string }[] }).stops
    expect(stops[0]!.color).toBe('#88aaff')
    expect(stops[1]!.color).toBe('#ff996680')
    expect(odd.fill).toBe('#7a3e9d')
    expect(body.color).toBe('#eeeeee')
    expect(body.text).toBe('#111111 is a colour')
    expect(dark.colorScheme).toEqual({ ...scheme, shown: 'dark' })
  })

  it('swapping to the other set and back gives the document back', () => {
    const doc = { ...sample(), colorScheme: scheme }
    const back = useScheme(useScheme(doc, 'dark'), 'light')
    expect(back.pages).toEqual(
      doc.pages.map((p) => ({ ...p, background: '#ffffff' })),
    )
    expect(back.colorScheme).toEqual(scheme)
  })

  it('pictures and QR codes keep their colours', () => {
    const doc = sample()
    const icon = createIconImage({ name: 'star', markup: '<path d="M0 0"/>', color: '#2255cc', strokeWidth: 2 })
    const qr = createQrImage({ text: 'https://example.com', color: '#111111', background: '#ffffff' } as never)
    doc.pages[0]!.elements.push(icon, qr)
    const page = swapPage(doc.pages[0]!, schemeMap(scheme, 'light', 'dark'), keptElements(doc.pages[0]!, scheme))
    const photo = page.elements[4] as ImageElement
    expect(photo.src).toBe('data:image/png;base64,AAAA')
    expect(photo.borderColor).toBe('#333a44')
    const swappedIcon = page.elements[5] as ImageElement
    expect(swappedIcon.generated).toMatchObject({ color: '#88aaff' })
    expect(swappedIcon.src).not.toBe(icon.src)
    expect(page.elements[6]).toBe(qr)
  })

  it('editing a role of the shown set repaints the document, of the other set only the record', () => {
    const doc = { ...sample(), colorScheme: scheme }
    const shown = setSchemeColour(doc, 'light', 'text', '#222244')
    expect((shown.pages[0]!.elements[3] as TextElement).color).toBe('#222244')
    expect(shown.colorScheme!.light.text).toBe('#222244')
    const other = setSchemeColour(doc, 'dark', 'text', '#ffffee')
    expect(other.pages).toBe(doc.pages)
    expect(other.colorScheme!.dark.text).toBe('#ffffee')
  })

  it('a .glad file keeps its scheme, drops a malformed one and opens without one', () => {
    const doc = { ...sample(), colorScheme: { ...scheme, shown: 'dark' as const } }
    expect(parseGladOfficeFile(serializeDoc(doc)).colorScheme).toEqual(doc.colorScheme)
    const bad = { ...sample(), colorScheme: { light: scheme.light, dark: { ...scheme.dark, text: 'red' } } }
    expect(parseGladOfficeFile(serializeDoc(bad as never)).colorScheme).toBeUndefined()
    expect(parseGladOfficeFile(serializeDoc(sample())).colorScheme).toBeUndefined()
  })

  it('what lies on an accent as light or as dark in both sets keeps its colours', () => {
    const doc = sample()
    const light = { ...scheme, light: { ...scheme.light, accent2: '#f2b19a' }, dark: { ...scheme.dark, accent2: '#f5b8a2' } }
    doc.pages[0]!.elements = [
      createShape({ id: 'pill', fill: '#f2b19a', x: 0, y: 0, width: 200, height: 60 }),
      createText({ id: 'on-pill', color: '#111111', x: 20, y: 10, width: 160, height: 40 }),
      createShape({ id: 'button', fill: '#2255cc', x: 300, y: 0, width: 200, height: 60 }),
      createText({ id: 'on-button', color: '#ffffff', x: 320, y: 10, width: 160, height: 40 }),
      createShape({ id: 'inked', fill: '#111111', x: 0, y: 300, width: 200, height: 60 }),
      createText({ id: 'on-ink', color: '#ffffff', x: 20, y: 310, width: 160, height: 40 }),
    ]
    const els = useScheme(doc, 'dark', light).pages[0]!.elements as unknown as Record<string, string>[]
    expect(els[1]!.color).toBe('#111111')
    expect(els[2]!.fill).toBe('#88aaff')
    expect(els[3]!.color).toBe('#101418')
    // a fill in the text colour is not a role: it stays, and so does its text
    expect(els[4]!.fill).toBe('#111111')
    expect(els[5]!.color).toBe('#ffffff')
  })

  it('what lies on a picture or on a colour of its own keeps its colours', () => {
    const doc = sample()
    doc.pages[0]!.elements = [
      createImage({ id: 'hero', src: 'data:image/png;base64,AAAA', x: 0, y: 0, width: 400, height: 300 }),
      createText({ id: 'on-photo', color: '#ffffff', x: 50, y: 50, width: 100, height: 40 }),
      createShape({ id: 'band', fill: '#1a2340', x: 0, y: 400, width: 800, height: 200 }),
      createText({ id: 'on-band', color: '#ffffff', x: 50, y: 450, width: 100, height: 40 }),
      createShape({ id: 'chip', fill: '#f2f2f2', x: 300, y: 420, width: 100, height: 100 }),
      createText({ id: 'on-chip', color: '#111111', x: 310, y: 450, width: 80, height: 40 }),
      createText({ id: 'on-page', color: '#111111', x: 500, y: 50, width: 100, height: 40 }),
    ]
    const kept = keptElements(doc.pages[0]!, scheme)
    expect([...kept].sort()).toEqual(['chip', 'on-band', 'on-chip', 'on-photo'])
    const dark = useScheme(doc, 'dark', scheme).pages[0]!.elements as TextElement[]
    expect(dark[1]!.color).toBe('#ffffff')
    expect(dark[3]!.color).toBe('#ffffff')
    expect(dark[5]!.color).toBe('#111111')
    expect(dark[6]!.color).toBe('#eeeeee')
  })
})
