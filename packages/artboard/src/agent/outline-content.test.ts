// SPDX-License-Identifier: Apache-2.0
// docs/spec/conversions.md, 12: a document's headings and lists as slides.
import { describe, expect, it } from 'vitest'
import { keepContent } from '../keep/apply'
import { textParagraphs } from '../text/runs'
import type { Page } from '../types'
import { outlineContent, outlineDeck } from './outline-content'

const slides = (markdown: string) => outlineContent(markdown, 'File name')!.slides

it('for a website the whole text stands, however long and deep', () => {
  const long = 'A long sentence about the harbour. '.repeat(20).trim()
  const bullets = Array.from({ length: 12 }, (_, i) => `- point ${i}`).join('\n')
  const { slides } = outlineContent(`# Plan\n\n## Why\n\n${long}\n\n${bullets}`, 'plan', true)!
  expect(slides).toHaveLength(2)
  expect(slides[1]).toMatchObject({ title: 'Why', body: long })
  expect(slides[1]!.bullets).toHaveLength(12)
  expect(slides[1]!.notes).toBeUndefined()
})

it("for a website a small table keeps its columns' names", () => {
  const table = '# Plan\n\n## Profit\n\n| City | EUR |\n| --- | --- |\n| Oslo | 120 |'
  expect(JSON.stringify(outlineContent(table, 'plan', true)!.slides)).toContain('EUR: 120')
})

describe('a document as a deck', () => {
  it('headings become slides, lists bullets, short subsections cards', () => {
    expect(
      slides(
        [
          '---\nauthor: Ana\n---',
          '# Harbour plan',
          'Two quays, **one** crew.',
          '## Why now',
          '- Old cranes\n- Long waits\n  - at night',
          '## How',
          'Three steps.',
          '### Survey\n\nMeasure the bed.',
          '### Build\n\nNew piles.',
        ].join('\n\n'),
      ),
    ).toEqual([
      { role: 'title', title: 'Harbour plan', subtitle: 'Two quays, one crew.' },
      { role: 'content', title: 'Why now', bullets: ['Old cranes', 'Long waits', 'at night'] },
      {
        role: 'content',
        title: 'How',
        body: 'Three steps.',
        items: [
          { heading: 'Survey', body: 'Measure the bed.' },
          { heading: 'Build', body: 'New piles.' },
        ],
      },
    ])
  })

  it('a long text shows its first sentences and keeps every word in the notes', () => {
    const long = `First point here. ${'Detail follows. '.repeat(30)}`.trim()
    const [, slide] = slides(`# A\n\n## B\n\n${long}\n\nSecond point. More.`)
    expect(slide!.bullets).toEqual(['First point here.', 'Second point.'])
    expect(slide!.notes).toBe(`${long}\nSecond point. More.`)
  })

  it('a long list goes on over slides of the same title', () => {
    const list = Array.from({ length: 10 }, (_, i) => `- point ${i}`).join('\n')
    const [, one, two] = slides(`# A\n\n## B\n\n${list}`)
    expect([one!.bullets!.length, two!.bullets!.length, two!.title]).toEqual([5, 5, 'B'])
  })

  it('a table of figures becomes stats, another table cards, a quotation its own slide', () => {
    const made = slides(
      '# A\n\n## B\n\n| Key | Value |\n|-|-|\n| Growth | 42% |\n\n## C\n\n| Who | Role |\n|-|-|\n| Ana | Lead |\n\n> Ship it.',
    )
    expect(made[1]).toEqual({
      role: 'stats',
      title: 'B',
      stats: [{ value: '42%', label: 'Growth' }],
    })
    expect(made[2]!.items).toEqual([{ heading: 'Ana', body: 'Role: Lead' }])
    expect(made[3]).toEqual({ role: 'quote', title: 'C', quote: 'Ship it.' })
  })

  it('several top headings take the file name as title, and a long subsection its own slide', () => {
    const made = slides('# One\n\n## Part\n\n- a\n\n## Other\n\n- b\n\n# Two\n\nText.')
    expect(made.map((s) => [s.role, s.eyebrow, s.title])).toEqual([
      ['title', undefined, 'File name'],
      ['section', undefined, 'One'],
      ['content', 'One', 'Part'],
      ['content', 'One', 'Other'],
      ['content', undefined, 'Two'],
    ])
  })

  it('a document with too many headings folds the deep ones, their text in the notes', () => {
    const part = (i: number) =>
      `## Part ${i}\n\n${[1, 2, 3].map((n) => `### ${i}.${n}\n\n- text ${i}.${n}`).join('\n\n')}`
    const made = slides(`# Book\n\n${Array.from({ length: 20 }, (_, i) => part(i)).join('\n\n')}`)
    expect(made).toHaveLength(21)
    expect(made[1]!.bullets).toEqual(['0.1', '0.2', '0.3'])
    expect(made[1]!.notes).toContain('text 0.2')
  })

  it('pictures are counted; no text, or more main headings than slides, is no deck', () => {
    expect(outlineContent('# A\n\nText ![x](x.png)\n\n## B\n\n![y](y.png)', 'f')!.pictures).toBe(2)
    expect(outlineContent('', 'f')).toBeNull()
    expect(outlineContent('# A\n\ntext\n\n'.repeat(70), 'f')).toBeNull()
  })

  it('the deck has every slide with its role', () => {
    const deck = outlineDeck(outlineContent('# A\n\n## B\n\n- one', 'f')!)
    expect([deck.name, deck.kind, deck.pages.map((p) => p.role)]).toEqual([
      'A',
      'deck',
      ['title', 'content'],
    ])
  })

  it('Arabic runs from the right, a Latin line in its list too, also in a template', () => {
    const deck = outlineDeck(
      outlineContent('# تقرير\n\n## النتائج\n\n- نمو بنسبة 14%.\n- Revenue', 'f')!,
    )
    const sides = (page: Page) =>
      page.elements.map((el) =>
        el.type === 'text'
          ? textParagraphs(el).map((p) => [!!p.rtl, p.align ?? el.align].join())
          : [],
      )
    const right = 'true,right'
    expect(sides(deck.pages[1]!)).toEqual([[right], [right, right]])
    const template = outlineDeck(outlineContent('# Plan\n\n## Steps\n\n- one\n- two', 'f')!)
    const kept = keepContent(deck, template)
    expect(sides(kept.pages[1]!)).toEqual([[right], [right, right]])
    // and back, in a template whose own words run from the right
    expect(sides(keepContent(template, deck).pages[1]!).flat()).not.toContain(right)
    // a sample at the far edge: the other words stand at theirs
    for (const el of template.pages[1]!.elements) if (el.type === 'text') el.align = 'right'
    const far = 'true,left'
    expect(sides(keepContent(deck, template).pages[1]!)).toEqual([[far], [far, far]])
    // a Latin line before the Arabic one stays as it is
    const mixed = outlineDeck(outlineContent('# A\n\n## B\n\n- Revenue\n- النتائج\n- 14%', 'f')!)
    expect(sides(mixed.pages[1]!)[1]).toEqual(['false,left', right, right])
  })

  it('long entries go on over slides, shortened with the whole in the notes', () => {
    const long = `- ${'word '.repeat(80)}`
    const outline = outlineContent(`# A\n\n## B\n\n${Array(7).fill(long).join('\n')}`, 'f')!
    const [, first, ...rest] = outline.slides
    expect(first!.notes!.length).toBeGreaterThan(7 * 390)
    expect([first!, ...rest].map((s) => s.bullets!.length)).toEqual([3, 3, 1])
    for (const page of outlineDeck(outline).pages)
      for (const el of page.elements) expect(el.y + el.height).toBeLessThanOrEqual(1080)
  })

  it('slides for a phone hold the same text, the entries one under the other', () => {
    const phone = { width: 1080, height: 1920 }
    const list = Array(7)
      .fill(`- ${'word '.repeat(25)}`)
      .join('\n')
    const text = `# A\n\n## B\n\n${list}\n\n## C\n\n### One\n\nx\n\n### Two\n\ny`
    const deck = outlineDeck(outlineContent(text, 'f')!, phone)
    expect(deck).toMatchObject(phone)
    for (const page of deck.pages)
      for (const el of page.elements) {
        expect(el.x + el.width).toBeLessThanOrEqual(1080)
        expect(el.y + el.height).toBeLessThanOrEqual(1920)
      }
    const [one, two] = deck.pages[2]!.elements.filter((el) => el.type === 'group')
    expect(two!.y).toBeGreaterThanOrEqual(one!.y + one!.height)
  })

  it('six full cards still end on a slide for a phone', () => {
    const phone = { width: 1080, height: 1920 }
    const cards = Array.from({ length: 6 }, (_, i) => `### Part ${i}\n\n${'word '.repeat(39)}`)
    const deck = outlineDeck(outlineContent(`# A\n\n## B\n\n${cards.join('\n\n')}`, 'f')!, phone)
    for (const el of deck.pages[1]!.elements) expect(el.y + el.height).toBeLessThanOrEqual(1920)
  })

  it('a table before short subsections keeps its slide', () => {
    const [, table, cards] = slides(
      '# A\n\n## B\n\n| Task | Owner |\n| --- | --- |\n| Deploy | Alex |\n\n### One\n\nx\n\n### Two\n\ny',
    )
    expect(table!.items).toEqual([{ heading: 'Deploy', body: 'Owner: Alex' }])
    expect(cards!.items!.map((i) => i.heading)).toEqual(['One', 'Two'])
  })

  it('a plain slide has the largest text that fits it', () => {
    const list = (n: number) =>
      Array.from({ length: n }, () => `- ${'word '.repeat(25)}`).join('\n')
    const deck = outlineDeck(outlineContent(`# A\n\n## B\n\n- one\n\n## C\n\n${list(7)}`, 'f')!)
    const size = (page: number) =>
      deck.pages[page]!.elements.flatMap((el) =>
        el.type === 'text' && el.role === 'list' ? [el.fontSize] : [],
      )[0]!
    expect(size(1)).toBe(54)
    expect(size(2)).toBeLessThan(54)
    for (const page of deck.pages)
      for (const el of page.elements) expect(el.y + el.height).toBeLessThanOrEqual(1080)
  })
})
