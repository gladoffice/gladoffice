// SPDX-License-Identifier: Apache-2.0
// Where written entries land on a template page (docs/spec/ai.md, Writing it out: An
// entry stays together, Reading order), with small templates modelled on the Alpha
// trial of 2026-12-11 (a pitch deck's figures and roadmap, a bakery's menu).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseContent, slideRoles, writeContent, type ContentSlide } from './content'
import type { CanvasElement, DocKind, GroupElement, Page, Template, TextElement } from '../types'
import { createImage, createLine, createText } from '../utils/factory'
import { H, W, halfEmMeasurer } from './test-deck'

const text = (role: TextElement['role'], x: number, y: number, w: number, h: number, size = 28) =>
  createText({ role, text: `Sample ${role}`, x, y, width: w, height: h, fontSize: size })

const group = (
  x: number,
  y: number,
  w: number,
  h: number,
  children: CanvasElement[],
  role?: GroupElement['role'],
): GroupElement => ({
  id: `g-${x}-${y}-${children.length}`,
  type: 'group',
  ...(role ? { role } : {}),
  x,
  y,
  width: w,
  height: h,
  rotation: 0,
  opacity: 1,
  children,
})

const cover = (): Page => ({
  id: 'cover',
  background: '#ffffff',
  elements: [text('title', 120, 400, 1600, 120, 96)],
})

const deck = (...pages: Page[]) => ({ width: W, height: H, pages: [cover(), ...pages] })

/** each text's words and where it sits on the page */
function placed(page: Page): { text: string; x: number; y: number; group?: GroupElement }[] {
  const out: { text: string; x: number; y: number; group?: GroupElement }[] = []
  const walk = (els: CanvasElement[], ox: number, oy: number, parent?: GroupElement) => {
    for (const el of els) {
      if (el.type === 'text')
        out.push({
          text: el.text,
          x: ox + el.x,
          y: oy + el.y,
          ...(parent ? { group: parent } : {}),
        })
      if (el.type === 'group') walk(el.children, ox + el.x, oy + el.y, el)
    }
  }
  walk(page.elements, 0, 0)
  return out
}

function write(
  pages: ContentSlide[],
  template: { width: number; height: number; pages: Page[] },
  kind: DocKind = 'deck',
) {
  const size = { width: template.width, height: template.height }
  return writeContent(pages, slideRoles(pages, {}, kind), size, template, halfEmMeasurer, kind)
}

const figures: ContentSlide = {
  role: 'stats',
  title: 'Why now',
  stats: [
    { value: '1 in 50', label: 'units claim each year' },
    { value: '7.4k EUR', label: 'average claim' },
    { value: '3.2 bn EUR', label: 'EU annual loss' },
  ],
}

describe('written entries on a template page', () => {
  const places: ContentSlide = {
    role: 'content',
    title: 'Places',
    items: ['North', 'Mill', 'Rope'].map((name) => ({
      heading: name,
      body: `What ${name} becomes`,
    })),
  }
  /** where an entry's heading and text are, on whichever page: the text may be a line of the heading */
  const entry = (pages: Page[], name: string) => {
    const found = pages.flatMap((page, at) => placed(page).map((t) => ({ ...t, at })))
    const head = found.find((t) => t.text.split('\n')[0] === name)!
    return { head, body: found.find((t) => t.text.includes(`What ${name}`))! }
  }
  const page = (...elements: CanvasElement[]): Page => ({
    id: 'p',
    background: '#ffffff',
    elements,
  })

  it("write_content never puts an entry's text above its heading, nor an entry above an earlier one", () => {
    const { pages } = write(
      [places],
      deck(
        page(
          text('title', 110, 40, 1700, 180, 62),
          text('body', 110, 240, 1700, 95),
          text('heading', 110, 345, 1270, 55, 32),
          text('heading', 110, 855, 1700, 70),
          text('caption', 110, 935, 1700, 60, 24),
        ),
      ),
    )
    let last = 0
    for (const name of ['North', 'Mill', 'Rope']) {
      const { head, body } = entry(pages, name)
      expect(body.at).toBe(head.at)
      expect(body.y).toBeGreaterThanOrEqual(head.y)
      expect(head.at * H + head.y).toBeGreaterThan(last)
      last = head.at * H + head.y
    }
  })

  it('write_content gives a card one entry, and each heading the text beside it', () => {
    const half = (x: number) =>
      group(
        x,
        240,
        800,
        600,
        [
          text('heading', 40, 40, 700, 60, 40),
          text('label', 40, 110, 700, 30, 20),
          text('body', 40, 300, 700, 200),
        ],
        'item',
      )
    const four = [...places.items!, { heading: 'East', body: 'What East becomes' }]
    const cards = write(
      [{ ...places, items: four }],
      deck(page(text('title', 120, 60, 1600, 100, 64), half(100), half(1000))),
    )
    for (const { group: g } of cards.pages.flatMap(placed))
      if (g?.role === 'item')
        expect(JSON.stringify(g.children).match(/"text":"What/g) ?? []).toHaveLength(1)
    const columns = write(
      [places],
      deck(
        page(
          text('title', 120, 60, 1600, 100, 64),
          text('heading', 120, 400, 700, 60, 40),
          text('heading', 1000, 400, 700, 60, 40),
          text('body', 1000, 480, 700, 100),
          text('body', 120, 800, 700, 100),
        ),
      ),
    )
    for (const name of ['North', 'Mill', 'Rope']) {
      const { head, body } = entry(columns.pages, name)
      expect([body.at, body.x]).toEqual([head.at, head.x])
    }
  })

  it("write_content keeps an item's text in a collection whose cards have one text", () => {
    const card = (y: number) => group(0, y, 1600, 160, [text('body', 0, 0, 1600, 120)], 'item')
    const { pages, unplaced } = write(
      [places],
      deck(
        page(
          text('title', 120, 60, 1600, 100, 64),
          group(120, 300, 1600, 560, [card(0), card(200), card(400)], 'collection'),
        ),
      ),
    )
    expect(unplaced).toEqual([])
    for (const name of ['North', 'Mill', 'Rope'])
      expect(entry(pages, name).body.text).toContain(name)
  })

  const say = (el: TextElement, words: string) => ({ ...el, text: words })
  const head = (name = 'Places') => say(text('title', 110, 40, 1700, 100, 62), name)

  it('write_content fills the prices of a right-to-left menu, whose figures have no direction', () => {
    const row = (y: number) =>
      group(
        0,
        y,
        1600,
        60,
        [
          say(text('heading', 900, 0, 700, 60), 'خبز الشعير'),
          say(text('price', 0, 0, 300, 60), '12.00'),
        ],
        'item',
      )
    const menu = page(
      head('قائمة'),
      group(120, 300, 1600, 300, [row(0), row(100), row(200)], 'collection'),
    )
    const items = ['خبز', 'كعك', 'شاي'].map((heading, i) => ({ heading, price: `${i + 4}.00` }))
    const { pages, unplaced } = write([{ role: 'content', title: 'اليوم', items }], deck(menu))
    expect(unplaced).toEqual([])
    expect(placed(pages[0]!).map((t) => t.text)).toEqual(expect.arrayContaining(['4.00', '6.00']))
  })

  it('write_content keeps two priced rows on one line on their page', () => {
    const row = (x: number) => [
      text('heading', x, 400, 550, 60, 40),
      text('price', x + 590, 400, 190, 60),
    ]
    const items = [
      { heading: 'Apple', price: '$2' },
      { heading: 'Bread', price: '$3' },
    ]
    const { pages, unplaced } = write(
      [{ role: 'content', title: 'Today', items }],
      deck(page(head(), ...row(100), ...row(920))),
    )
    expect(pages).toHaveLength(1)
    expect(unplaced).toEqual([])
  })

  it('write_content keeps the order of entries across unlike cards and touching rows', () => {
    const two = { ...places, items: places.items!.slice(0, 2) }
    const cards = write(
      [two],
      deck(
        page(
          head(),
          group(100, 300, 800, 600, [text('caption', 40, 400, 700, 100)], 'item'),
          group(
            1000,
            300,
            800,
            600,
            [text('heading', 40, 40, 700, 80), text('body', 40, 200, 700, 200)],
            'item',
          ),
        ),
      ),
    )
    const at = (name: string) => {
      const { at: on, x } = entry(cards.pages, name).head
      return on * W + x
    }
    expect(at('Mill')).toBeGreaterThan(at('North'))
    const cells = [
      [100, 300],
      [980, 300],
      [100, 410],
      [980, 410],
    ].map(([x, y]) => text('heading', x!, y!, 700, 110, 32))
    const four = [...places.items!, { heading: 'East', body: 'What East becomes' }]
    expect(write([{ ...places, items: four }], deck(page(head(), ...cells))).pages).toHaveLength(1)
  })

  it('write_content never puts a navigation label in the place of an entry', () => {
    const { pages } = write(
      [
        {
          role: 'content',
          title: 'Fruit',
          nav: ['Home', 'News', 'About'],
          items: [{ heading: 'Apple', body: 'Red and sweet' }],
        },
      ],
      deck(
        page(
          text('nav', 900, 20, 200, 40, 18),
          text('nav', 1200, 20, 200, 40, 18),
          head(),
          text('heading', 110, 300, 800, 80, 40),
          text('body', 110, 400, 800, 200),
        ),
      ),
      'site',
    )
    const words = placed(pages[0]!).map((t) => t.text)
    expect(words).toEqual(expect.arrayContaining(['Apple', 'Red and sweet']))
    expect(words).not.toContain('About')
  })

  it("write_content keeps each figure's label with its figure", () => {
    // one large figure on the left, two stacked on the right: the labels' own order
    // (right, left, right) is not the figures'
    const stats: Page = {
      id: 'stats',
      background: '#ffffff',
      role: 'stats',
      elements: [
        text('title', 100, 70, 1600, 100, 64),
        text('stat', 97, 382, 800, 220, 160),
        text('stat-label', 110, 650, 700, 40),
        text('stat', 1090, 373, 700, 120, 96),
        text('stat-label', 1097, 531, 600, 40),
        text('stat', 1090, 678, 700, 120, 96),
        text('stat-label', 1097, 829, 600, 40),
      ],
    }
    const result = write([{ role: 'title', title: 'Tidewell' }, figures], deck(stats))
    const texts = placed(result.pages[1]!)
    const at = (t: string) => texts.find((p) => p.text === t)!
    const labels = figures.stats!.map((s) => at(s.label!))
    for (const { value, label } of figures.stats!) {
      const v = at(value)
      // the template's labels sit under their figures
      const nearest = labels
        .filter((l) => l.y > v.y)
        .reduce((a, b) =>
          Math.hypot(a.x - v.x, a.y - v.y) <= Math.hypot(b.x - v.x, b.y - v.y) ? a : b,
        )
      expect(nearest.text, value).toBe(label)
    }
    expect(at('1 in 50').x).toBe(97)
  })

  it('write_content fills staggered figures and roadmap steps in reading order', () => {
    // figures stepping down and up across the page, and a rising roadmap whose steps
    // are item groups, each written in reading order as the library's templates write
    // them (Uzor's pitch deck): no row rule reads either left to right
    const stats: Page = {
      id: 'stats',
      background: '#ffffff',
      role: 'stats',
      elements: [
        text('title', 120, 100, 1600, 100, 64),
        text('stat', 120, 360, 400, 120, 72),
        text('stat-label', 120, 500, 400, 40),
        text('stat', 560, 480, 400, 120, 72),
        text('stat-label', 560, 620, 400, 40),
        text('stat', 1000, 400, 400, 120, 72),
        text('stat-label', 1000, 540, 400, 40),
      ],
    }
    const step = (x: number, y: number) =>
      group(
        x,
        y,
        400,
        250,
        [text('heading', 0, 0, 400, 60, 40), text('body', 0, 70, 400, 100)],
        'item',
      )
    const roadmap: Page = {
      id: 'roadmap',
      background: '#ffffff',
      role: 'timeline',
      elements: [
        text('title', 120, 100, 1600, 100, 64),
        step(140, 510),
        step(700, 360),
        step(1260, 210),
      ],
    }
    const pages: ContentSlide[] = [
      { role: 'title', title: 'Tidewell' },
      figures,
      {
        role: 'timeline',
        title: 'Roadmap',
        items: [
          { heading: 'Q1 2027', body: 'Valve v2' },
          { heading: 'Q3 2027', body: 'Germany launch' },
          { heading: 'Q1 2028', body: '1,000 buildings' },
        ],
      },
    ]
    const result = write(pages, deck(stats, roadmap))
    const left = (page: Page, words: string[]) =>
      placed(page)
        .filter((p) => words.includes(p.text))
        .sort((a, b) => a.x - b.x || a.y - b.y)
        .map((p) => p.text)
    expect(left(result.pages[1]!, ['1 in 50', '7.4k EUR', '3.2 bn EUR'])).toEqual([
      '1 in 50',
      '7.4k EUR',
      '3.2 bn EUR',
    ])
    expect(
      left(
        result.pages[1]!,
        figures.stats!.map((s) => s.label!),
      ),
    ).toEqual(['units claim each year', 'average claim', 'EU annual loss'])
    const steps = placed(result.pages[2]!)
    expect(left(result.pages[2]!, ['Q1 2027', 'Q3 2027', 'Q1 2028'])).toEqual([
      'Q1 2027',
      'Q3 2027',
      'Q1 2028',
    ])
    for (const [heading, body] of [
      ['Q1 2027', 'Valve v2'],
      ['Q3 2027', 'Germany launch'],
    ])
      expect(steps.find((p) => p.text === heading)!.group).toBe(
        steps.find((p) => p.text === body)!.group,
      )
  })

  it('write_content fills a card grid with small gaps row by row', () => {
    // a 2 × 2 grid of 200 px cards and a 3 × 2 pricing grid, 24 px apart: the rows stay rows
    const card = (x: number, y: number, w: number) =>
      group(
        x,
        y,
        w,
        200,
        [
          text('heading', 0, 0, w, 50, 32),
          text('price', 0, 60, w, 50),
          text('body', 0, 120, w, 60),
        ],
        'item',
      )
    const grid = (id: string, cols: number, w: number): Page => ({
      id,
      background: '#ffffff',
      role: id === 'grid' ? 'agenda' : 'comparison',
      elements: [
        text('title', 100, 80, 1600, 100, 64),
        ...[0, 1].flatMap((r) =>
          Array.from({ length: cols }, (_, c) => card(100 + c * (w + 24), 300 + r * 224, w)),
        ),
      ],
    })
    const entries = (n: number, price?: boolean) =>
      Array.from({ length: n }, (_, i) => ({
        heading: `Card ${i + 1}`,
        body: `About ${i + 1}`,
        ...(price ? { price: `$${i + 1}` } : {}),
      }))
    const pages: ContentSlide[] = [
      { role: 'title', title: 'Grids' },
      { role: 'agenda', title: 'Four', items: entries(4) },
      { role: 'comparison', title: 'Plans', items: entries(6, true) },
    ]
    const result = write(pages, deck(grid('grid', 2, 200), grid('plans', 3, 300)))
    for (const [page, n] of [
      [1, 4],
      [2, 6],
    ] as const) {
      const cards = placed(result.pages[page]!)
        .filter((p) => p.text.startsWith('Card '))
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((p) => p.text)
      expect(cards).toEqual(Array.from({ length: n }, (_, i) => `Card ${i + 1}`))
    }
  })

  it('write_content reads a grid with an empty first cell and a masonry wall row by row', () => {
    const card = (x: number, y: number, h = 200) =>
      group(
        x,
        y,
        200,
        h,
        [text('heading', 0, 0, 200, 50, 32), text('body', 0, 60, 200, 60)],
        'item',
      )
    const page = (id: string, role: Page['role'], cards: GroupElement[]): Page => ({
      id,
      background: '#ffffff',
      role,
      elements: [text('title', 100, 80, 1600, 100, 64), ...cards],
    })
    // the grid's top-left cell is empty; the wall's left card is as tall as two
    const gap = page('gap', 'agenda', [card(324, 300), card(100, 524), card(324, 524)])
    const wall = page('wall', 'comparison', [card(100, 300, 424), card(324, 300), card(324, 524)])
    const items = [1, 2, 3].map((i) => ({ heading: `Card ${i}`, body: `About ${i}` }))
    const result = write(
      [
        { role: 'title', title: 'Grids' },
        { role: 'agenda', title: 'Gap', items },
        { role: 'comparison', title: 'Wall', items },
      ],
      deck(gap, wall),
    )
    const at = (p: Page) =>
      placed(p)
        .filter((t) => t.text.startsWith('Card '))
        .map((t) => `${t.text}@${t.x},${t.y}`)
        .sort()
    expect(at(result.pages[1]!)).toEqual(['Card 1@324,300', 'Card 2@100,524', 'Card 3@324,524'])
    expect(at(result.pages[2]!)).toEqual(['Card 1@100,300', 'Card 2@324,300', 'Card 3@324,524'])
  })

  it("write_content keeps a menu item's name, description and price on one row", () => {
    const row = (y: number) =>
      group(0, y, 800, 34, [text('heading', 0, 0, 600, 34), text('price', 620, 0, 180, 34)])
    const stepCard = (x: number) =>
      group(x, 100, 300, 160, [
        text('time', 0, 0, 300, 52, 40),
        text('heading', 0, 60, 300, 36),
        text('body', 0, 110, 300, 50, 18),
      ])
    const services: Page = {
      id: 'menu',
      background: '#ffffff',
      role: 'services',
      height: 2400,
      elements: [
        group(
          0,
          0,
          1440,
          700,
          [
            text('eyebrow', 120, 200, 600, 18, 14),
            text('title', 116, 234, 860, 184, 80),
            text('body', 120, 460, 620, 56, 18),
          ],
          'section',
        ),
        group(
          0,
          760,
          1440,
          900,
          [
            group(320, 90, 800, 700, [
              text('heading', 0, 0, 800, 53, 44),
              row(130),
              createLine({ x: 0, y: 176, width: 800, height: 20 }),
              row(206),
              createLine({ x: 0, y: 252, width: 800, height: 20 }),
              row(282),
              createLine({ x: 0, y: 328, width: 800, height: 20 }),
              row(358),
            ]),
          ],
          'section',
        ),
        group(
          0,
          1720,
          1440,
          600,
          [
            text('heading', 120, 0, 900, 53, 44),
            createImage({
              src: 'data:image/png;base64,AAAA',
              x: 1300,
              y: 0,
              width: 60,
              height: 60,
            }),
            stepCard(140),
            stepCard(510),
            stepCard(880),
          ],
          'section',
        ),
      ],
    }
    const home: Page = {
      id: 'home',
      background: '#ffffff',
      role: 'home',
      elements: [text('title', 120, 300, 1200, 100, 80)],
    }
    const template = { width: 1440, height: 900, pages: [home, services] }
    const items = [
      { heading: 'Country sourdough', body: '48-hour ferment, crackling crust.', price: '£5.50' },
      { heading: 'Dark rye', body: 'Seeded, dense, keeps a week.', price: '£6.00' },
      { heading: 'Cardamom bun', body: 'Swedish style, Saturday only.', price: '£3.20' },
    ]
    const result = write(
      [
        { role: 'home', title: 'Slow bread' },
        { role: 'services', title: 'Menu', items },
      ],
      template,
      'site',
    )
    const texts = placed(result.pages[1]!)
    for (const { heading, body, price } of items) {
      const name = texts.find((p) => p.text.startsWith(heading))!
      expect(name.text).toBe(`${heading}\n${body}`)
      expect(name.group!.children.some((c) => c.type === 'text' && c.text === price)).toBe(true)
    }
    // nothing of an item went to the page's intro or the process section
    expect(texts.filter((p) => p.y < 700 || p.y >= 1720).map((p) => p.text)).toEqual(['Menu'])
    expect(result.unplaced).toEqual([])
    // the process section is left with its decoration only: reported
    expect(result.emptySections).toEqual([
      { page: 1, section: 'Sample heading', box: [0, 1720, 1440, 600] },
    ])
  })

  it('write_content never runs a price into a name: with no price slot it has no slot', () => {
    const row = (y: number) => group(0, y, 800, 34, [text('heading', 0, 0, 600, 34)])
    const services: Page = {
      id: 'menu',
      background: '#ffffff',
      role: 'services',
      elements: [text('title', 116, 100, 860, 80, 60), row(300), row(360), row(420)],
    }
    const home: Page = {
      id: 'home',
      background: '#ffffff',
      role: 'home',
      elements: [text('title', 120, 300, 1200, 100, 80)],
    }
    const items = [
      { heading: 'Dark rye', price: '£6.00' },
      { heading: 'Cardamom bun', price: '£3.20' },
    ]
    const result = write(
      [
        { role: 'home', title: 'Slow bread' },
        { role: 'services', title: 'Menu', items },
      ],
      { width: 1440, height: 900, pages: [home, services] },
      'site',
    )
    const texts = placed(result.pages[1]!).map((p) => p.text)
    expect(texts).toEqual(expect.arrayContaining(['Dark rye', 'Cardamom bun']))
    expect(result.unplaced.flatMap((u) => u.texts)).toEqual(['£6.00', '£3.20'])
  })

  it('write_content removes the divider under a menu row it leaves unused', () => {
    const row = (y: number) =>
      group(0, y, 800, 34, [text('heading', 0, 0, 600, 34), text('price', 620, 0, 180, 34)])
    const rule = (y: number) => createLine({ x: 0, y, width: 800, height: 20 })
    // a rule wider than the rows is no row's, nor an arrow down to what comes next
    const band = createLine({ x: -100, y: 520, width: 1000, height: 20 })
    const arrow = createLine({
      x: 380,
      y: 374,
      width: 40,
      height: 20,
      rotation: 90,
      endCap: 'arrow',
    })
    const services: Page = {
      id: 'menu',
      background: '#ffffff',
      role: 'services',
      elements: [
        text('title', 116, 40, 860, 80, 60),
        group(320, 120, 800, 600, [
          row(100),
          rule(146),
          row(176),
          rule(222),
          row(252),
          rule(298),
          row(328),
          arrow,
          band,
        ]),
      ],
    }
    const home: Page = {
      id: 'home',
      background: '#ffffff',
      role: 'home',
      elements: [text('title', 120, 300, 1200, 100, 80)],
    }
    const result = write(
      [
        { role: 'home', title: 'Slow bread' },
        {
          role: 'services',
          title: 'Menu',
          items: [
            { heading: 'Dark rye', price: '£6.00' },
            { heading: 'Cardamom bun', price: '£3.20' },
          ],
        },
      ],
      { width: 1440, height: 900, pages: [home, services] },
      'site',
    )
    const lines: string[] = []
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        if (el.type === 'line') lines.push(`${el.width}@${el.y}`)
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(result.pages[1]!.elements)
    expect(lines).toEqual(['800@146', '800@222', '40@374', '1000@520'])
  })
})

describe('the content format', () => {
  it('write_content ignores an unknown field and names the right one', () => {
    const r = parseContent({
      pages: [
        { role: 'team', title: 'Team', people: [{ name: 'Ana Ruiz', role: 'CEO' }] },
        { title: 'Roadmap', items: [{ title: 'Q1 2027', description: 'Valve v2', body: 'x' }] },
        { title: 'Hello', subtitel: 'x', id: 7 },
      ],
    })
    expect(r.ok).toBe(true)
    expect(r.ok && r.ignored.map(({ field, did_you_mean }) => [field, did_you_mean])).toEqual([
      ['pages[0].people[0].role', 'title'],
      ['pages[1].items[0].title', 'heading'],
      ['pages[1].items[0].description', 'body'],
      ['pages[2].subtitel', 'subtitle'],
      ['pages[2].id', undefined],
    ])
    expect(r.ok && r.ignored[0]!.message).toBe(
      'unknown field "pages[0].people[0].role" (did you mean "title"?); fields: name, title, body; ignored',
    )
  })
})

describe('buttons', () => {
  // the website-export review of 2026-12-11: a contact page's "Send order" kept the
  // template button's link to the menu page
  const button = (y: number) =>
    createText({
      role: 'cta',
      text: 'Order a loaf',
      x: 120,
      y,
      width: 300,
      height: 40,
      fontSize: 24,
      link: { page: 't-menu' },
    })
  const template = {
    width: 1440,
    height: 900,
    pages: [
      {
        id: 't-home',
        background: '#fff',
        role: 'home',
        elements: [text('title', 120, 200, 1000, 100, 72), button(400)],
      },
      {
        id: 't-menu',
        background: '#fff',
        role: 'services',
        elements: [text('title', 120, 200, 1000, 100, 72)],
      },
      {
        id: 't-contact',
        background: '#fff',
        role: 'contact',
        elements: [
          text('title', 120, 200, 1000, 100, 72),
          text('body', 120, 320, 800, 60),
          button(500),
        ],
      },
    ] as Page[],
  }
  const linkOf = (page: Page) => {
    const cta = placed(page).find((p) => /menu|order|write/i.test(p.text) && p.y >= 400)
    const el = page.elements.find((e) => e.type === 'text' && e.text === cta?.text)
    return el?.link
  }

  it('write_content keeps a button link that names its page, drops one that does not, and takes ctaLink', () => {
    const pages: ContentSlide[] = [
      { role: 'home', title: 'Slow bread', cta: 'See the menu' },
      { role: 'services', title: 'Menu' },
      { role: 'contact', title: 'Order or visit', body: '12 Morrow Street', cta: 'Send order' },
    ]
    const result = write(pages, template, 'site')
    expect(linkOf(result.pages[0]!)).toEqual({ page: result.pages[1]!.id })
    expect(linkOf(result.pages[2]!)).toBeUndefined()
    expect(result.droppedLinks).toEqual([{ page: 2, text: 'Send order', to: 'Menu' }])
    const given = write(
      [
        pages[0]!,
        pages[1]!,
        { ...pages[2]!, cta: 'Write to us', ctaLink: 'mailto:hello@morrow.example' },
      ],
      template,
      'site',
    )
    expect(linkOf(given.pages[2]!)).toEqual({ url: 'mailto:hello@morrow.example' })
    expect(given.droppedLinks).toEqual([])
    const parsed = parseContent([{ title: 'x', cta: 'Go', ctaLink: 'page:5' }])
    expect(!parsed.ok && parsed.errors[0]).toMatch(/ctaLink must be/)
    // a link with no button to carry it is said, not dropped silently
    const lone = parseContent([{ title: 'x', ctaLink: 'page:0' }])
    expect(lone.ok && lone.ignored.map((f) => f.field)).toEqual(['pages[0].ctaLink'])
  })

  it('write_content takes a button link to a section of its own page', () => {
    // trial 2026-12-11: a one-page site's button could not go to its own form
    const signup: GroupElement = {
      ...group(0, 600, 1440, 300, [text('subtitle', 120, 40, 800, 60)]),
      id: 't-signup',
      role: 'section',
      section: 'cta',
    }
    const onePage = {
      width: 1440,
      height: 900,
      pages: [
        {
          id: 't-home',
          background: '#fff',
          role: 'home',
          elements: [text('title', 120, 200, 1000, 100, 72), button(400), signup],
        },
      ] as Page[],
    }
    const home = {
      role: 'home',
      title: 'Northlight',
      subtitle: 'Doors at 18:00',
      cta: 'Save my seat',
    } as const
    const result = write([{ ...home, ctaLink: '#cta' }], onePage, 'site')
    const page = result.pages[0]!
    const section = page.elements.find((e) => e.type === 'group' && e.section === 'cta')!
    const cta = page.elements.find((e) => e.type === 'text' && e.text === 'Save my seat')
    expect(cta?.link).toEqual({ page: page.id, element: section.id })
    for (const ok of ['#cta', 'page:0#cta', '#fName'])
      expect(parseContent([{ ...home, ctaLink: ok }]).ok).toBe(true)
    for (const bad of ['#', 'page:1#cta', '#a b'])
      expect(parseContent([{ ...home, ctaLink: bad }]).ok).toBe(false)
  })

  it('write_content fills the numbered cards of a library slide in their numbers’ order', () => {
    const file = new URL(
      '../../../templates/templates/presentation-course-by-course-g32437.json',
      import.meta.url,
    )
    const course = JSON.parse(readFileSync(file, 'utf8')) as Template
    const proof = course.pages.find((p) => p.name === 'Three kinds of proof')!
    const result = write(
      [
        { role: 'title', title: 'Course by Course' },
        {
          role: 'content',
          title: 'Proof',
          items: ['First', 'Second', 'Third'].map((heading) => ({ heading, body: heading })),
        },
      ],
      { width: course.width, height: course.height, pages: [course.pages[0]!, proof] },
    )
    // the cards are numbered 01, 02, 03 from the left; unfilled numbers are removed
    const texts = placed(result.pages[1]!)
    const x = (heading: string) => texts.find((t) => t.text === heading)!.x
    expect(['First', 'Second', 'Third'].map(x)).toEqual([150, 740, 1330])
  })
})
