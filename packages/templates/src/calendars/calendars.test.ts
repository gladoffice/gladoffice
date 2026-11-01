// SPDX-License-Identifier: MIT
// The calendars behind the movable occasions (template-semantics.md, Occasions, Movable
// dates): the compact data decoded and checked against its test vectors.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readOccasions } from '../../scripts/occasion-names.mjs'
import { createChineseLunar } from './chinese-lunar'
import { createHijri } from './hijri-umalqura'
import { occasionDates } from './occasion-dates'

const DIR = join(__dirname, '..', '..', 'occasions', 'calendars')
const read = (file: string) => JSON.parse(readFileSync(join(DIR, file), 'utf8'))

describe('calendars 1901-2100', () => {
  it('the Chinese lunisolar calendar matches its vectors both ways', () => {
    const cn = createChineseLunar(read('chinese-lunar-1901-2100.json'))
    const { vectors } = read('vectors/chinese-lunar.vectors.json') as {
      vectors: [string, number, number, number][]
    }
    expect(vectors.length).toBeGreaterThan(4000)
    for (const [g, month, leap, day] of vectors) {
      const [y, m, d] = g.split('-').map(Number) as [number, number, number]
      const r = cn.toLunar(y, m, d)
      expect(r && [r.month, r.leap, r.day], g).toEqual([month, !!leap, day])
      expect(cn.toGregorian(r!.year, month, day, !!leap), g).toBe(g)
    }
  })

  it('the Umm al-Qura calendar matches its vectors both ways and has no dates outside 1356-1500', () => {
    const hj = createHijri(read('hijri-umalqura-1356-1500.json'))
    const { vectors } = read('vectors/hijri-umalqura.vectors.json') as {
      vectors: [string, number, number, number][]
    }
    for (const [g, year, month, day] of vectors) {
      const [a, b, c] = g.split('-').map(Number) as [number, number, number]
      const r = hj.toHijri(a, b, c)
      expect(r && [r.year, r.month, r.day], g).toEqual([year, month, day])
      expect(hj.toGregorian(year, month, day), g).toBe(g)
    }
    expect(hj.toHijri(1937, 3, 13)).toBeNull()
    expect(hj.toHijri(2077, 11, 17)).toBeNull()
  })

  it('the movable occasion dates match their vectors and the vocabulary', () => {
    const data = read('occasion-dates-1901-2100.json')
    const vectors = read('vectors/occasion-dates.vectors.json') as Record<
      string,
      Record<string, string[]>
    >
    for (const [id, years] of Object.entries(vectors))
      for (let y = 1901; y <= 2100; y++)
        expect(occasionDates(data, id, y), `${id} ${y}`).toEqual(years[y] ?? [])
    // every movable occasion has its series but seven that need official lists (TODO.md)
    const movable = (readOccasions() as { id: string; dates?: object }[]).filter((o) => o.dates)
    expect(
      movable
        .map((o) => o.id)
        .filter((id) => !data.occasions[id])
        .sort(),
    ).toEqual([
      'diwali',
      'earth-hour',
      'holi',
      'loy-krathong',
      'makar-sankranti',
      'sharad-navratri',
      'vesak',
    ])
    for (const o of readOccasions() as { id: string; dates?: Record<string, string[]> }[])
      if (o.dates && data.occasions[o.id])
        for (const [y, list] of Object.entries(o.dates))
          expect(occasionDates(data, o.id, Number(y)), `${o.id} ${y}`).toEqual(list)
  })
})
