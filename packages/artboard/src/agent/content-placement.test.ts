// SPDX-License-Identifier: Apache-2.0
// Where written entries land on a template page (docs/spec/ai.md, Writing it out: An
// entry stays together, Reading order), with small templates modelled on the Alpha
// trial of 2026-12-11 (a pitch deck's figures and roadmap, a bakery's menu).
import { describe, expect, it } from 'vitest'
import { parseContent, slideRoles, writeContent, type ContentSlide } from './content'
import type { CanvasElement, DocKind, GroupElement, Page, TextElement } from '../types'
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
    // are item groups written right to left
    const stats: Page = {
      id: 'stats',
      background: '#ffffff',
      role: 'stats',
      elements: [
        text('title', 120, 100, 1600, 100, 64),
        text('stat', 120, 360, 400, 120, 72),
        text('stat-label', 120, 500, 400, 40),
        text('stat', 1000, 400, 400, 120, 72),
        text('stat-label', 1000, 540, 400, 40),
        text('stat', 560, 480, 400, 120, 72),
        text('stat-label', 560, 620, 400, 40),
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
        step(1260, 210),
        step(700, 360),
        step(140, 510),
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
})

describe('the content format', () => {
  it('write_content refuses an unknown field and names the right one', () => {
    const r = parseContent({
      pages: [
        { role: 'team', title: 'Team', people: [{ name: 'Ana Ruiz', role: 'CEO' }] },
        { title: 'Roadmap', items: [{ title: 'Q1 2027', description: 'Valve v2' }] },
        { title: 'Hello', subheading: 'x' },
      ],
    })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.errors).toEqual([
      'page 0: people[0].role is not a field; use title (people take name, title, body)',
      'page 1: items[0].title is not a field; use heading (items take heading, body, price)',
      'page 1: items[0].description is not a field; use body (items take heading, body, price)',
      'page 2: subheading is not a field; use subtitle',
    ])
  })
})
