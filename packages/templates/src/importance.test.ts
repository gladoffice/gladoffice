// SPDX-License-Identifier: MIT
// The library's order: importance plus the occasion boost (template-semantics.md,
// Importance and the library's order).
import { describe, expect, it } from 'vitest'
import { readOccasions } from '../scripts/occasion-names.mjs'
import calendar from './occasion-calendar.json'
import {
  DEFAULT_IMPORTANCE,
  OCCASION_TIERS,
  occasionBoost,
  rankTemplates,
  templateScore,
  userRegion,
} from './importance'

/** a local date: the boost counts the user's own days */
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 15, 30)
const major = OCCASION_TIERS.major
const normal = OCCASION_TIERS.normal

describe('occasion boost', () => {
  it('the boost is 0 beyond the lead window and at its edge', () => {
    expect(occasionBoost('christmas', day(2026, 11, 12))).toBe(0) // 43 days
    expect(occasionBoost('christmas', day(2026, 11, 13))).toBe(0) // 42 days = L
  })

  it('the boost grows as the occasion comes near', () => {
    // 21 days of 42: B × 0.5^1.5
    expect(occasionBoost('christmas', day(2026, 12, 4))).toBeCloseTo(major.boost * 0.5 ** 1.5, 9)
    const week = occasionBoost('christmas', day(2026, 12, 18))
    expect(week).toBeCloseTo(major.boost * (1 - 7 / 42) ** 1.5, 9)
    expect(week).toBeGreaterThan(occasionBoost('christmas', day(2026, 12, 4)))
    expect(occasionBoost('christmas', day(2026, 12, 24))).toBeLessThan(major.boost)
  })

  it('the boost is full on the day and on every day of a multi-day occasion', () => {
    expect(occasionBoost('christmas', day(2026, 12, 25))).toBe(major.boost)
    // Hanukkah 2026: 5-12 December (8 days), a normal occasion
    expect(occasionBoost('hanukkah', day(2026, 12, 5))).toBe(normal.boost)
    expect(occasionBoost('hanukkah', day(2026, 12, 12))).toBe(normal.boost)
    // Ramadan 2030 begins on 26 December and runs into 2031
    expect(occasionBoost('ramadan', day(2031, 1, 10))).toBe(normal.boost)
  })

  it('the boost is 0 from the day after an occasion ends', () => {
    expect(occasionBoost('christmas', day(2026, 12, 26))).toBe(0)
    expect(occasionBoost('hanukkah', day(2026, 12, 13))).toBe(0)
  })

  it('Chinese New Year 2027 is boosted from its lunar date', () => {
    expect(occasionBoost('chinese-new-year', day(2027, 2, 6))).toBe(major.boost)
    expect(occasionBoost('chinese-new-year', day(2027, 1, 6))).toBeCloseTo(
      major.boost * (1 - 31 / 42) ** 1.5,
      9,
    )
    // 15 days, to the Lantern Festival on 20 February
    expect(occasionBoost('chinese-new-year', day(2027, 2, 20))).toBe(major.boost)
    expect(occasionBoost('chinese-new-year', day(2027, 2, 21))).toBe(0)
  })

  it('Eid al-Fitr is boosted from its Umm al-Qura date', () => {
    // 1 Shawwal 1448 = 9 March 2027; three days
    expect(occasionBoost('eid-al-fitr', day(2027, 3, 8))).toBeGreaterThan(0)
    expect(occasionBoost('eid-al-fitr', day(2027, 3, 8))).toBeLessThan(major.boost)
    expect(occasionBoost('eid-al-fitr', day(2027, 3, 9))).toBe(major.boost)
    expect(occasionBoost('eid-al-fitr', day(2027, 3, 11))).toBe(major.boost)
    expect(occasionBoost('eid-al-fitr', day(2027, 3, 12))).toBe(0)
  })

  it('a regional occasion outside its region gets half the boost', () => {
    // Chuseok 2026 begins on 24 September, kept in Korea
    expect(occasionBoost('chuseok', day(2026, 9, 24), 'KR')).toBe(normal.boost)
    expect(occasionBoost('chuseok', day(2026, 9, 24), 'US')).toBe(normal.boost / 2)
    expect(occasionBoost('chuseok', day(2026, 9, 24))).toBe(normal.boost / 2)
    // an occasion without regions is kept everywhere
    expect(occasionBoost('christmas', day(2026, 12, 25), 'JP')).toBe(major.boost)
  })

  it("Canada's Thanksgiving is October's, elsewhere November's", () => {
    // 2026: Canada 12 October, the United States 26 November
    expect(occasionBoost('thanksgiving', day(2026, 10, 12), 'CA')).toBe(major.boost)
    expect(occasionBoost('thanksgiving', day(2026, 10, 12), 'US')).toBe(0) // 45 days ahead
    expect(occasionBoost('thanksgiving', day(2026, 11, 26), 'US')).toBe(major.boost)
    expect(occasionBoost('thanksgiving', day(2026, 11, 26), 'CA')).toBe(0)
    expect(occasionBoost('thanksgiving', day(2026, 11, 26), 'FR')).toBe(major.boost / 2)
    // Cyber Monday: the Monday after
    expect(occasionBoost('cyber-monday', day(2026, 11, 30))).toBe(major.boost)
  })

  it("Mothering Sunday is Mother's Day in the United Kingdom", () => {
    // 2026: Mothering Sunday 15 March, the second Sunday of May 10 May
    expect(occasionBoost('mothers-day', day(2026, 3, 15), 'GB')).toBe(major.boost)
    expect(occasionBoost('mothers-day', day(2026, 3, 15), 'US')).toBe(0)
    expect(occasionBoost('mothers-day', day(2026, 5, 10), 'US')).toBe(major.boost)
    expect(occasionBoost('mothers-day', day(2026, 5, 10), 'GB')).toBe(0)
    // western and Orthodox Easter (5 and 12 April 2026): each is a start
    expect(occasionBoost('easter', day(2026, 4, 12))).toBe(major.boost)
  })

  it('an unknown occasion has no boost', () => {
    expect(occasionBoost('no-such-day', day(2026, 12, 25))).toBe(0)
  })
})

describe('the library order', () => {
  const today = day(2026, 12, 25)

  it('a template with several occasions takes the largest boost', () => {
    const t = { id: 't', category: 'poster', occasions: ['world-snake-day', 'christmas'] }
    expect(templateScore(t, today)).toBe(DEFAULT_IMPORTANCE + major.boost)
  })

  it('a template without importance counts as 50', () => {
    expect(DEFAULT_IMPORTANCE).toBe(50)
    expect(templateScore({}, day(2026, 6, 1))).toBe(50)
    expect(templateScore({ importance: 0 }, day(2026, 6, 1))).toBe(0)
  })

  it('the library orders by importance plus boost, ties newest first then by file name', () => {
    // the catalogue order (newest first, then file name) is the index order
    const index = [
      { id: 'a', category: 'poster' },
      { id: 'b', category: 'poster', importance: 90 },
      { id: 'c', category: 'poster', occasions: ['christmas'] },
      { id: 'd', category: 'poster', importance: 60 },
      { id: 'e', category: 'poster' },
    ]
    const ids = (date: Date) => rankTemplates(index, date).map((t) => t.id)
    // far from Christmas: 90, 60, then the 50s in catalogue order
    expect(ids(day(2026, 6, 1))).toEqual(['b', 'd', 'a', 'c', 'e'])
    // on Christmas c is 90 too: b stays ahead (newer), d drops below c
    expect(ids(today)).toEqual(['b', 'c', 'd', 'a', 'e'])
    // the same tie the other way round in the catalogue
    const swapped = [index[2]!, index[1]!]
    expect(rankTemplates(swapped, today).map((t) => t.id)).toEqual(['c', 'b'])
    // the input is not changed
    expect(index.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('the region comes from the browser language, else the interface language', () => {
    expect(userRegion('en-CA', 'en')).toBe('CA')
    expect(userRegion('en', 'zh-TW')).toBe('TW')
    expect(userRegion('fr', 'fr')).toBeUndefined()
    expect(userRegion('', '')).toBeUndefined()
    expect(userRegion('not a tag', 'pt-BR')).toBe('BR')
  })

  it("the occasion calendar is the vocabulary's", () => {
    const rows = readOccasions() as {
      id: string
      tier: string
      date?: string
      days?: number
      regions?: string[]
      regionDates?: Record<string, number>
    }[]
    expect(calendar).toEqual(
      Object.fromEntries(
        rows.map(({ id, tier, date, days, regions, regionDates }) => [
          id,
          JSON.parse(JSON.stringify({ tier, date, days, regions, regionDates })),
        ]),
      ),
    )
  })
})
