// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import { occasionDateTerms, readOccasions } from '../scripts/occasion-names.mjs'

interface Occasion {
  id: string
  kind: string
  date?: string
  rule?: string
  dates?: Record<string, string[]>
  en: string
  zh: string
  humorous?: true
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

  it('the occasion vocabulary has one occasion per calendar day and valid movable dates', () => {
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
    for (const r of rows) {
      expect(r.id, r.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(KINDS, r.id).toContain(r.kind)
      expect(r.en.trim(), r.id).not.toBe('')
      expect(r.zh.trim(), r.id).not.toBe('')
    }
    const fixed = rows.filter((r) => r.date)
    // 2024 is a leap year: every day of it, 29 February included, once
    const days = new Set<string>()
    for (let t = Date.UTC(2024, 0, 1); t < Date.UTC(2025, 0, 1); t += 86400000) {
      const d = new Date(t)
      days.add(
        `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
      )
    }
    expect(fixed.map((r) => r.date).sort()).toEqual([...days].sort())
    for (const r of rows.filter((r) => !r.date)) {
      expect(r.rule?.trim(), r.id).toBeTruthy()
      expect(Object.keys(r.dates ?? {}), r.id).toEqual(['2026', '2027', '2028', '2029', '2030'])
      for (const list of Object.values(r.dates!)) {
        expect(list.length, r.id).toBeGreaterThan(0)
        for (const d of list) expect(valid(d), `${r.id} ${d}`).toBe(true)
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
