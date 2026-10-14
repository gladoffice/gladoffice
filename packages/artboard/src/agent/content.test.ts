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
  writeContent,
  type ContentSlide,
} from './content'
import { H, W, halfEmMeasurer, rolesTemplate, textsOf } from './test-deck'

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
    // flat, in order: each stat before its label is not needed; stats then labels by row
    expect(stats.items.map((i) => `${i.role}:${i.kind === 'text' ? i.text : ''}`)).toEqual([
      'title:Traction',
      'stat:1,200',
      'stat:$3.1M',
      'stat:42%',
      'stat-label:roofs',
      'stat-label:revenue',
      'stat-label:margin',
    ])
    const bullets = pageContent(deck.pages[1]!, SIZE, 1, 4).items.find((i) => i.role === 'list')
    expect(bullets?.kind === 'text' && bullets.list?.style).toBe('bullet')
    expect(bullets?.kind === 'text' && bullets.paragraphs.length).toBe(3)
    expect(deck.pages[3]!.notes).toBe('Pause for questions')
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
