// SPDX-License-Identifier: Apache-2.0
// Light and dark colours (docs/spec/editors.md, Light and dark colours): swapping a document's
// role colours and editing a role.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ColorScheme, ImageElement, ShapeElement, Template, TextElement } from '../types'
import { createDocument, createImage, createShape, createText, docFromTemplate } from './factory'
import { createIconImage, createQrImage } from './generated'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import {
  hoverReadable,
  keptElements,
  otherColour,
  pageInScheme,
  roleOfColour,
  schemeColourMap,
  schemePairs,
  schemeMap,
  setSchemeColour,
  swapPage,
  useScheme,
} from './scheme'
import { contrastRatio, mixColors } from './color'
import { navInk } from '../text/nav-state'
import { hexToOklch } from './ramp'
import { textureFill, textureSrc } from '../textures/procedural'
import type { TextureSpec } from '../types'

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

  it("a shader background's colours follow its fill in the other scheme", () => {
    const doc = sample()
    const loop = (colors: string) => [
      { effect: 'shader-bg' as const, duration: 20000, delay: 0, trigger: 'loop' as const, order: 0, params: { preset: 'aurora', colors, speed: 2 } },
    ]
    doc.pages[0]!.elements = [
      // a ground: the fill's colour takes the new fill, the others its pair (surface)
      { ...createShape({ id: 'ground', fill: '#ffffff', width: 800, height: 600 }), deco: 'ground', animations: loop('#ffffff,#2255cc,#abcdef,nope') },
      // any other shape: every colour the new fill
      { ...createShape({ id: 'band', fill: '#2255cc', x: 100, y: 100 }), animations: loop('#2255cc,#ffffff') },
    ]
    const [ground, band] = pageInScheme(doc.pages[0]!, scheme, 'dark').elements as ShapeElement[]
    expect(ground!.fill).toBe('#101418')
    expect(ground!.animations![0]!.params).toEqual({ preset: 'aurora', colors: '#101418,#1c2128,#1c2128,nope', speed: 2 })
    expect(band!.animations![0]!.params!.colors).toBe('#88aaff,#88aaff')
    // the shown page is untouched
    expect((doc.pages[0]!.elements[1] as ShapeElement).animations![0]!.params!.colors).toBe('#2255cc,#ffffff')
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
    expect([...kept].sort()).toEqual(['band', 'chip', 'on-band', 'on-chip', 'on-photo'])
    const dark = useScheme(doc, 'dark', scheme).pages[0]!.elements as TextElement[]
    expect(dark[1]!.color).toBe('#ffffff')
    expect(dark[3]!.color).toBe('#ffffff')
    expect(dark[5]!.color).toBe('#111111')
    expect(dark[6]!.color).toBe('#eeeeee')
  })

  it('a texture follows the colour under it in the other scheme and the designed tile stays', () => {
    const grain = (base: string, ink: string): TextureSpec => ({
      kind: 'paper',
      seed: 3,
      scale: 1,
      contrast: 0.5,
      colors: [base, ink],
      blend: 'multiply',
      opacity: 0.3,
      base,
    })
    const doc = sample()
    const page = doc.pages[0]!
    page.backgroundImage = textureFill(grain('#ffffff', '#e0e0e0'))
    const card = page.elements[0] as ShapeElement
    card.fillImage = textureFill(grain('#f2f2f2', '#d0d0d0'))
    const odd = page.elements[2] as ShapeElement
    odd.fillImage = textureFill(grain('#7a3e9d', '#5a1e7d'))
    const designed = structuredClone(doc)

    const dark = useScheme(doc, 'dark', scheme).pages[0]!
    // the page: a grain 12 % of the way from white to black stays 12 % from the dark ground
    expect(dark.backgroundImage!.texture).toMatchObject({
      base: '#101418',
      colors: ['#101418', '#0e1215'],
    })
    expect(dark.backgroundImage!.src).toBe(textureSrc(dark.backgroundImage!.texture!))
    expect(dark.backgroundImage!.tile).toEqual(page.backgroundImage.tile)
    // a card's texture follows its fill
    const darkCard = dark.elements[0] as ShapeElement
    expect(darkCard.fillImage!.texture).toMatchObject({
      base: '#1c2128',
      colors: ['#1c2128', '#181c22'],
    })
    // a fill of its own keeps its texture
    expect((dark.elements[2] as ShapeElement).fillImage).toBe(odd.fillImage)
    // the designed scheme is untouched, and the way back gives it back within rounding
    expect(doc).toEqual(designed)
    const back = useScheme(useScheme({ ...doc, colorScheme: scheme }, 'dark'), 'light').pages[0]!
    const near = (a: string, b: string) =>
      [1, 3, 5].every(
        (i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 8,
      )
    expect(back.backgroundImage!.texture!.base).toBe('#ffffff')
    expect(near(back.backgroundImage!.texture!.colors![1], '#e0e0e0')).toBe(true)
    expect(near((back.elements[0] as ShapeElement).fillImage!.texture!.colors![1], '#d0d0d0')).toBe(
      true,
    )

    // a tile that is not the generator's is dropped in the other scheme
    page.backgroundImage = { ...page.backgroundImage, src: 'data:image/webp;base64,UklGRg==' }
    expect(useScheme(doc, 'dark', scheme).pages[0]!.backgroundImage).toBeUndefined()
  })

  it('what lies on a picture fill keeps its colours', () => {
    const doc = sample()
    const page = doc.pages[0]!
    const photo = { src: 'data:image/webp;base64,UklGRg==', mode: 'stretch' as const }
    page.backgroundImage = photo
    page.elements = [
      createShape({
        id: 'framed',
        fill: '#f2f2f2',
        fillImage: photo,
        x: 0,
        y: 0,
        width: 400,
        height: 300,
      } as Partial<ShapeElement>),
      createText({ id: 'on-framed', color: '#111111', x: 50, y: 50, width: 100, height: 40 }),
      createText({ id: 'on-page', color: '#111111', x: 500, y: 450, width: 100, height: 40 }),
    ]
    expect([...keptElements(page, scheme)].sort()).toEqual(['framed', 'on-framed', 'on-page'])
    const dark = useScheme(doc, 'dark', scheme).pages[0]!
    expect(dark.backgroundImage).toBe(photo)
    expect((dark.elements[1] as TextElement).color).toBe('#111111')
    expect((dark.elements[2] as TextElement).color).toBe('#111111')
    // a faint picture over the page is not a backdrop: the page follows its ground
    page.backgroundImage = { ...photo, transparency: 0.7 }
    expect(keptElements(page, scheme).has('on-page')).toBe(false)
  })

  it('a neutral colour outside the roles follows the lightness curve and a vivid one stays', () => {
    const curve = otherColour(scheme, 'light', 'dark')
    // a pale grey between ground and line becomes a dark grey between their dark colours
    const pale = curve('#eeeeee')
    expect(hexToOklch(pale)[0]).toBeLessThan(hexToOklch('#333a44')[0])
    expect(hexToOklch(pale)[0]).toBeGreaterThan(hexToOklch('#101418')[0] - 0.01)
    // a mid grey keeps its place between ground and text: it reads on the dark ground
    expect(contrastRatio(curve('#777777'), '#101418')).toBeGreaterThan(3)
    // alpha is kept; a dark tint becomes a light one
    expect(curve('rgba(0,0,0,0.16)')).toMatch(/^#[ef][0-9a-f]{5}29$/)
    // a vivid colour stays itself
    expect(curve('#e0201b')).toBe('#e0201b')
    const doc = sample()
    doc.pages[0]!.elements = [
      createShape({ id: 'rule', fill: '#e5e5e5', stroke: '#cccccc', strokeWidth: 1, shadow: { x: 0, y: 2, blur: 4, color: 'rgba(0,0,0,0.2)' } } as Partial<ShapeElement>),
    ]
    const dark = useScheme(doc, 'dark', scheme).pages[0]!.elements[0] as ShapeElement
    expect(hexToOklch(dark.fill as string)[0]).toBeLessThan(0.4)
    expect(hexToOklch(dark.stroke!)[0]).toBeLessThan(0.5)
    // a shadow stays a shadow: it never lightens
    expect(dark.shadow!.color).toBe('rgba(0,0,0,0.2)')
  })

  it('a text that met AA in the shown set meets it in the other', () => {
    // a dark design whose light set is derived: a pale grey that is no role
    const night: ColorScheme = { ...scheme, shown: 'dark' }
    const doc = sample()
    doc.pages[0]!.background = '#101418'
    doc.pages[0]!.elements = [
      createText({ id: 'hours', text: '17:30 - 21:00', color: '#c9d3d6', fontSize: 13, x: 10, y: 10, width: 200, height: 20 }),
      createText({ id: 'faint', text: 'faint', color: '#3a4048', fontSize: 13, x: 10, y: 60, width: 200, height: 20 }),
    ]
    expect(contrastRatio('#c9d3d6', '#101418')).toBeGreaterThan(4.5)
    const light = pageInScheme(doc.pages[0]!, night, 'light')
    const [hours, faint] = light.elements as TextElement[]
    expect(contrastRatio(hours!.color, '#ffffff')).toBeGreaterThanOrEqual(4.5)
    // it failed in the shown set: never worse than it was
    expect(contrastRatio(faint!.color, '#ffffff')).toBeGreaterThanOrEqual(
      contrastRatio('#3a4048', '#101418') - 0.01,
    )
  })

  it('a hover fill that would lower a text\'s contrast moves towards the colour behind it', () => {
    const doc = sample()
    const text = createText({ id: 'cta', text: 'Book', color: '#111111', fontSize: 16, x: 10, y: 10, width: 200, height: 40 })
    text.animations = [{ effect: 'hover-fill', trigger: 'hover', duration: 160, delay: 0, order: 0, params: { color: '#222222' } }] as TextElement['animations']
    const nav = createText({ id: 'nav', text: 'Visit', color: '#111111', fontSize: 16, x: 10, y: 100, width: 200, height: 40 })
    nav.navState = { style: 'color', color: '#eeeeee' }
    doc.pages[0]!.elements = [text, nav]
    const out = hoverReadable(doc.pages[0]!).elements as TextElement[]
    const fill = out[0]!.animations![0]!.params!.color as string
    expect(contrastRatio('#111111', fill)).toBeGreaterThanOrEqual(4.5)
    // the least step: still a visible tint, not the background itself
    expect(fill).not.toBe('#ffffff')
    expect(contrastRatio(out[1]!.navState!.color!, '#ffffff')).toBeGreaterThanOrEqual(4.5)
    // a tint that reads stays as it is
    text.animations![0]!.params = { color: 'rgba(0,0,0,0.06)' }
    doc.pages[0]!.elements = [text]
    expect(hoverReadable(doc.pages[0]!)).toBe(doc.pages[0])
    void mixColors
  })

  it('the colour map written out is what the export works out, the same every time, and is dropped when the sets change', () => {
    const doc = sample()
    doc.pages[0]!.elements.push(
      createText({ id: 'grey', text: 'Hours', color: '#bbbbbb', x: 10, y: 500, width: 100, height: 20 }),
    )
    const map = schemeColourMap(doc, scheme)
    const page = map[doc.pages[0]!.id]!
    // roles and every other colour, per element and kind
    expect(page['body']!.text!['#111111']).toBe('#eeeeee')
    expect(page['card']!.fill!['#f2f2f2']).toBe('#1c2128')
    expect(page['grey']!.text!['#bbbbbb']).toMatch(/^#[0-9a-f]{6}$/)
    expect(page['']!.panel!['#ffffff']).toBe('#101418')
    // deterministic
    expect(JSON.stringify(schemeColourMap(doc, scheme))).toBe(JSON.stringify(map))
    // dropped when the sets change
    const withMap = { ...doc, colorScheme: { ...scheme, map } }
    expect(useScheme(withMap, 'dark').colorScheme!.map).toBeUndefined()
    expect(setSchemeColour(withMap, 'dark', 'text', '#ffffff').colorScheme!.map).toBeUndefined()
  })

  it('a document made from a template keeps its colour scheme, the map under the new page and element ids', () => {
    const doc = sample()
    const page = doc.pages[0]!
    const map = schemeColourMap(doc, scheme)
    const t = {
      id: 'website-x',
      name: 'X',
      category: 'website',
      tags: [],
      width: doc.width,
      height: doc.height,
      pages: doc.pages,
      colorScheme: { ...scheme, map },
    } as unknown as Template
    const made = docFromTemplate(t)
    const p = made.pages[0]!
    expect(p.id).not.toBe(page.id)
    expect(made.colorScheme!.light).toEqual(scheme.light)
    const body = (p.elements as TextElement[]).find((e) => e.text === (page.elements.find((x) => x.id === 'body') as TextElement).text)!
    expect(made.colorScheme!.map![p.id]![body.id]).toEqual(map[page.id]!['body'])
    expect(made.colorScheme!.map![p.id]!['']).toEqual(map[page.id]!['']) 
    // the same as working it out on the new document
    expect(made.colorScheme!.map).toEqual(schemeColourMap(made, scheme))
    // a template without one gives a document without one
    expect(docFromTemplate({ ...t, colorScheme: undefined }).colorScheme).toBeUndefined()
  })

  it('a .glad file keeps a colour map of #rrggbb pairs and drops the rest', async () => {
    const doc = sample()
    doc.colorScheme = {
      ...scheme,
      map: {
        p1: { body: { text: { '#111111': '#EEEEEE', red: '#000000' } as Record<string, string>, fill: 'x' as never } },
        p2: 'nope' as never,
      },
    }
    const back = await parseGladOfficeFile(await serializeDoc(doc))
    expect(back.colorScheme!.map).toEqual({ p1: { body: { text: { '#111111': '#eeeeee' } } } })
  })

  it('a gradient stays on one side and the text on it reads against every stop', () => {
    // a pink the same in both sets, at the end of a white-to-pink card
    const pink: ColorScheme = {
      light: { ...scheme.light, primary: '#f4b6d6', surface: '#ffffff' },
      dark: { ...scheme.dark, primary: '#f4b6d6', surface: '#2a2126' },
    }
    const doc = sample()
    doc.pages[0]!.elements = [
      createShape({
        id: 'card',
        x: 0, y: 0, width: 400, height: 200,
        fill: { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#f4b6d6' }] } as ShapeElement['fill'],
      }),
      createText({ id: 'price', text: '120 kr', color: '#111111', fontSize: 16, x: 20, y: 80, width: 200, height: 30 }),
    ]
    const dark = pageInScheme(doc.pages[0]!, pink, 'dark')
    const card = dark.elements[0] as ShapeElement
    const stops = (card.fill as Exclude<ShapeElement['fill'], string>).stops.map((x) => x.color)
    expect(stops[0]).toBe('#101418')
    // the pink took the curve: dark, as the white end
    expect(hexToOklch(stops[1]!)[0]).toBeLessThan(0.5)
    const ink = (dark.elements[1] as TextElement).color
    for (const stop of stops) expect(contrastRatio(ink, stop)).toBeGreaterThanOrEqual(4.5)
  })

  it("a hover fill in the label's own colour keeps its readable colour apart from the ink", () => {
    // a dark button with a pale label whose hover is the label's colour at 20 %; in dark the
    // button turns mid-light and the label dark, while the pale tint stays: the export must
    // not give the tint the ink's dark colour
    const moyou: ColorScheme = {
      light: { ground: '#e07a5f', surface: '#f3efe7', text: '#0f1a2a', muted: '#33507a', primary: '#0f1a2a', accent: '#0f1a2a', accent2: '#0f1a2a', line: '#0f1a2a' },
      dark: { ground: '#24100b', surface: '#331e18', text: '#e5ecf5', muted: '#acb8cb', primary: '#7e8ca1', accent: '#7e8ca1', accent2: '#7e8ca1', line: '#45312b' },
    }
    const doc = sample()
    const button = createShape({ id: 'button', fill: '#0f1a2a', x: 20, y: 20, width: 160, height: 48 })
    const label = createText({ id: 'label', text: 'Book', color: '#f3efe7', fontSize: 16, x: 30, y: 30, width: 140, height: 28 })
    label.animations = [{ effect: 'hover-fill', trigger: 'hover', duration: 160, delay: 0, order: 0, params: { color: '#f3efe733' } }] as TextElement['animations']
    doc.pages[0]!.background = '#e07a5f'
    doc.pages[0]!.elements = [button, label]
    const shown = hoverReadable(doc.pages[0]!)
    expect((shown.elements[1] as TextElement).animations![0]!.params!.color).toBe('#f3efe733')
    const dark = pageInScheme(shown, moyou, 'dark')
    const own = schemePairs(shown, dark).get('label')!
    const ink = (dark.elements[1] as TextElement).color.toLowerCase()
    const hover = ((dark.elements[1] as TextElement).animations![0]!.params!.color as string).slice(0, 7).toLowerCase()
    expect(own.text.get('#f3efe7')).toBe(ink)
    expect(own.fill.get('#f3efe7')).toBe(hover)
  })

  it('an opaque hover fill on a picture and an active nav chip read too', () => {
    const doc = sample()
    const photo = createImage({ id: 'photo', src: 'data:image/png;base64,AAAA', x: 0, y: 0, width: 400, height: 300 })
    const link = createText({ id: 'link', text: 'Read', color: '#ffffff', fontSize: 16, x: 20, y: 20, width: 100, height: 30 })
    link.animations = [{ effect: 'hover-fill', trigger: 'hover', duration: 160, delay: 0, order: 0, params: { color: '#7fd3f5' } }] as TextElement['animations']
    doc.pages[0]!.elements = [photo, link]
    const fill = (hoverReadable(doc.pages[0]!).elements[1] as TextElement).animations![0]!.params!.color as string
    expect(contrastRatio('#ffffff', fill)).toBeGreaterThanOrEqual(4.5)
    // the active link's glyphs lie on its chip: in the other set they read on it
    const nav = createText({ id: 'nav', text: 'Visit', color: '#111111', fontSize: 16, x: 500, y: 20, width: 100, height: 30 })
    nav.navState = { style: 'pill', active: true, color: '#c9a24a' }
    doc.pages[0]!.elements = [nav]
    const gold: ColorScheme = { light: { ...scheme.light, accent: '#c9a24a' }, dark: { ...scheme.dark, accent: '#c9a24a' } }
    const dark = pageInScheme(doc.pages[0]!, gold, 'dark').elements[0] as TextElement
    expect(contrastRatio(navInk(dark)!, '#c9a24a')).toBeGreaterThanOrEqual(4.5)
  })

  it('a nav chip is a fill that carries its text: a fill role pairs it and the text keeps its contrast', () => {
    // the chip's colour is also an ink role (muted): as a fill it takes the fill role's pair
    // (primary), not the ink's, and the link's ink is the text's pair (g30864)
    const red: ColorScheme = {
      light: { ...scheme.light, text: '#1c1c1c', muted: '#c8372d', primary: '#c8372d', accent: '#c8372d' },
      dark: { ...scheme.dark, text: '#ebebeb', muted: '#cab1ad', primary: '#ec594b', accent: '#ec594b' },
    }
    const doc = sample()
    const nav = (id: string, active: boolean) => {
      const t = createText({ id, text: 'Visit', color: '#1c1c1c', fontSize: 16, x: 20, y: 20, width: 100, height: 30 })
      t.navState = { style: 'invert', ...(active ? { active } : {}), color: '#c8372d' }
      return t
    }
    doc.pages[0]!.elements = [nav('here', true), nav('there', false)]
    const [here, there] = pageInScheme(doc.pages[0]!, red, 'dark').elements as TextElement[]
    for (const t of [here!, there!]) {
      expect(t.navState!.color).toBe('#ec594b')
      expect(t.color).toBe('#ebebeb')
    }
    // the glyphs as drawn on the chip read in both sets
    const shown = doc.pages[0]!.elements[0] as TextElement
    expect(contrastRatio(navInk(shown)!, '#c8372d')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(navInk(here!)!, '#ec594b')).toBeGreaterThanOrEqual(4.5)
    // written out as the chip's fill pair and the ink's text pair
    doc.colorScheme = red
    const map = schemeColourMap(doc)[doc.pages[0]!.id]!
    // the glyphs' colour as drawn (white on the dark red) pairs with theirs in the other set
    expect(map.here).toEqual({
      text: { '#1c1c1c': '#ebebeb', [navInk(shown)!]: navInk(here!)! },
      fill: { '#c8372d': '#ec594b' },
    })
    expect(map.there).toEqual({ text: { '#1c1c1c': '#ebebeb' }, fill: { '#c8372d': '#ec594b' } })
  })
})
