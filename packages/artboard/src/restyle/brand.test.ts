// SPDX-License-Identifier: Apache-2.0
// A brand kit (docs/spec/stylepick.md 8.1, A brand kit): colours read from a logo's pixels, the
// DESIGN.md made of them, and the logo in the design's own places.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, ImageElement, TextElement } from '../types'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import { editor, findElement } from '../store/editorStore.svelte'
import { brandMarkdown, placeBrand, readLogo, type LogoPixels } from './brand'
import { fakeDesignService } from './test-engine'

const SRC = 'data:image/png;base64,AAAA'

/** bands of colour, `[r, g, b, a, rows]`, 40 px wide */
function bands(...rows: [number, number, number, number, number][]): LogoPixels {
  const data = rows.flatMap(([r, g, b, a, n]) =>
    Array.from({ length: 40 * n }, () => [r, g, b, a]).flat(),
  )
  return { w: 40, h: data.length / 160, data: new Uint8ClampedArray(data) }
}

const RED_BLUE = readLogo(
  bands([0, 0, 0, 0, 10], [200, 30, 40, 255, 6], [20, 60, 160, 255, 3], [255, 255, 255, 255, 1]),
)

function deck(): ArtboardDocument {
  const doc = createDocument({ width: 1000, height: 500 })
  const brand = (id: string, text: string, x = 20) =>
    createText({ id, role: 'brand', text, x, y: 10, width: 300, height: 30, fontSize: 20 })
  doc.pages = [createPage('#ffffff'), createPage('#ffffff'), createPage('#c81e28')]
  doc.pages[0]!.elements = [brand('a', 'Old Name'), brand('b', 'Report 2026', 600)]
  doc.pages[1]!.elements = [
    createShape({ id: 'mark', role: 'logo', x: 800, y: 400, width: 100, height: 60 }),
    brand('c', 'Old Name'),
  ]
  doc.pages[2]!.elements = [brand('d', 'Old Name')]
  return doc
}

describe('A brand kit', () => {
  it('reads the colours of a logo, the largest first, without greys and clear pixels', () => {
    expect(RED_BLUE.colours).toEqual(['#c81e28', '#143ca0'])
    expect(RED_BLUE.inks.map((i) => i.hex)).toEqual(['#c81e28', '#143ca0', '#ffffff'])
    expect(RED_BLUE.inks[0]!.share).toBe(0.6)
    expect(RED_BLUE.clear).toBe(true)
    expect(RED_BLUE.aspect).toBe(2)
    // a blended edge is not a colour of its own
    const edge = readLogo(bands([200, 30, 40, 255, 98], [90, 200, 80, 255, 2]))
    expect(edge.colours).toEqual(['#c81e28'])
  })

  it('becomes a DESIGN.md with the exact colours and the fonts given', () => {
    const md = brandMarkdown({ name: 'Acme\nLtd', headingFont: 'Lora' }, RED_BLUE)
    expect(md).toMatch(/^# Acme Ltd\n/)
    expect(md).toContain('--color-primary: #c81e28;')
    expect(md).toContain('--color-secondary: #143ca0;')
    expect(md).toContain('--font-heading: "Lora";')
    expect(md).not.toContain('--font-body')
    // a black logo gives a black design
    expect(brandMarkdown({}, readLogo(bands([0, 0, 0, 255, 4])))).toContain('primary: #1a1a1a')
  })

  it('puts the logo in the logos, else in place of the brand name, whole and in place', () => {
    const doc = deck()
    const done = placeBrand(doc, { src: SRC, name: 'Acme' }, RED_BLUE)
    // most of the red logo would be lost on the red page: the name goes there
    expect(done).toEqual({ logos: 2, names: 2, unreadable: 1 })
    const [first, second, third] = doc.pages.map((p) => p.elements)
    expect(first![0]).toMatchObject({ type: 'image', id: 'a', role: 'logo', src: SRC, alt: 'Acme' })
    // 20 px text: 32 px tall, at the left as the text was, centred on its line
    expect(first![0]).toMatchObject({ x: 20, y: 9, width: 64, height: 32 })
    expect((first![1] as TextElement).text).toBe('Report 2026')
    expect(second![0]).toMatchObject({ type: 'image', x: 800, y: 405, width: 100, height: 50 })
    expect((second![1] as TextElement).text).toBe('Acme')
    expect(third![0]).toMatchObject({ type: 'text', text: 'Acme' })
    // a logo with a ground of its own shows everywhere
    expect(placeBrand(deck(), { src: SRC }, { ...RED_BLUE, clear: false }).logos).toBe(3)
  })

  it('takes a mark of several pieces and the name beside it as one place', () => {
    const mark = () => {
      const doc = createDocument({ width: 1000, height: 500 })
      const part = (id: string, x: number, size: number) =>
        createShape({ id, role: 'logo', x, y: 10, width: size, height: size })
      const name = createText({ id: 'n', role: 'brand', text: 'Old', x: 60, y: 10, width: 200 })
      name.height = 40
      doc.pages[0]!.elements = [part('small', 15, 10), part('big', 10, 40), name]
      return doc
    }
    // a wide logo writes the name itself
    const wide = mark()
    expect(placeBrand(wide, { src: SRC }, RED_BLUE)).toMatchObject({ logos: 1, names: 0 })
    expect(wide.pages[0]!.elements).toMatchObject([
      { id: 'big', type: 'image', x: 10, y: 10, width: 80, height: 40 },
    ])
    // two marks joined by a third piece, and a name with a link
    const joined = mark()
    const [part] = joined.pages[0]!.elements
    joined.pages[0]!.elements = [
      { ...part!, id: 'l', x: 0, width: 40, height: 40, layout: { width: 'fill' } },
      { ...part!, id: 'r', x: 50, width: 40, height: 40 },
      { ...part!, id: 'm', x: 30, width: 30, height: 30 },
    ]
    placeBrand(joined, { src: SRC }, RED_BLUE)
    expect(joined.pages[0]!.elements.map((el) => el.id)).toEqual(['l', 'r'])
    expect(joined.pages[0]!.elements[0]!.layout).toEqual({})
    const linked = mark()
    linked.pages[0]!.elements[2]!.link = { page: 'home' }
    placeBrand(linked, { src: SRC }, RED_BLUE)
    expect(linked.pages[0]!.elements[0]!.link).toEqual({ page: 'home' })
    // a square one stands beside it
    const square = mark()
    placeBrand(square, { src: SRC, name: 'Acme' }, { ...RED_BLUE, aspect: 1 })
    expect(square.pages[0]!.elements).toMatchObject([
      { id: 'big', width: 40, height: 40 },
      { id: 'n', text: 'Acme' },
    ])
  })

  it('finds a logo inside a group and keeps its link', () => {
    const doc = createDocument({ width: 1000, height: 500 })
    const logo = createImage({ id: 'l', role: 'logo', width: 80, height: 40, link: { page: 'p' } })
    doc.pages[0]!.elements = [
      { ...createShape({ id: 'g', width: 200, height: 100 }), type: 'group', children: [logo] },
    ] as never
    expect(placeBrand(doc, { src: SRC }, RED_BLUE).logos).toBe(1)
    expect(findElement(doc.pages[0]!, 'l')).toMatchObject({ src: SRC, link: { page: 'p' } })
  })

  it('is one undo step in the editor', async () => {
    editor.loadDoc(deck())
    editor.setDesignService(fakeDesignService(), {
      loadFonts: async () => {},
      measurer: async () => undefined,
      pixels: async () => bands([200, 30, 40, 255, 20]),
    })
    const before = editor.doc
    const steps = editor.past.length
    const report = await editor.importDesignMd({ src: SRC })
    expect(report?.brand).toEqual({ logos: 3, names: 0, unreadable: 0 })
    expect(editor.past.length).toBe(steps + 1)
    expect(editor.doc.design).toMatchObject({
      items: { colour: 'brand:c' },
      imported: { colour: { id: 'brand:c' } },
    })
    expect((findElement(editor.doc.pages[0]!, 'a') as ImageElement).src).toBe(SRC)
    editor.undo()
    expect(editor.doc).toBe(before)
  })
})
