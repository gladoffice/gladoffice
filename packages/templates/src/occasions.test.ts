// SPDX-License-Identifier: MIT
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { occasionDateTerms, readOccasionNames, readOccasions } from '../scripts/occasion-names.mjs'

interface Occasion {
  id: string
  kind: string
  date?: string
  rule?: string
  dates?: Record<string, string[]>
  en: string
  zh: string
  humorous?: true
  tier: string
  days?: number
  regions?: string[]
  regionDates?: Record<string, number>
}
const KINDS = [
  'un',
  'international',
  'religious',
  'cultural',
  'seasonal',
  'awareness',
  'fun',
  'science',
  'commercial',
]
const valid = (mmdd: string) => {
  if (!/^\d\d-\d\d$/.test(mmdd)) return false
  const [m, d] = mmdd.split('-').map(Number)
  const day = new Date(Date.UTC(2024, m - 1, d))
  return day.getUTCMonth() === m - 1 && day.getUTCDate() === d
}

describe('occasions (template-semantics.md, Occasions)', () => {
  const rows = readOccasions() as Occasion[]

  it('the occasion vocabulary has a default for every calendar day and valid movable dates', () => {
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
    for (const r of rows) {
      expect(r.id, r.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(KINDS, r.id).toContain(r.kind)
      expect(r.en.trim(), r.id).not.toBe('')
      expect(r.zh.trim(), r.id).not.toBe('')
    }
    // 2024 is a leap year: each day gets one default, including 29 February
    const days: string[] = []
    for (let t = Date.UTC(2024, 0, 1); t < Date.UTC(2025, 0, 1); t += 86400000) {
      const d = new Date(t)
      days.push(
        `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
      )
    }
    expect(rows.slice(0, days.length).map((r) => r.date)).toEqual(days)
    for (const r of rows.slice(days.length).filter((r) => r.date)) {
      expect(days, r.id).toContain(r.date)
      expect(r.regions?.length, r.id).toBeGreaterThan(0)
    }
    for (const r of rows.filter((r) => !r.date)) {
      expect(r.rule?.trim(), r.id).toBeTruthy()
      expect(Object.keys(r.dates ?? {}), r.id).toEqual(['2026', '2027', '2028', '2029', '2030'])
      for (const list of Object.values(r.dates!)) {
        expect(list.length, r.id).toBeGreaterThan(0)
        for (const d of list) expect(valid(d), `${r.id} ${d}`).toBe(true)
      }
    }
  })

  it("every occasion has a tier, and the major ones are the owner's list", () => {
    const minorKinds = ['un', 'international', 'awareness', 'fun', 'science']
    for (const r of rows) {
      if (r.tier === 'major') continue
      expect(r.tier, r.id).toBe(minorKinds.includes(r.kind) ? 'minor' : 'normal')
    }
    expect(
      rows
        .filter((r) => r.tier === 'major')
        .map((r) => r.id)
        .sort(),
    ).toEqual(
      [
        'christmas',
        'chinese-new-year',
        'black-friday',
        'cyber-monday',
        'thanksgiving',
        'eid-al-fitr',
        'diwali',
        'easter',
        'halloween',
        'valentines-day',
        'mothers-day',
        'fathers-day',
        'new-years-day',
        'new-years-eve',
      ].sort(),
    )
  })

  it('multi-day occasions name their length', () => {
    const days = Object.fromEntries(rows.filter((r) => 'days' in r).map((r) => [r.id, r.days]))
    for (const [id, n] of Object.entries(days))
      expect(Number.isInteger(n) && n! >= 2, id).toBe(true)
    expect(days).toMatchObject({
      'chinese-new-year': 15,
      ramadan: 30,
      hanukkah: 8,
      diwali: 3,
      'eid-al-fitr': 3,
    })
  })

  it('regions and region dates name countries and date series', () => {
    const series = JSON.parse(
      readFileSync(
        join(__dirname, '..', 'occasions', 'calendars', 'occasion-dates-1901-2100.json'),
        'utf8',
      ),
    ).occasions as Record<string, unknown[]>
    const country = /^[A-Z]{2}$/
    for (const r of rows) {
      for (const code of r.regions ?? []) expect(code, r.id).toMatch(country)
      if (!r.regionDates) continue
      // a movable occasion with a series of its own for each named region
      expect(r.dates, r.id).toBeDefined()
      for (const [code, k] of Object.entries(r.regionDates)) {
        expect(code, r.id).toMatch(country)
        expect(k > 0 && k < series[r.id]!.length, `${r.id} ${code}`).toBe(true)
      }
    }
    expect(rows.find((r) => r.id === 'thanksgiving')).toMatchObject({
      regions: ['US', 'CA'],
      regionDates: { CA: 1 },
    })
    expect(rows.find((r) => r.id === 'mothers-day')?.regionDates).toEqual({ GB: 1, IE: 1 })
  })

  const regional = {
    tet: { regions: ['VN'] },
    seollal: { regions: ['KR'] },
    juneteenth: { regions: ['US'], date: '06-19' },
    'cinco-de-mayo': { regions: ['MX', 'US'], date: '05-05' },
    'bastille-day': { regions: ['FR'], date: '07-14' },
    onam: { regions: ['IN'] },
    yalda: { regions: ['IR'], date: '12-21' },
  }

  it('regional occasions have their dates, regions and names in every lexicon language', () => {
    const names = readOccasionNames() as Record<string, Record<string, string[]>>
    const languages = readdirSync(join(__dirname, '..', 'lexicon'))
      .filter((file) => file.endsWith('.json') && file !== 'concepts.json')
      .map((file) => file.slice(0, -5))
    expect(Object.keys(names).sort()).toEqual([...languages, 'zh-TW'].sort())
    for (const [id, expected] of Object.entries(regional)) {
      expect(
        rows.find((r) => r.id === id),
        id,
      ).toMatchObject(expected)
      for (const [lang, table] of Object.entries(names)) {
        expect(table[id]?.[0]?.trim(), `${id} ${lang}`).toBeTruthy()
      }
    }
  })

  it('marks the humorous occasions, which may take a novelty style as their primary website', () => {
    expect(rows.filter((r) => 'humorous' in r && r.humorous !== true)).toEqual([])
    expect(
      rows
        .filter((r) => r.humorous)
        .map((r) => r.id)
        .sort(),
    ).toEqual([
      'april-fools-day',
      'dance-like-a-chicken-day',
      'festivus',
      'international-strange-music-day',
      'international-talk-like-a-pirate-day',
      'lost-sock-memorial-day',
      'tell-a-joke-day',
    ])
  })

  it('every occasion names its primary website, with related websites for the new regional occasions', () => {
    const dir = join(__dirname, '..')
    const primaries = JSON.parse(
      readFileSync(join(dir, 'occasions', 'primaries.json'), 'utf8'),
    ) as Record<string, string>
    expect(Object.keys(primaries).sort()).toEqual(rows.map((r) => r.id).sort())
    for (const [occasion, id] of Object.entries(primaries)) {
      const file = join(dir, 'templates', `${id}.json`)
      expect(existsSync(file), `${occasion}: ${id}`).toBe(true)
      const t = JSON.parse(readFileSync(file, 'utf8')) as { category: string; occasions?: string[] }
      expect(t.category, id).toBe('website')
      if (Object.hasOwn(regional, occasion)) expect(t.occasions ?? [], id).not.toContain(occasion)
      else expect(t.occasions, id).toContain(occasion)
    }
  })

  it('writes the date of an occasion as each language writes it', () => {
    expect(occasionDateTerms('12-25', 'en')).toEqual(
      expect.arrayContaining(['12-25', '12/25', 'dec 25', 'december 25', '25 december']),
    )
    expect(occasionDateTerms('12-25', 'zh')).toContain('12月25日')
    expect(occasionDateTerms('12-25', 'ja')).toContain('12月25日')
    expect(occasionDateTerms('12-25', 'ko')).toContain('12월 25일')
    expect(occasionDateTerms('12-25', 'fr')).toEqual(
      expect.arrayContaining(['25/12', '25 décembre']),
    )
    expect(occasionDateTerms('12-25', 'de')).toEqual(
      expect.arrayContaining(['25.12.', '25. dezember']),
    )
    // Gregorian also where the locale's own calendar differs, with Latin digits too
    expect(occasionDateTerms('12-25', 'fa')).toEqual(expect.arrayContaining(['25 دسامبر']))
    expect(occasionDateTerms('02-29', 'en')).toContain('february 29')
  })
})
