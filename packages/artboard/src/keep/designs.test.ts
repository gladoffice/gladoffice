// SPDX-License-Identifier: Apache-2.0
// Keeping content in designs, websites and apps (docs/spec/template-semantics.md,
// Keeping content): the same filling as in a deck.
import { describe, expect, it } from 'vitest'
import { halfEmMeasurer, posterTemplate, siteTemplate, textsOf } from '../agent/test-deck'
import type { SectionKind } from '../roles'
import type { CanvasElement, ImageElement, Page } from '../types'
import { createImage, createShape, createText } from '../utils/factory'
import { sampleId } from '../utils/sample'
import { keepContent } from './apply'
import { pageContent, type ContentItem } from './content'
import { assign } from './assign'
import type { Slot } from './infer'

const poster = posterTemplate('poster', 'Poster', '#aa3300')
const site = siteTemplate('site', 'Site', '#0b6e4f')
const textOf = (p: Page) => textsOf(p).map((t) => t.text)
/** the poster template's button behind its cta */
const isButton = (e: CanvasElement) => e.type === 'shape' && e.width === 420 && e.height === 80
const page = (elements: Page['elements'], extra: Partial<Page> = {}): Page => ({
  id: `p${Math.random().toString(36).slice(2, 8)}`,
  background: '#ffffff',
  elements,
  ...extra,
})

/** a poster made by hand: no roles */
function handmadePoster(): { width: number; height: number; pages: Page[] } {
  return {
    width: 1080,
    height: 1350,
    pages: [
      page([
        createText({ text: 'Jazz night', x: 60, y: 60, width: 900, height: 120, fontSize: 100 }),
        createText({
          text: 'An evening of standards with the Harbour Trio, doors at seven, bar open late.',
          x: 60,
          y: 900,
          width: 900,
          height: 120,
          fontSize: 30,
        }),
        createImage({ src: 'data:image/png;base64,AAAA', x: 60, y: 300, width: 900, height: 500 }),
      ]),
    ],
  }
}

describe('keeping content in designs, websites and apps', () => {
  it('a design keeps its animations set by hand and its picture zoom in a design template', () => {
    const source = handmadePoster()
    const [title, , photo] = source.pages[0]!.elements
    title!.animation = { effect: 'fly-up', duration: 600, delay: 0, trigger: 'auto', order: 1 }
    title!.custom = ['animation']
    Object.assign(photo!, { cropScale: 2, recolor: { kind: 'grayscale' }, custom: ['recolor'] })
    const result = keepContent(source, poster, { measurer: halfEmMeasurer, spill: true })
    const p = result.pages[0]!
    expect(textsOf(p)[0]!.animation).toEqual(title!.animation)
    const frame = p.elements.find((e): e is ImageElement => e.type === 'image' && !!e.src)!
    expect(frame.src).toBe('data:image/png;base64,AAAA')
    expect([frame.cropScale, frame.recolor]).toEqual([2, { kind: 'grayscale' }])
  })

  it('a design keeps its content in a design template', () => {
    const source = handmadePoster()
    const result = keepContent(source, poster, { measurer: halfEmMeasurer, spill: true })
    expect(result.pages).toHaveLength(1)
    const [p] = result.pages
    expect(p!.id).toBe(source.pages[0]!.id)
    expect(p!.background).toBe('#fdf6e3')
    // the user's text in the template's slots and style; no sample text survives
    expect(textOf(p!)).toEqual([
      'Jazz night',
      'An evening of standards with the Harbour Trio, doors at seven, bar open late.',
    ])
    const title = textsOf(p!)[0]!
    expect([title.fontFamily, title.color, title.y]).toEqual(['Fraunces', '#aa3300', 640])
    // the picture fills the template's frame; the decoration stays
    const img = p!.elements.find((e): e is ImageElement => e.type === 'image')!
    expect(img.src).toBe('data:image/png;base64,AAAA')
    expect([img.width, img.height]).toEqual([1080, 500])
    expect(p!.elements.some((e) => e.type === 'shape')).toBe(true)
    expect(result).toMatchObject({ moved: 0, placed: 0, added: 0 })
    // the button without a text goes with it; the page's own decoration stays
    expect(p!.elements.some((e) => isButton(e))).toBe(false)
    expect(p!.elements.some((e) => e.type === 'shape' && e.height === 30)).toBe(true)
  })

  it('a button keeps its backing when its text is filled', () => {
    const source = handmadePoster()
    source.pages[0]!.elements.push(
      createText({ role: 'cta', text: 'Get tickets', x: 60, y: 1200, width: 300, height: 50 }),
    )
    const [p] = keepContent(source, poster, { spill: true }).pages
    expect(p!.elements.some((e) => isButton(e))).toBe(true)
    // a deck keeps the template's shapes as they are
    const deck = keepContent(handmadePoster(), poster).pages[0]!
    expect(deck.elements.some((e) => isButton(e))).toBe(true)
  })

  it('a website page takes the template page with its own role', () => {
    const source = {
      width: 1440,
      height: 900,
      pages: [
        page([createText({ role: 'title', text: 'Write to us' })], {
          role: 'contact',
          height: 1200,
        }),
        page([createText({ role: 'title', text: 'Bright Bakery' })], {
          role: 'home',
          height: 3000,
        }),
      ],
    }
    const result = keepContent(source, site, { spill: true })
    expect(result.chosen).toEqual([2, 0])
    // a long page takes the template page's height
    expect(result.pages.map((p) => p.height)).toEqual([1600, 2000])
    expect(textOf(result.pages[1]!)[0]).toBe('Bright Bakery')
  })

  it('text with no slot in a design goes to a new page', () => {
    const source = handmadePoster()
    const extra = Array.from({ length: 12 }, (_, i) =>
      createText({
        text: `Extra paragraph ${i + 1} that the poster template has no other slot for at all.`,
        x: 60,
        y: 100 + i * 80,
        width: 900,
        height: 60,
        fontSize: 30,
      }),
    )
    source.pages[0]!.elements.push(...extra)
    const result = keepContent(source, poster, { measurer: halfEmMeasurer, spill: true })
    expect(result.pages).toHaveLength(2)
    expect(result).toMatchObject({ added: 1, moved: 0 })
    const [first, more] = result.pages
    expect(first!.notes).toBeUndefined()
    // the new page: the template's background, each text a box of its own in its body style
    expect(more!.id.startsWith(`${first!.id}_rest_`)).toBe(true)
    expect(more!.background).toBe('#fdf6e3')
    expect(more!.height).toBeUndefined()
    const all = [...textOf(first!), ...textOf(more!)]
    expect(all.sort()).toEqual(textOf(source.pages[0]!).sort())
    const [box] = textsOf(more!)
    expect([box!.fontFamily, box!.color]).toEqual(['Source Sans 3', '#333333'])
    expect([box!.x, box!.y].map(Math.round)).toEqual([65, 65])
    expect(box!.y + box!.height).toBeLessThanOrEqual(1350)
  })

  const paragraphs = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      createText({
        role: 'body',
        text: `Paragraph ${i + 1}: the bakery opens at seven and sells rye, spelt and sourdough loaves.`,
        y: 100 + i * 10,
      }),
    )
  const sitePage = (n: number) => ({
    width: 1440,
    height: 900,
    pages: [
      page([createText({ role: 'title', text: 'Bakery' }), ...paragraphs(n)], { role: 'contact' }),
    ],
  })

  it('a fixed page shrinks the text with no slot', () => {
    const design = keepContent(
      {
        width: 1080,
        height: 1350,
        pages: [page([createText({ role: 'title', text: 'Bakery' }), ...paragraphs(80)])],
      },
      poster,
      { measurer: halfEmMeasurer, spill: true },
    )
    expect(design.pages).toHaveLength(2)
    expect(design.pages[1]!.height).toBeUndefined()
    const left = textsOf(design.pages[1]!)
    expect(textsOf(design.pages[0]!).length + left.length).toBe(81)
    const full = textsOf(poster.pages[0]!).find((t) => t.role === 'body')!.fontSize
    for (const el of left) {
      expect(el.fontSize).toBeLessThan(full)
      expect(el.x + el.width).toBeLessThanOrEqual(1080)
      expect(el.y + el.height).toBeLessThanOrEqual(1350)
    }
  })

  it('a website page grows to hold the text with no slot', () => {
    const result = keepContent(sitePage(80), site, { measurer: halfEmMeasurer, spill: true })
    expect(result.pages).toHaveLength(2)
    const more = result.pages[1]!
    const last = textsOf(more).at(-1)!
    expect(last.autofit).not.toBe('shrink')
    expect(more.height).toBeGreaterThan(1600)
    expect(more.height).toBeGreaterThanOrEqual(last.y + last.height)
    // write_content: a little text makes no page of its own: it is reported and in the notes
    const written = { measurer: halfEmMeasurer, spill: true, reflow: true }
    const short = keepContent(sitePage(2), site, written)
    expect(short.pages).toHaveLength(1)
    expect(short.unplaced).toMatchObject([{ to: 'notes' }])
    expect(short.pages[0]!.notes).toContain(short.unplaced[0]!.texts[0])
  })

  it("what was in a website band goes to the template's band of the same kind", () => {
    const band = (section: SectionKind, y: number, heading: string, body: string) =>
      ({
        id: `${section}-${heading}`,
        type: 'group',
        role: 'section',
        section,
        x: 0,
        y,
        width: 1440,
        height: 600,
        rotation: 0,
        opacity: 1,
        children: [
          createText({ role: 'heading', text: heading, x: 80, y: 40, width: 900, fontSize: 48 }),
          createText({ role: 'body', text: body, x: 80, y: 200, width: 900, height: 200 }),
        ],
      }) as CanvasElement
    const web = (...bands: CanvasElement[]) => ({
      width: 1440,
      height: 900,
      pages: [page(bands, { role: 'home', height: 600 * bands.length })],
    })
    const mine = web(
      band('pricing', 0, 'What it costs', 'Forty a month'),
      band('gallery', 600, 'Our oven', 'Built in 1912'),
      band('contact', 1200, 'Find us', 'Harbour Road 4'),
    )
    const template = web(
      band('contact', 0, 'Contact sample', 'Street sample'),
      band('faq', 600, 'Faq sample', 'Answer sample'),
      band('pricing', 1200, 'Price sample', 'Sum sample'),
    )
    const result = keepContent(mine, template, { measurer: halfEmMeasurer, spill: true })
    const bands = result.pages[0]!.elements.flatMap((el) =>
      el.type === 'group'
        ? [[el.section, el.children.flatMap((c) => (c.type === 'text' ? [c.text] : []))]]
        : [],
    )
    expect(bands).toEqual([
      ['contact', ['Find us', 'Harbour Road 4']],
      ['faq', ['Our oven', 'Built in 1912']],
      ['pricing', ['What it costs', 'Forty a month']],
    ])
  })

  it('a band of the same kind takes only the roles it has, in cards or not', () => {
    const box = (x: number) => ({ x, y: 0, width: 300, height: 300 })
    const text = (role: ContentItem['role'], words: string, card = box(0)) =>
      ({ kind: 'text', role, section: 'pricing', card, box: card, text: words }) as ContentItem
    const slot = (role: Slot['role'], section: SectionKind, card?: Slot['card']) =>
      ({ role, section, box: card ?? box(0), el: createText({ text: role }), card }) as Slot
    const placed = (items: ContentItem[], slots: Slot[]) =>
      assign(items, slots).pairs.map(([i, s]) => [(i as { text: string }).text, slots.indexOf(s)])
    const items = [text('heading', 'Pro'), text('price', '$40'), text('body', 'Unlimited seats')]
    for (const item of items) Object.assign(item, { card: items[0]!.box })
    const card = box(400)
    // the price has no slot there: it never takes the description's
    expect(
      placed(items, [slot('heading', 'pricing', card), slot('body', 'pricing', card)]),
    ).toEqual([
      ['Pro', 0],
      ['Unlimited seats', 1],
    ])
    // another band's cards do not close this band's loose heading
    expect(
      placed(items.slice(0, 1), [slot('heading', 'team', card), slot('heading', 'pricing')]),
    ).toEqual([['Pro', 1]])
  })

  it("a write-in line stays the template's design", () => {
    const template = structuredClone(poster)
    const line = '______________________'
    template.pages[0]!.elements.push(
      createText({ role: 'blank', text: line, x: 60, y: 1250, width: 900, height: 40 }),
    )
    const source = handmadePoster()
    const blank = createText({ role: 'blank', text: '____', x: 60, y: 1200, width: 300 })
    source.pages[0]!.elements.push(
      createText({ role: 'title', text: 'Jazz night', x: 60, y: 60, fontSize: 100 }),
      { ...blank, id: sampleId(blank) },
    )
    source.pages[0]!.elements.splice(0, 1)
    const result = keepContent(source, template, { measurer: halfEmMeasurer, spill: true })
    expect(result.added).toBe(0)
    const texts = result.pages.flatMap((p) => textOf(p))
    expect(texts).toContain(line)
    expect(texts).not.toContain('____')
  })

  it('a text box added to a page with roles is kept', () => {
    const p = page([
      createText({ role: 'title', text: 'Jazz night', fontSize: 90 }),
      createText({ text: 'Tickets at the door', x: 100, y: 600, fontSize: 30 }),
      createText({ text: '02', x: 900, y: 600, fontSize: 30 }),
      createText({ text: '&', x: 900, y: 800, fontSize: 30 }),
      createShape(),
    ])
    const content = pageContent(p, { width: 1080, height: 1350 }, 0, 1)
    expect(content.items.map((i) => (i.kind === 'text' ? [i.role, i.text] : [i.kind]))).toEqual([
      ['title', 'Jazz night'],
      ['label', 'Tickets at the door'],
      ['label', '02'],
      ['label', '&'],
    ])
    expect(content.things.map((el) => el.type)).toEqual(['shape'])
    // with room on the page they stay there, at their place, in the template's style
    const deck = keepContent(
      { width: 1080, height: 1350, pages: [p] },
      { width: 1080, height: 1350, pages: [page([createText({ role: 'title', text: 'T' })])] },
    )
    expect(deck.pages).toHaveLength(1)
    expect(deck.pages[0]!.notes).toBeUndefined()
    const door = textsOf(deck.pages[0]!).find((t) => t.text === 'Tickets at the door')!
    expect([door.x, door.y].map(Math.round)).toEqual([100, 600])
    expect(textOf(deck.pages[0]!).sort()).toEqual(textOf(p).sort())
  })
})
