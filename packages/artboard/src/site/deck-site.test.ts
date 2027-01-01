// SPDX-License-Identifier: Apache-2.0
// A deck as a website (docs/spec/conversions.md, 14).
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, GroupElement, Page, TextElement } from '../types'
import { contrastRatio } from '../utils/color'
import {
  createDocument,
  createGroup,
  createImage,
  createPage,
  createShape,
  createText,
} from '../utils/factory'
import { createTable } from '../utils/table'
import { deckSite } from './deck-site'

const SRC = 'data:image/png;base64,AAAA'
const say = (text: string, y: number, extra: Partial<TextElement> = {}) => ({
  ...createText({ text, x: 100, y, width: 800, height: 60, fontSize: 28 }),
  ...extra,
})
const title = (text: string) => say(text, 90, { role: 'title', fontSize: 72, height: 90 })
const slide = (elements: CanvasElement[], extra: Partial<Page> = {}): Page => ({
  ...createPage('#ffffff'),
  elements,
  ...extra,
})
const deck = (...pages: Page[]): ArtboardDocument => ({
  ...createDocument({ name: 'Talk', width: 1920, height: 1080 }),
  kind: 'deck',
  pages,
})
const cover = slide([title('Harbour')])

const all = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? all(el.children) : [])])
const texts = (site: ArtboardDocument) =>
  all(site.pages[0]!.elements).filter((el): el is TextElement => el.type === 'text')
const said = (site: ArtboardDocument) => texts(site).map((el) => el.text)
const sections = (site: ArtboardDocument) => site.pages[0]!.elements as GroupElement[]
const holding = (site: ArtboardDocument, text: string) =>
  all(site.pages[0]!.elements).filter(
    (el): el is GroupElement =>
      el.type === 'group' && el.children.some((c) => c.type === 'text' && c.text === text),
  )[0]!

describe('a deck as a website', () => {
  it('is one page with a section a slide and links from the slide titles', () => {
    const site = deckSite(
      deck(cover, slide([title('Why'), say('Rain', 300)]), slide([title('Who')])),
    )
    expect(site).toMatchObject({ kind: 'site', width: 1440 })
    expect(site.pages).toHaveLength(1)
    const [nav, hero, why, who] = sections(site)
    expect([nav!.section, hero!.section]).toEqual(['nav', 'hero'])
    const links = all([nav!]).flatMap((el) => (el.link ? [el.link] : []))
    expect(links).toEqual([
      { page: site.pages[0]!.id, element: why!.id },
      { page: site.pages[0]!.id, element: who!.id },
    ])
  })

  it('a large number near the edge is content, not the page number', () => {
    const big = say('12', 100, { x: 1170, fontSize: 258, height: 310 })
    expect(said(deckSite(deck(cover, slide([title('Room'), big]))))).toContain('12')
  })

  it('what only looks like furniture stays: a status said on every slide, a title in signs, a share', () => {
    const city = (name: string) => slide([title(name), say('Pending approval', 500)])
    const site = deckSite(
      deck(
        cover,
        ...['Paris', 'Oslo', 'Rome'].map(city),
        slide([say('第1章', 60), say('90%', 40)]),
      ),
    )
    expect(said(site).filter((t) => t === 'Pending approval')).toHaveLength(3)
    expect(said(site)).toEqual(expect.arrayContaining(['第1章', '90%']))
  })

  it('a picture under its caption stays, and nothing is said twice', () => {
    const photo = createImage({ src: SRC, x: 100, y: 300, width: 800, height: 500 })
    const captioned = deckSite(deck(cover, slide([title('Quay'), photo, say('At dawn', 700)])))
    expect(all(captioned.pages[0]!.elements).filter((el) => el.type === 'image')).toHaveLength(1)
    // the caption's box reaches into one picture of several
    const at = (x: number, y: number) => createImage({ src: SRC, x, y, width: 460, height: 260 })
    const label = (text: string, x: number, y: number) =>
      say(text, y, { x, width: 460, height: 58 })
    const grid = [
      { ...at(115, 216), width: 260, height: 288 },
      label('Ellipse', 115, 497),
      at(705, 216),
      label('Oval', 705, 497),
      at(115, 590),
      label('Star', 115, 871),
      at(705, 590),
      label('Heart', 705, 871),
    ]
    const four = deckSite(deck(cover, slide([title('Shapes'), ...grid])))
    expect(all(four.pages[0]!.elements).filter((el) => el.type === 'image')).toHaveLength(4)
    const about = (name: string, x: number) =>
      createGroup({
        x,
        y: 200,
        width: 700,
        height: 300,
        children: [say(name, 0, { fontSize: 60 }), say(`About ${name}`, 120)],
      })
    const pair = said(deckSite(deck(cover, slide([about('Paris', 100), about('London', 900)]))))
    for (const text of ['Paris', 'About Paris', 'London', 'About London'])
      expect(pair.filter((t) => t === text)).toHaveLength(1)
  })

  it('a card stays under its words and the picture that stands over its edge', () => {
    const card = createShape({ x: 200, y: 400, width: 600, height: 400, fill: '#ddeeff' })
    card.link = { url: 'https://example.com/ana' }
    const portrait = createImage({ src: SRC, x: 400, y: 300, width: 200, height: 200 })
    const words = say('Ana Silva, head of design', 600, { x: 260, width: 480 })
    const site = deckSite(deck(cover, slide([title('Team'), card, portrait, words])))
    const holder = holding(site, words.text)
    expect(holder.children.find((el) => el.type === 'shape')).toMatchObject({
      fill: '#ddeeff',
      link: card.link,
    })
    expect(all(site.pages[0]!.elements).filter((el) => el.type === 'image')).toHaveLength(1)
    // a portrait that reaches a little into the card beside its own
    const at = (x: number) => createShape({ x, y: 400, width: 600, height: 400, fill: '#ddeeff' })
    const face = createImage({ src: SRC, x: 680, y: 420, width: 200, height: 200 })
    const ana = say('Ana Silva, head of design', 660, { x: 140, width: 500 })
    const ben = say('Ben Okafor, engineer', 660, { x: 760, width: 500 })
    const staff = deckSite(deck(cover, slide([title('Team'), at(100), at(720), face, ana, ben])))
    const pictures = (text: string) =>
      all([holding(staff, text)]).filter((el) => el.type === 'image')
    expect([pictures(ana.text).length, pictures(ben.text).length]).toEqual([0, 1])
  })

  it('each line of an agenda leads to its section', () => {
    const [why, who] = [slide([title('Why')]), slide([title('Who')])]
    const lines = [why, who].map((p, i) => ({
      runs: [{ text: `Part ${i}`, href: `page:${p!.id}` }],
    }))
    const agenda = say('Part 0\nPart 1', 400, { paragraphs: lines } as Partial<TextElement>)
    const site = deckSite(deck(cover, slide([title('Agenda'), agenda]), why!, who!))
    const page = site.pages[0]!.id
    const targets = sections(site).slice(-2)
    expect(
      texts(site)
        .filter((el) => el.text.startsWith('Part'))
        .map((el) => el.link),
    ).toEqual(targets.map(({ id }) => ({ page, element: id })))
  })

  it('words linked to one slide lead to its section', () => {
    const who = slide([title('Who')])
    const text = say('See details', 400, {
      paragraphs: [{ runs: [{ text: 'See ' }, { text: 'details', href: `page:${who.id}` }] }],
    } as Partial<TextElement>)
    const site = deckSite(deck(cover, slide([title('Why'), text]), who))
    const linked = texts(site).find((el) => el.text === 'See details')!
    expect(linked.link).toEqual({ page: site.pages[0]!.id, element: sections(site).at(-1)!.id })
    expect(JSON.stringify(linked.paragraphs)).not.toContain('page:')
    const both = say('Why, who', 400, {
      paragraphs: [
        {
          runs: [
            { text: 'Why', href: 'show:first', underline: true },
            { text: ', who', href: `page:${who.id}` },
          ],
        },
      ],
    } as Partial<TextElement>)
    const plain = texts(deckSite(deck(cover, slide([title('Why'), both]), who))).find(
      (el) => el.text === 'Why, who',
    )!
    expect(plain.link).toBeUndefined()
    expect(JSON.stringify(plain.paragraphs)).not.toMatch(/href|underline/)
  })

  it('leaves out hidden slides, page numbers, running footers and decoration', () => {
    const foot = () => [say('Acme 2026', 1010), say('03', 1010, { x: 1700, width: 60 })]
    const site = deckSite(
      deck(
        cover,
        ...['One', 'Two', 'Three'].map((name) =>
          slide([
            title(name),
            say(`About ${name}`, 300),
            ...foot(),
            { ...say('***', 500), deco: 'accent' },
          ]),
        ),
        slide([title('Secret')], { hidden: true }),
      ),
    )
    expect(said(site).join()).toContain('About Two')
    expect(said(site).join()).not.toMatch(/Acme|03|\*|Secret/)
  })

  it('keeps the notes out unless asked for', () => {
    const source = deck(cover, slide([title('Why')], { notes: 'Breathe' }))
    expect(said(deckSite(source))).not.toContain('Breathe')
    expect(said(deckSite(source, true))).toContain('Breathe')
  })

  it('puts a picture beside the title in one row, a column on a phone', () => {
    const art = createImage({ src: SRC, x: 1100, y: 80, width: 700, height: 800 })
    const site = deckSite(deck(slide([title('Harbour'), say('A walk', 300), art])))
    const row = all(site.pages[0]!.elements).find(
      (el): el is GroupElement => el.type === 'group' && el.autoLayout?.direction === 'row',
    )!
    expect(row.children.map((c) => c.type)).toEqual(['group', 'image'])
    expect(all([row]).some((el) => el.type === 'text' && el.text === 'A walk')).toBe(true)
    expect(row.responsive?.phone?.autoLayout?.direction).toBe('column')
  })

  it('keeps each item of a list together, whatever stands beside it on the slide', () => {
    const item = (n: number) => [
      say(`Name ${n}`, 200 + n * 200, { width: 300 }),
      say(`What ${n} does all day`, 200 + n * 200, { x: 700, width: 900 }),
    ]
    const site = deckSite(deck(cover, slide([title('Team'), ...item(0), ...item(1), ...item(2)])))
    const order = said(site).filter((t) => /^(Name|What)/.test(t))
    expect(order.map((t) => t.replace(/\D/g, ''))).toEqual(['0', '0', '1', '1', '2', '2'])
  })

  it('reads steps above and below their line from left to right', () => {
    const step = (n: number) =>
      createGroup({
        children: [
          say(`Step ${n}`, 0, { x: 0, width: 300 }),
          say(`Do ${n}`, 70, { x: 0, width: 300 }),
        ],
        x: 100 + n * 420,
        y: n % 2 ? 700 : 300,
        width: 340,
        height: 140,
      })
    const site = deckSite(
      deck(
        cover,
        slide([
          title('Plan'),
          ...[0, 1, 2, 3].flatMap((n) => [
            step(n),
            say(`0${n}`, 550, { x: 200 + n * 420, width: 80 }),
          ]),
        ]),
      ),
    )
    expect(said(site).filter((t) => t.startsWith('Step'))).toEqual(
      [0, 1, 2, 3].map((n) => `Step ${n}`),
    )
  })

  it('numbers, headings and texts in rows are read column by column', () => {
    const at = (n: number) => ({ x: 100 + n * 600, width: 480 })
    const steps = [0, 1, 2].flatMap((n) => [
      say(`0${n}`, 330, { ...at(n), fontSize: 84 }),
      say(`Step ${n}`, 610, { ...at(n), fontSize: 48 }),
      say(`What to do in ${n}`, 820, at(n)),
    ])
    const order = said(deckSite(deck(cover, slide([title('Plan'), ...steps])))).slice(-9)
    expect(order.map((t) => t.at(-1))).toEqual([...'000111222'])
  })

  it('a link to a slide goes to its section, an address stays, a step of the show goes', () => {
    const second = slide([title('Why')])
    const site = deckSite(
      deck(
        slide([
          title('Harbour'),
          say('Go', 300, { link: { page: second.id } }),
          say('Web', 400, { link: { url: 'https://example.com' } }),
          say('End', 500, { link: { show: 'end' } }),
        ]),
        second,
      ),
    )
    const link = (text: string) => texts(site).find((el) => el.text === text)!.link
    expect(link('Go')).toEqual({ page: site.pages[0]!.id, element: sections(site)[2]!.id })
    expect(link('Web')).toEqual({ url: 'https://example.com' })
    expect(link('End')).toBeUndefined()
  })

  it('a table scrolls sideways on a phone at a size one can read', () => {
    const table = createTable({ cols: 5, x: 100, y: 300, width: 1700, height: 400 })
    const site = deckSite(deck(cover, slide([title('Sales'), table])))
    const swipe = all(site.pages[0]!.elements).find(
      (el): el is GroupElement => el.type === 'group' && !!el.responsive?.phone?.autoLayout?.swipe,
    )!
    expect(swipe.children[0]).toMatchObject({ type: 'group', scaleContent: true })
    expect(swipe.children[0]!.responsive?.phone?.layout?.minWidth).toBeGreaterThan(600)
  })

  it('a slide that goes on under the same title is one heading', () => {
    const site = deckSite(
      deck(cover, slide([title('Why'), say('a', 300)]), slide([title('Why (2)'), say('b', 300)])),
    )
    expect(said(site).filter((t) => t.startsWith('Why'))).toHaveLength(2) // the link and the heading
    expect(holding(site, 'b')).toBeDefined()
  })

  it('a bold title that nearly fills its line has the height of two', () => {
    const name = 'Harbour gardens for everyone'
    const site = deckSite(deck(slide([{ ...title(name), fontWeight: 700 }, say('A plan', 300)])))
    const head = texts(site).find((el) => el.text === name && el.fontSize > 40)!
    expect(head.height).toBeGreaterThan(2 * head.fontSize)
  })

  it('every text can be read on its ground', () => {
    const site = deckSite(
      deck(
        cover,
        slide([title('Night'), say('pale', 300, { color: '#222222' })], { background: '#101010' }),
      ),
    )
    const pale = texts(site).find((el) => el.text === 'pale')!
    expect(contrastRatio(pale.color, '#101010')).toBeGreaterThanOrEqual(4.5)
  })
})
