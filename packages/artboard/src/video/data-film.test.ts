// SPDX-License-Identifier: Apache-2.0
// Data to video (docs/spec/data-film.md).
import { describe, expect, it } from 'vitest'
import { countFrame } from '../animation/countup'
import { buildTimeline } from '../animation/timeline'
import { parseGladOfficeFile, serializeDoc } from '../model'
import type { CanvasElement, ElementAnimation, GroupElement, Page, TextElement } from '../types'
import { createGroup, createText } from '../utils/factory'
import {
  dataFilm,
  FILM_KINDS,
  FILM_STYLES,
  filmOf,
  filmPlan,
  type FilmOptions,
  type FilmTable,
} from './data-film'
import { colourOf, LOOK } from './data-film-kit'
import { filmNumber } from './data-film-number'

const cities: FilmTable = {
  names: ['Lisbon', 'Porto', 'Faro'],
  periods: ['2021', '2022', '2023'],
  values: [
    [4, 2, 5],
    [1, 6, 3],
    [2, 3, 3],
  ],
}
const film = (table: FilmTable, options: Partial<FilmOptions> & Pick<FilmOptions, 'kind'>) =>
  dataFilm(table, { title: 'Stays', locale: 'en-US', ...options })
const chart = (table: FilmTable, options: Partial<FilmOptions> & Pick<FilmOptions, 'kind'>): Page =>
  film(table, options).doc.pages[1]!

const steps = (el: CanvasElement): ElementAnimation[] =>
  [el.animation, ...(el.animations ?? [])].filter((a): a is ElementAnimation => !!a)
const every = (els: readonly CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? every(el.children) : [])])
const group = (page: Page, name: string) =>
  page.elements.find((el) => el.type === 'group' && el.name === name) as GroupElement
const part = (g: GroupElement, name: string) =>
  g.children.filter((el) => el.name === name) as TextElement[]

interface Kf {
  offset: number
  y?: number
  sx?: number
}
/** the element's keyframes at a time of the scene, ms, evenly between two keys */
const at = (el: CanvasElement, ms: number): Kf => {
  const s = steps(el).find((a) => a.effect === 'keyframes')!
  const list = JSON.parse(String(s.params!.kf)) as Kf[]
  const next = list.findIndex((k) => k.offset * s.duration >= ms)
  if (next < 1) return next ? list.at(-1)! : list[0]!
  const [a, b] = [list[next - 1]!, list[next]!]
  const q = (ms / s.duration - a.offset) / (b.offset - a.offset)
  const mix = (p: 'y' | 'sx') => (a[p] ?? 0) + ((b[p] ?? 0) - (a[p] ?? 0)) * q
  return { offset: ms / s.duration, y: mix('y'), sx: mix('sx') }
}

describe('data film', () => {
  it('every kind survives save and reopen unchanged', () => {
    for (const kind of FILM_KINDS)
      for (const portrait of [false, true]) {
        const { doc } = film(cities, { kind, portrait })
        const text = serializeDoc(doc)
        expect(serializeDoc(parseGladOfficeFile(text))).toBe(text)
        expect(doc.kind).toBe('video')
        expect(doc.pages.map((p) => p.name)).toEqual(['Opening', 'Chart', 'Closing'])
      }
  })

  it('a race ranks by the value of the moment', () => {
    const page = chart(cities, { kind: 'race', seconds: 20 })
    const [lisbon, porto] = [group(page, 'Lisbon'), group(page, 'Porto')]
    // as drawn: 2023
    expect(lisbon.y).toBeLessThan(porto.y)
    const run = steps(part(lisbon, 'Value')[0]!).find((a) => a.effect === 'count-up')!
    const mid = run.at! + run.duration / 2
    expect(porto.y + at(porto, mid).y!).toBeLessThan(lisbon.y + at(lisbon, mid).y!)
  })

  it('a race of many periods stays within a step and its places settle', () => {
    const periods = Array.from({ length: 60 }, (_, i) => String(1960 + i))
    const names = Array.from({ length: 15 }, (_, i) => `N${i}`)
    const values = names.map((_, n) => periods.map((_, p) => 50 + 40 * Math.sin(n * 2 + p * 0.9)))
    const page = chart({ names, periods, values }, { kind: 'race', seconds: 180 })
    for (const el of every(page.elements))
      for (const s of steps(el))
        if (s.effect === 'keyframes')
          expect(JSON.parse(String(s.params!.kf)).length).toBeLessThanOrEqual(64)
    const last = names.map((_, n) => values[n]!.at(-1)!)
    const first = group(page, names[last.indexOf(Math.max(...last))]!)
    expect(at(first, 1e6).y ?? 0).toBeCloseTo(0, 0)
  })

  it("ties keep the table's order", () => {
    const page = chart(cities, { kind: 'race' })
    expect(group(page, 'Porto').y).toBeLessThan(group(page, 'Faro').y)
  })

  it("the running value ends on the element's text", () => {
    for (const kind of FILM_KINDS) {
      const page = chart(cities, { kind })
      const counts = buildTimeline(page).auto.filter((s) => s.count)
      expect(counts.length).toBeGreaterThan(0)
      const texts = new Map(every(page.elements).map((el) => [el.id, el]))
      for (const s of counts)
        expect(countFrame(s.count!, s.duration, s.duration)).toBe(
          (texts.get(s.id) as TextElement).text,
        )
    }
  })

  it('negative bars grow left of the zero line', () => {
    const page = chart(
      { ...cities, values: [[4, 2, -5], ...cities.values.slice(1)] },
      { kind: 'race' },
    )
    const line = page.elements.find((el) => el.name === 'Zero line')!
    const lisbon = group(page, 'Lisbon')
    const bars = part(lisbon, 'Bar')
    expect(bars).toHaveLength(2)
    const negative = bars[1]!
    expect(lisbon.x + negative.x + negative.width).toBeCloseTo(line.x + 1, 0)
    expect(part(lisbon, 'Value')[0]!.text).toBe('−5')
  })

  it('a gap is bridged and said', () => {
    const plan = filmPlan(
      { ...cities, values: [[4, null, 6], ...cities.values.slice(1)] },
      { kind: 'race' },
    )
    expect(plan.table.values[0]).toEqual([4, 5, 6])
    expect(plan.notices).toEqual([{ code: 'gaps', n: 1 }])
  })

  it('60 periods at most, the last kept', () => {
    const periods = Array.from({ length: 130 }, (_, i) => String(1890 + i))
    const plan = filmPlan(
      { names: ['A', 'B'], periods, values: [periods.map(Number), periods.map(() => 1)] },
      { kind: 'race' },
    )
    expect(plan.table.periods.length).toBeLessThanOrEqual(60)
    expect(plan.table.periods.at(-1)).toBe('2019')
    expect(plan.notices).toEqual([{ code: 'periods', n: 3 }])
  })

  it('more names than a kind takes: the largest of the last period', () => {
    const names = Array.from({ length: 20 }, (_, i) => `N${i}`)
    const table = { names, periods: ['1', '2'], values: names.map((_, i) => [1, i]) }
    const plan = filmPlan(table, { kind: 'columns' })
    expect(plan.table.names).toEqual(names.slice(8))
    expect(plan.notices).toEqual([{ code: 'names', n: 12, of: 20 }])
    const ring = filmPlan(table, { kind: 'ring' })
    expect(ring.table.names).toHaveLength(8)
    expect(ring.table.names.at(-1)).toBe('Other')
    expect(ring.table.values.flat().reduce((a, b) => a! + b!, 0)).toBe(190)
  })

  it('one period grows and holds', () => {
    const page = chart({ ...cities, periods: [''], values: [[4], [1], [2]] }, { kind: 'race' })
    const bar = part(group(page, 'Lisbon'), 'Bar')[0]!
    expect(at(bar, 0).sx).toBe(0)
    expect(at(bar, 1e6).sx).toBe(1)
    expect(page.elements.some((el) => el.name === 'Period')).toBe(false)
  })

  it('a column stands only where its name has values', () => {
    const table = {
      names: ['A', 'B'],
      periods: ['1', '2'],
      values: [
        [10, null],
        [null, 20],
      ],
    }
    const page = chart(table, { kind: 'columns' })
    const said = page.elements.filter((el) => el.name === 'Value') as TextElement[]
    const listOf = (el: TextElement) =>
      JSON.parse(String(steps(el).find((s) => s.effect === 'count-up')!.params!.kf)) as string[]
    expect(said.map((el) => el.text)).toEqual(['–', '20'])
    expect(said.map((el) => listOf(el)[0])).toEqual(['10', '–'])
  })

  it('every period and its value show, however short', () => {
    const periods = Array.from({ length: 60 }, (_, i) => String(1960 + i))
    const values = [periods.map((_, i) => (i === 30 ? 100 : 0)), periods.map(() => 10)]
    const page = chart({ names: ['A', 'B'], periods, values }, { kind: 'race', seconds: 10 })
    const listOf = (el: CanvasElement) =>
      JSON.parse(String(steps(el).find((s) => s.effect === 'count-up')!.params!.kf)) as string[]
    expect(listOf(part(group(page, 'A'), 'Value')[0]!)).toContain('100')
    const shown = listOf(page.elements.find((el) => el.name === 'Period')!)
    expect(new Set(shown).size).toBeGreaterThanOrEqual(59)
  })

  it('a line needs two periods', () => {
    const one = { names: ['A'], periods: ['2020'], values: [[3]] }
    expect(filmPlan(one, { kind: 'line' }).problem).toBe('no-periods')
    const two = { names: ['A', 'B'], periods: ['2020'], values: [[3], [4]] }
    expect(filmPlan(two, { kind: 'line' }).problem).toBe('no-periods')
    expect(filmPlan(one, { kind: 'race' }).problem).toBe('no-names')
    // one column of values: the line goes along its labels
    const column = { names: ['A', 'B'], periods: [''], values: [[3], [4]] }
    expect(filmPlan(column, { kind: 'line' }).table.periods).toEqual(['A', 'B'])
  })

  it('a ring refuses negative values', () => {
    const table = { names: ['A', 'B'], periods: ['2020'], values: [[3], [-1]] }
    expect(filmPlan(table, { kind: 'ring' }).problem).toBe('negative')
    expect(() => film(table, { kind: 'ring' })).toThrow('negative')
    expect(filmPlan({ ...table, values: [[0], [0]] }, { kind: 'ring' }).problem).toBe('empty')
  })

  it('the scenes last what was asked', () => {
    const total = (seconds?: number) =>
      film(cities, { kind: 'line', ...(seconds ? { seconds } : {}) }).doc.pages.reduce(
        (sum, p) => sum + p.advanceAfter!,
        0,
      )
    expect(total(25)).toBe(25_000)
    expect(total()).toBe(14_000)
    expect(total(2)).toBe(10_000)
    for (const kind of FILM_KINDS)
      for (const el of every(chart(cities, { kind, seconds: 10 }).elements))
        for (const s of steps(el))
          expect(s.at! + s.duration).toBeLessThanOrEqual(10_000 - 2400 - 3200)
  })

  it('a race starts with every name on a place of its own', () => {
    // four names whose places change at once
    const periods = Array.from({ length: 60 }, (_, i) => String(1950 + i))
    const names = ['A', 'B', 'C', 'D']
    const values = names.map((_, n) => periods.map((_, i) => 10 + ((n * 3 + i * (n + 1)) % 7) / 10))
    const page = chart({ names, periods, values }, { kind: 'race' })
    const rows = names.map((name) => group(page, name))
    const tops = rows.map((g) => g.y + at(g, 500).y!).sort((a, b) => a - b)
    const pitch = rows[0]!.height
    tops.slice(1).forEach((y, i) => expect(y - tops[i]!).toBeCloseTo(pitch, 0))
  })

  it('a ring closes on names of its own, with their shares when that is what it has', () => {
    const closing = (table: FilmTable, options: Partial<FilmOptions> = {}) =>
      (film(table, { kind: 'ring', ...options }).doc.pages[2]!.elements as TextElement[]).map(
        (el) => el.name,
      )
    const names = Array.from({ length: 20 }, (_, i) => `Name ${i}`)
    const many = { names, periods: ['2024'], values: names.map((_, i) => [30 - i]) }
    expect(closing(many)).toContain('Name 0')
    expect(closing(many)).not.toContain('Other')
    const parts = { names: ['Wind', 'Sun'], periods: ['2024'], values: [[60], [40]] }
    const texts = film(parts, { kind: 'ring' }).doc.pages[2]!.elements.map((el) =>
      el.type === 'text' ? el.text : '',
    )
    expect(texts).toContain('60.0%')
  })

  it('values follow the locale', () => {
    const write = (values: number[], locale: string, unit = {}) =>
      filmNumber(values, unit, locale)(values[0]!)
    expect(write([1_234_567], 'en-US')).toBe('1.23M')
    expect(write([1_234_567], 'zh-CN')).toBe('123万')
    expect(write([1234.5], 'de-DE', { suffix: ' €', decimals: 2 })).toBe('1.234,50 €')
    expect(write([-0.25], 'en-US', { percent: true, decimals: 0 })).toBe('−25%')
    expect(write([0.0004, -0.0002], 'en-US', { decimals: 4 })).toBe('0.0004')
    expect(write([0.0004, -0.0002], 'en-US')).toBe('0.0004')
    // small values beside large ones still say something
    expect(write([40_000, 3e9], 'en-US')).toBe('40.0K')
    expect(filmNumber([3e6], {}, 'en-US')(2e6, true)).toBe('2M')
  })

  it('a style changes colours and font, and nothing else', () => {
    const luminance = (hex: string) =>
      [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0)
    const contrast = (a: string, b: string) => {
      const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
      return (x! + 0.05) / (y! + 0.05)
    }
    const old = [LOOK.ground, LOOK.ink, LOOK.muted, LOOK.line, ...[0, 1, 2].map(colourOf)]
    const bare = (page: Page) =>
      JSON.stringify(page).replace(/"(fill|stroke|color|background|fontFamily)":"[^"]*"/g, '')
    for (const kind of ['race', 'line', 'ring'] as const) {
      const plain = chart(cities, { kind })
      expect(plain.background).toBe(LOOK.ground)
      for (const style of FILM_STYLES.slice(1)) {
        const page = chart(cities, { kind, style })
        const text = JSON.stringify(page)
        for (const colour of [...old, LOOK.font]) expect(text).not.toContain(`"${colour}"`)
        if (kind !== 'ring') expect(bare({ ...page, id: plain.id })).toBe(bare(plain))
        for (const el of every(page.elements))
          if (el.type === 'text' && kind !== 'line')
            expect(
              contrast(el.color as string, page.background as string),
              `${style} ${el.name}`,
            ).toBeGreaterThan(el.name === 'Period' ? 3 : 4.5)
      }
    }
  })

  it('a film made again keeps what was added to it', () => {
    const { doc } = film(cities, { kind: 'race', style: 'swiss', seconds: 30, portrait: true })
    const [opening, page, closing] = doc.pages as [Page, Page, Page]
    const [below, above] = [createText({ text: 'below' }), createText({ text: 'above' })]
    // a bar grouped with a note of one's own
    const mixed = createGroup({ children: [group(page, 'Porto'), createText({ text: 'note' })] })
    const extra = { ...opening, id: 'mine', elements: [] }
    const edited = parseGladOfficeFile(
      serializeDoc({
        ...doc,
        film: { grain: 0.2 },
        pages: [
          { ...opening, advanceAfter: 5000 },
          extra,
          {
            ...page,
            elements: [below, ...page.elements.filter((el) => el.name !== 'Porto'), above, mixed],
          },
          closing,
        ],
      }),
    )
    const made = filmOf(edited)!
    expect(made).toEqual({
      kind: 'race',
      style: 'swiss',
      title: 'Stays',
      seconds: 30,
      portrait: true,
    })
    const table = { ...cities, names: ['Lisbon', 'Porto', 'Braga'] }
    const again = dataFilm(table, { ...made, kind: 'columns', locale: 'en-US' }, edited).doc
    expect(again.id).toBe(edited.id)
    expect(again.film).toEqual({ grain: 0.2 })
    expect(again.pages.map((p) => p.advanceAfter)).toEqual([5000, 2400, 30_000 - 5600, 3200])
    expect(again.pages[1]).toEqual(edited.pages[1])
    const els = again.pages[2]!.elements
    const said = every(els).flatMap((el) => (el.type === 'text' ? [el.text] : []))
    expect((els[0] as TextElement).text).toBe('below')
    expect((els.at(-2) as TextElement).text).toBe('above')
    expect(said.at(-1)).toBe('note')
    expect(said).toContain('Braga')
    expect(said).not.toContain('Faro')
    expect(said.filter((t) => t === 'Porto')).toHaveLength(1)
    // and again
    expect(filmOf(parseGladOfficeFile(serializeDoc(again)))).toMatchObject({ kind: 'columns' })
    const ids = again.pages.flatMap((p) => every(p.elements).map((el) => `${p.id} ${el.id}`))
    expect(new Set(ids).size).toBe(ids.length)
    expect(filmOf({ ...doc, pages: [extra] })).toBeNull()
    expect(filmOf({ ...doc, width: 1080, height: 1080 })).toBeNull()
  })

  it('what the reading left out is said', () => {
    const plan = filmPlan(
      { ...cities, left: { hidden: 2, totals: 0, summed: 3, unnamed: 1 } },
      { kind: 'race' },
    )
    expect(plan.notices).toEqual([
      { code: 'hidden', n: 2 },
      { code: 'summed', n: 3 },
      { code: 'unnamed', n: 1 },
    ])
  })
})
