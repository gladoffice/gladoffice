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
import { createSolarTerms } from './solar-terms'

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

  it('the solar terms match their vectors and no other day is a term day', () => {
    const st = createSolarTerms(read('solar-terms-1901-2100.json'))
    const { vectors } = read('vectors/solar-terms.vectors.json') as {
      vectors: [string, number][]
    }
    expect(vectors).toHaveLength(4800)
    const termDays = new Set<string>()
    for (const [g, k] of vectors) {
      const [y, m, d] = g.split('-').map(Number) as [number, number, number]
      expect([st.termOf(y, m, d), st.termDay(y, k)], g).toEqual([k, d])
      termDays.add(g)
    }
    for (let t = Date.UTC(1901, 0, 1); t <= Date.UTC(2100, 11, 31); t += 86400000) {
      const g = new Date(t).toISOString().slice(0, 10)
      if (termDays.has(g)) continue
      const [y, m, d] = g.split('-').map(Number) as [number, number, number]
      if (st.termOf(y, m, d) !== -1) expect(g).toBe('not a term day')
    }
    // Start of Winter 2026 on 7 November; 1979's Major Cold on its published day (computed 23:59:55 CST the day before)
    expect(st.termOf(2026, 11, 7)).toBe(20)
    expect(st.termDay(1979, 1)).toBe(21)
    expect([st.termDay(1900, 0), st.termDay(2101, 0)]).toEqual([null, null])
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
    // every movable occasion has its series
    const movable = (readOccasions() as { id: string; dates?: object }[]).filter((o) => o.dates)
    expect(movable.map((o) => o.id).filter((id) => !data.occasions[id])).toEqual([])
    // the vocabulary's 2026-2030 dates agree with the data up to the occasion's last year
    // in it; after that (Vesak: the UN publishes its date each spring) they are provisional
    for (const o of readOccasions() as { id: string; dates?: Record<string, string[]> }[]) {
      if (!o.dates) continue
      let last = data.to
      while (last > data.from && occasionDates(data, o.id, last).length === 0) last--
      for (const [y, list] of Object.entries(o.dates))
        if (Number(y) <= last)
          expect(occasionDates(data, o.id, Number(y)), `${o.id} ${y}`).toEqual(list)
    }
  })

  it("Tết shares the Chinese New Year date rule, Seollal uses Korean dates, and Onam follows Kerala's calendar", () => {
    const data = read('occasion-dates-1901-2100.json')
    for (let year = data.from; year <= data.to; year++) {
      expect(occasionDates(data, 'tet', year), String(year)).toEqual(
        occasionDates(data, 'chinese-new-year', year),
      )
    }
    expect(occasionDates(data, 'seollal', 2027)).toEqual(['02-07'])
    expect(occasionDates(data, 'seollal', 2028)).toEqual(['01-27'])
    expect(occasionDates(data, 'onam', 2025)).toEqual(['09-05'])
    expect(occasionDates(data, 'onam', 2026)).toEqual(['08-26'])
    expect(occasionDates(data, 'onam', 2027)).toEqual(['09-12'])
  })

  it('the seven occasions from official lists start in their first year and leave doubtful years out', () => {
    const data = read('occasion-dates-1901-2100.json')
    const has = (id: string, y: number) => occasionDates(data, id, y).length > 0
    const first = (id: string) => {
      let y = data.from
      while (y <= data.to && !has(id, y)) y++
      return y
    }
    // Earth Hour 2007 (Sydney) - 2030 (WWF's published list)
    expect(first('earth-hour')).toBe(2007)
    expect(occasionDates(data, 'earth-hour', 2025)).toEqual(['03-22'])
    expect(has('earth-hour', 2031)).toBe(false)
    // Vesak: the UN's published dates, 2003-2026, none where the UN date is unknown
    expect(first('vesak')).toBe(2003)
    expect(occasionDates(data, 'vesak', 2015)).toEqual(['06-01'])
    expect(occasionDates(data, 'vesak', 2026)).toEqual(['05-01'])
    for (const y of [2004, 2005, 2008, 2009, 2011, 2027])
      expect(has('vesak', y), `vesak ${y}`).toBe(false)
    // Loy Krathong 1914-2100 without the years whose extra month is in doubt
    expect(first('loy-krathong')).toBe(1914)
    for (const y of [1944, 2042, 2061, 2066, 2074, 2077, 2082, 2085, 2096])
      expect(has('loy-krathong', y), `loy-krathong ${y}`).toBe(false)
    expect(occasionDates(data, 'loy-krathong', 2015)).toEqual(['11-25'])
    // the panchang festivals cover the whole range (Government of India: Diwali 2024 on 31 October)
    for (const id of ['holi', 'diwali', 'sharad-navratri', 'makar-sankranti'])
      expect([first(id), has(id, 2100)], id).toEqual([1901, true])
    expect(occasionDates(data, 'diwali', 2024)).toEqual(['10-31'])
  })
})
