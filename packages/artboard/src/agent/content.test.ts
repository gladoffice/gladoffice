// SPDX-License-Identifier: Apache-2.0
// Content first (docs/spec/ai.md, Content first and template tools): slides written by
// role and laid out with a template.
import { describe, expect, it } from 'vitest'
import { pageContent } from '../keep/content'
import {
  contentDeck,
  parseContent,
  roleQuestions,
  ruleRole,
  slideRoles,
  unplacedReport,
  writeContent,
  type ContentSlide,
} from './content'
import type { GroupElement } from '../types'
import { createText } from '../utils/factory'
import { scriptFamily } from './script-fonts'
import {
  H,
  W,
  halfEmMeasurer,
  posterTemplate,
  rolesTemplate,
  siteTemplate,
  textsOf,
} from './test-deck'

const SIZE = { width: W, height: H }

const slides: ContentSlide[] = [
  { role: 'title', title: 'Solar for every roof', subtitle: 'Seed round, 2026' },
  {
    title: 'Why now',
    bullets: ['Panel prices fell 80%', 'Net metering in 30 states', 'Installers are idle'],
  },
  {
    role: 'stats',
    title: 'Traction',
    stats: [
      { value: '1,200', label: 'roofs' },
      { value: '$3.1M', label: 'revenue' },
      { value: '42%', label: 'margin' },
    ],
  },
  { title: 'Thank you', body: 'hello@sunroof.example', notes: 'Pause for questions' },
]

describe('content first', () => {
  it('content slides carry their roles in reading order', () => {
    const parsed = parseContent({ pages: slides })
    expect(parsed.ok).toBe(true)
    const deck = contentDeck(
      parsed.ok ? parsed.slides : [],
      ['title', 'content', 'stats', 'closing'],
      SIZE,
    )
    expect(deck.pages.map((p) => p.role)).toEqual(['title', 'content', 'stats', 'closing'])
    const stats = pageContent(deck.pages[2]!, SIZE, 2, 4)
    expect(stats.ownRole).toBe(true)
    // in order, entry by entry: each entry's texts are one item (a card)
    expect(stats.items.map((i) => `${i.role}:${i.kind === 'text' ? i.text : ''}`)).toEqual([
      'title:Traction',
      'stat:1,200',
      'stat-label:roofs',
      'stat:$3.1M',
      'stat-label:revenue',
      'stat:42%',
      'stat-label:margin',
    ])
    expect(stats.items.slice(1).every((i) => i.kind === 'text' && i.card)).toBe(true)
    const bullets = pageContent(deck.pages[1]!, SIZE, 1, 4).items.find((i) => i.role === 'list')
    expect(bullets?.kind === 'text' && bullets.list?.style).toBe('bullet')
    expect(bullets?.kind === 'text' && bullets.paragraphs.length).toBe(3)
    expect(deck.pages[3]!.notes).toBe('Pause for questions')
  })

  it('without a template a portrait deck has larger text, its entries one under the other', () => {
    const people = ['Ada', 'Grace', 'Joan'].map((name) => ({ name, title: 'Engineer' }))
    const page = contentDeck([{ title: 'Team', body: 'Who we are', people }], ['content'], {
      width: 1080,
      height: 1920,
    }).pages[0]!
    expect(page.elements.find((el) => el.role === 'body')).toMatchObject({ fontSize: 36 })
    const cards = page.elements.filter((el) => el.role === 'item')
    expect(cards).toHaveLength(3)
    expect(new Set(cards.map((el) => el.x)).size).toBe(1)
    cards.slice(1).forEach((el, n) => {
      expect(el.y).toBeGreaterThanOrEqual(cards[n]!.y + cards[n]!.height)
    })
  })

  it('a deck generated from a topic is content applied to a template', () => {
    const template = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
    const parsed = parseContent({ pages: slides })
    if (!parsed.ok) throw new Error(parsed.errors.join())
    const roles = slideRoles(parsed.slides)
    const result = writeContent(parsed.slides, roles, SIZE, template, halfEmMeasurer)
    expect(result.chosen).toEqual([0, 1, 2, 3])
    const [title, why, traction, closing] = result.pages
    // the template's design: its decoration and fonts
    expect(title!.elements.some((e) => e.type === 'shape' && e.fill === '#ff7a00')).toBe(true)
    expect(textsOf(title!).map((t) => t.text)).toEqual(['Solar for every roof', 'Seed round, 2026'])
    expect(textsOf(title!)[0]!.fontFamily).toBe('Fraunces')
    // the content: no sample text survives
    expect(textsOf(why!).map((t) => t.text)).toEqual([
      'Why now',
      'Panel prices fell 80%\nNet metering in 30 states\nInstallers are idle',
    ])
    expect(textsOf(traction!).map((t) => t.text)).toEqual([
      'Traction',
      '1,200',
      'roofs',
      '$3.1M',
      'revenue',
      '42%',
      'margin',
    ])
    expect(textsOf(closing!).map((t) => t.text)).toEqual(['Thank you', 'hello@sunroof.example'])
    expect(closing!.notes).toBe('Pause for questions')
    expect(result.moved).toBe(0)
  })

  it("write_content splits a page whose entries outnumber the template's slots", () => {
    const template = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
    const six = Array.from({ length: 6 }, (_, i) => ({ value: `${i + 1}`, label: `kpi ${i + 1}` }))
    const pages: ContentSlide[] = [
      { role: 'title', title: 'Numbers' },
      { role: 'stats', title: 'Traction', stats: six },
    ]
    const result = writeContent(pages, slideRoles(pages), SIZE, template, halfEmMeasurer)
    expect(result.split).toBe(1)
    expect(result.pages).toHaveLength(3)
    expect(textsOf(result.pages[1]!).map((t) => t.text)).toEqual(
      expect.arrayContaining(['Traction', '1', 'kpi 1', '3', 'kpi 3']),
    )
    // the continuation repeats the title and takes the next entries
    expect(textsOf(result.pages[2]!).map((t) => t.text)).toEqual(
      expect.arrayContaining(['Traction', '4', 'kpi 4', '6', 'kpi 6']),
    )
    expect(result.pages[2]!.role).toBe('stats')
    expect(result.moved).toBe(0)
    expect(result.unplaced).toEqual([])
  })

  it("write_content fills a template page's collection with the page's items", () => {
    // an agenda page whose three heading/body slots sit in a collection
    const template = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
    const item = (i: number): GroupElement => ({
      id: `item-${i}`,
      type: 'group',
      role: 'item',
      x: i * 600,
      y: 0,
      width: 520,
      height: 300,
      rotation: 0,
      opacity: 1,
      children: [
        createText({
          id: `h-${i}`,
          role: 'heading',
          text: `Sample heading ${i}`,
          x: 0,
          y: 0,
          width: 520,
          height: 60,
          fontSize: 40,
        }),
        createText({
          id: `b-${i}`,
          role: 'body',
          text: `Sample body ${i}`,
          x: 0,
          y: 80,
          width: 520,
          height: 200,
          fontSize: 28,
        }),
      ],
    })
    template.pages.push({
      id: 'agenda',
      background: '#ffffff',
      role: 'agenda',
      elements: [
        createText({
          id: 'at',
          role: 'title',
          text: 'Agenda',
          x: 120,
          y: 80,
          width: 1680,
          height: 100,
          fontSize: 72,
        }),
        createText({
          id: 'ab',
          role: 'body',
          text: 'Sample intro',
          x: 120,
          y: 200,
          width: 1680,
          height: 60,
          fontSize: 32,
        }),
        {
          id: 'col',
          type: 'group',
          role: 'collection',
          x: 120,
          y: 400,
          width: 1720,
          height: 300,
          rotation: 0,
          opacity: 1,
          children: [0, 1, 2].map(item),
        },
      ],
    })
    const pages: ContentSlide[] = [
      { role: 'title', title: 'Less waste' },
      {
        role: 'agenda',
        title: 'Today',
        items: [
          { heading: 'What we changed', body: 'Forecasts' },
          { heading: 'The numbers', body: 'Waste and revenue' },
          { heading: 'Next steps', body: 'Two more shops' },
        ],
      },
    ]
    const result = writeContent(pages, slideRoles(pages), SIZE, template, halfEmMeasurer)
    expect(result.unplaced).toEqual([])
    expect(result.split).toBe(0)
    expect(result.pages).toHaveLength(2)
    expect(textsOf(result.pages[1]!).map((t) => t.text)).toEqual(
      expect.arrayContaining([
        'Today',
        'What we changed',
        'Forecasts',
        'Next steps',
        'Two more shops',
      ]),
    )
  })

  it('write_content splits entries that share a value', () => {
    const template = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
    const six = Array.from({ length: 6 }, (_, i) => ({ value: '10%', label: `kpi ${i + 1}` }))
    const pages: ContentSlide[] = [
      { role: 'title', title: 'Numbers' },
      { role: 'stats', title: 'Traction', stats: six },
    ]
    const result = writeContent(pages, slideRoles(pages), SIZE, template, halfEmMeasurer)
    expect(result.split).toBe(1)
    expect(result.pages).toHaveLength(3)
    expect(textsOf(result.pages[2]!).map((t) => t.text)).toEqual(
      expect.arrayContaining(['Traction', 'kpi 4', 'kpi 6']),
    )
    expect(result.moved).toBe(0)
  })

  it('write_content lists the text that found no slot', () => {
    const template = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
    // a closing page has no slot for a quote and its attribution
    const pages: ContentSlide[] = [
      { role: 'title', title: 'Hello' },
      { role: 'closing', title: 'Thanks', body: 'hi@example.com', quote: 'Q'.repeat(100) },
    ]
    const result = writeContent(pages, slideRoles(pages), SIZE, template, halfEmMeasurer)
    expect(result.moved).toBeGreaterThan(0)
    const report = unplacedReport(result)
    expect(report).toEqual([{ page: 1, to: 'notes', texts: [`${'Q'.repeat(79)}…`] }])
    expect(result.pages[1]!.notes).toContain('Q'.repeat(100))
  })

  it('write_content gives Chinese text a font that draws it', () => {
    const template = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
    const pages: ContentSlide[] = [
      { role: 'title', title: '太阳能进入每个屋顶', subtitle: 'Seed round' },
    ]
    const result = writeContent(pages, slideRoles(pages), SIZE, template, halfEmMeasurer)
    const [title, subtitle] = textsOf(result.pages[0]!)
    // Fraunces is a Latin serif: the Chinese title takes the serif Chinese family
    expect(title!.fontFamily).toBe('Noto Serif SC')
    expect(subtitle!.fontFamily).not.toMatch(/SC$/)
    expect(result.fonts).toEqual([{ from: 'Fraunces', to: 'Noto Serif SC', count: 1 }])
    expect(scriptFamily('Big Shoulders', '营收增长')).toMatch(/SC$|HuangYou/)
    expect(scriptFamily('Noto Sans SC', '营收增长')).toBeNull()
    expect(scriptFamily('Inter', 'Revenue 营收')).not.toBeNull()
  })

  it('write_content grows a long body upward under its title', () => {
    const template = rolesTemplate('sunrise', 'Sunrise', '#ff7a00')
    // the content page's body pinned low: y = 850 of 1080, 150 px high
    const content = template.pages[1]!
    const body = content.elements.find((e) => e.type === 'text' && e.role === 'body')!
    Object.assign(body, { y: 850, height: 150 })
    const long = 'Panels are cheap and installers are idle across the country. '.repeat(6).trim()
    const pages: ContentSlide[] = [
      { role: 'title', title: 'Hello' },
      { role: 'content', title: 'Why now', body: long },
    ]
    const result = writeContent(pages, slideRoles(pages), SIZE, template, halfEmMeasurer)
    const [title, text] = textsOf(result.pages[1]!)
    expect(text!.text).toBe(long)
    // it starts under the title instead of shrinking at the bottom
    expect(text!.y).toBeLessThan(850)
    expect(text!.y).toBeGreaterThanOrEqual(title!.y + title!.height)
    expect(text!.y + text!.height).toBeLessThanOrEqual(1000.5)
    expect(text!.fontScale ?? 1).toBe(1)
  })

  it('a slide without a role gets one by the rules', () => {
    const parsed = parseContent({
      pages: [
        { title: 'Cover', subtitle: 'Sub' },
        { title: 'Part two', subtitle: 'Where we go next' },
        { quote: 'Stay hungry', attribution: 'S. Brand' },
        { title: 'Numbers', stats: [{ value: '3', label: 'cities' }] },
        { title: 'Team', people: [{ name: 'Ada', title: 'CTO' }] },
        { title: 'Plan', body: 'A long explanation of the plan.' },
        { title: 'Questions?' },
      ],
    })
    if (!parsed.ok) throw new Error(parsed.errors.join())
    const n = parsed.slides.length
    expect(parsed.slides.map((s, i) => ruleRole(s, i, n))).toEqual([
      'title',
      'section',
      'quote',
      'stats',
      'team',
      'content',
      'closing',
    ])
    // only slides without a valid role are asked about
    const asked = roleQuestions([{ title: 'A', role: 'stats' }, { title: 'B' }])
    expect(Object.keys(asked)).toEqual(['slide1'])
    expect(Object.keys(asked.slide1!.criteria)).toContain('agenda')
  })

  it('content that is not slides is rejected with messages', () => {
    expect(parseContent({ pages: [] }).ok).toBe(false)
    const bad = parseContent({ pages: [{ title: 3, stats: [{ label: 'x' }] }, 'x'] })
    expect(bad.ok).toBe(false)
    expect(!bad.ok && bad.errors).toEqual([
      'page 0: title must be a string',
      'page 0: stats[0].value must be a string',
      'page 1: must be an object',
    ])
    // an unknown page role is dropped, to be decided
    const odd = parseContent({ pages: [{ title: 'x', role: 'hero' }] })
    expect(odd.ok && odd.slides[0]!.role).toBeUndefined()
  })
})

describe('content first for designs, websites and apps', () => {
  const site = siteTemplate('bakery-site', 'Bakery', '#0b6e4f')
  const sitePages = [
    {
      brand: 'Bright',
      nav: ['Home', 'Prices', 'Contact'],
      title: 'Bright Bakery',
      subtitle: 'Bread baked at dawn',
      cta: 'Order now',
      items: [
        { heading: 'Rye', body: 'Dark and sour' },
        { heading: 'Spelt', body: 'Nutty' },
        { heading: 'Sourdough', body: 'Classic' },
      ],
      footer: '© Bright Bakery',
    },
    {
      title: 'Prices',
      items: [
        { heading: 'Loaf', price: '$5', body: 'One a day' },
        { heading: 'Box', price: '$20', body: 'Five a week' },
      ],
    },
    { title: 'Visit us', body: 'Open every day from seven.', contact: 'hello@bright.example' },
  ]

  it('a website generated from a topic is content applied to a website template', () => {
    const parsed = parseContent({ pages: sitePages }, 'site')
    if (!parsed.ok) throw new Error(parsed.errors.join())
    const roles = slideRoles(parsed.slides, {}, 'site')
    expect(roles).toEqual(['home', 'services', 'contact'])
    const size = { width: 1440, height: 900 }
    const result = writeContent(parsed.slides, roles, size, site, halfEmMeasurer, 'site')
    expect(result.chosen).toEqual([0, 1, 2])
    expect(result.added).toBe(0)
    const texts = result.pages.map((p) => textsOf(p).map((t) => t.text))
    // the brand, links and footer of the first page repeat on the others
    const nav = ['Bright', 'Home', 'Prices', 'Contact']
    expect(texts[0]).toEqual([
      ...nav,
      'Bright Bakery',
      'Bread baked at dawn',
      'Order now',
      'Rye',
      'Dark and sour',
      'Spelt',
      'Nutty',
      'Sourdough',
      'Classic',
      '© Bright Bakery',
    ])
    expect(texts[1]).toEqual([
      ...nav,
      'Prices',
      'Loaf',
      '$5',
      'One a day',
      'Box',
      '$20',
      'Five a week',
      '© Bright Bakery',
    ])
    expect(texts[2]).toEqual([
      ...nav,
      'Visit us',
      'Open every day from seven.',
      'hello@bright.example',
      '© Bright Bakery',
    ])
    // long pages keep the template's heights
    expect(result.pages.map((p) => p.height)).toEqual([2000, 1800, 1600])
  })

  it('a site page without a role gets one by the rules', () => {
    const parsed = parseContent(
      {
        pages: [
          ...sitePages,
          { title: 'Our team', people: [{ name: 'Ada', title: 'Baker' }] },
          { title: 'What we bake', items: [{ heading: 'Rye' }, { heading: 'Spelt' }] },
          { title: 'A note', body: 'Closed on holidays.', role: 'hero' },
        ],
      },
      'site',
    )
    if (!parsed.ok) throw new Error(parsed.errors.join())
    expect(slideRoles(parsed.slides, {}, 'site')).toEqual([
      'home',
      'services',
      'contact',
      'about',
      'services',
      'other',
    ])
    // an app's screens
    expect(
      slideRoles(
        [
          { title: 'Today' },
          { title: 'Orders', items: [{ heading: 'A' }] },
          { title: 'Order', body: 'x' },
          { title: 'Hi' },
        ],
        {},
        'app',
      ),
    ).toEqual(['home', 'list', 'detail', 'other'])
    // a deck's role is no site role: dropped, to be decided
    const stats = parseContent({ pages: [{ title: 'A', role: 'stats' }] }, 'site')
    if (!stats.ok) throw new Error(stats.errors.join())
    expect(stats.slides[0]!.role).toBeUndefined()
    const asked = roleQuestions(stats.slides, 'site')
    expect(Object.keys(asked)).toEqual(['page0'])
    expect(Object.keys(asked.page0!.criteria)).toContain('events')
    // a design's pages have no role and nothing to decide
    const design = parseContent({ pages: [{ title: 'Jazz night', role: 'title' }] }, 'design')
    expect(design.ok && design.slides[0]!.role).toBeUndefined()
    expect(slideRoles([{ title: 'Jazz night' }], {}, 'design')).toEqual([undefined])
    expect(roleQuestions([{ title: 'Jazz night' }], 'design')).toEqual({})
  })

  it("a design's content goes into a design template; a little overflow is reported, not a page", () => {
    const poster = posterTemplate('jazz-poster', 'Jazz', '#aa3300')
    const parsed = parseContent(
      {
        pages: [
          {
            eyebrow: 'Live music',
            title: 'Jazz night',
            date: 'Fri 12 June',
            location: 'Harbour Hall',
            body: 'Standards with the Harbour Trio.',
            cta: 'Get tickets',
            bullets: ['Doors at seven', 'Bar open late'],
          },
        ],
      },
      'design',
    )
    if (!parsed.ok) throw new Error(parsed.errors.join())
    const size = { width: 1080, height: 1350 }
    const roles = slideRoles(parsed.slides, {}, 'design')
    const result = writeContent(parsed.slides, roles, size, poster, halfEmMeasurer, 'design')
    expect(result.pages).toHaveLength(1)
    expect(result.added).toBe(0)
    expect(textsOf(result.pages[0]!).map((t) => t.text)).toEqual([
      'Live music',
      'Jazz night',
      'Fri 12 June',
      'Harbour Hall',
      'Standards with the Harbour Trio.',
      'Get tickets',
    ])
    expect(result.unplaced).toMatchObject([
      { to: 'notes', texts: ['Doors at seven\nBar open late'] },
    ])
    expect(result.pages[0]!.role).toBeUndefined()
  })

  it('without a template the pages scale to the document and a website page grows', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({
      heading: `Feature ${i}`,
      body: 'x'.repeat(400),
    }))
    const app = contentDeck([{ title: 'Orders' }], ['list'], { width: 390, height: 844 }, 'app')
    const title = textsOf(app.pages[0]!)[0]!
    expect(title.fontSize).toBeLessThan(64)
    expect(title.x + title.width).toBeLessThanOrEqual(390)
    const web = contentDeck(
      [{ title: 'Long', items }],
      ['home'],
      { width: 1440, height: 900 },
      'site',
    )
    const p = web.pages[0]!
    const bottom = Math.max(...textsOf(p).map((t) => t.y + t.height))
    expect(p.height).toBeGreaterThanOrEqual(bottom)
  })
})
