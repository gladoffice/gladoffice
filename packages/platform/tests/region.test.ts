// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Settings › Region (owner decision, 2026-12-07)
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  learnSystemRegion,
  paperForRegion,
  region,
  REGION_KEY,
  regionLocale,
  writtenDate,
} from '../src/region'
import {
  chooseDefaultPaper,
  chooseRegion,
  DEFAULT_PAPER_KEY,
  defaultPaper,
  PAPER_SIZES,
  regionCodes,
} from '../src/region-settings'

let stored: Map<string, string>
const browser = (languages: string[], uiLang = 'en') => {
  vi.stubGlobal('navigator', { languages })
  vi.stubGlobal('document', { documentElement: { lang: uiLang, dataset: {} } })
}

beforeEach(() => {
  stored = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

it("the region follows the system, then the browser's languages, then the interface language", () => {
  browser(['en', 'de-DE', 'fr-FR'])
  expect(region()).toBe('DE')
  browser(['de', 'fr'], 'de')
  expect(region()).toBe('DE')
  browser([], 'en')
  expect(region()).toBe('US')
  browser([], 'zh-TW')
  expect(region()).toBe('TW')
  // the desktop app's regional format: English Windows with German formats
  learnSystemRegion('de_DE.UTF-8')
  browser(['en-US'])
  expect(region()).toBe('DE')
  learnSystemRegion('en-GB')
  expect(region()).toBe('GB')
  // macOS: English with the region set apart
  learnSystemRegion('en_US@rg=chzzzz')
  expect(region()).toBe('CH')
  learnSystemRegion(null)
  expect(region()).toBe('US')
})

it('a stored region wins and an unknown one is ignored', () => {
  browser(['en-US'])
  stored.set(REGION_KEY, 'CH')
  expect(region()).toBe('CH')
  for (const unknown of ['EU', 'ZZ', 'xx', 'Germany']) {
    stored.set(REGION_KEY, unknown)
    expect(region()).toBe('US')
  }
  stored.delete(REGION_KEY)
  // storage that refuses a choice keeps it for the visit, over an older saved one (shell.md,
  // Settings)
  let saved: string | null = 'CA'
  vi.stubGlobal('localStorage', {
    getItem: () => saved,
    setItem: () => {
      throw new Error('blocked')
    },
    removeItem: () => void (saved = null),
  })
  chooseRegion('DE')
  expect(region()).toBe('DE')
  chooseRegion('US')
  expect(region()).toBe('US')
  expect(regionCodes()).toContain('DE')
  expect(regionCodes()).not.toContain('UN')
  expect(regionCodes().length).toBeGreaterThan(240)
})

it("an editor frame reads the shell's refused Region choice, not its own document's", () => {
  browser(['en-US'])
  // the shell marks a choice storage refused on its own root; the frame's root has no mark
  vi.stubGlobal('top', { document: { documentElement: { dataset: { region: 'DE' } } } })
  expect(region()).toBe('DE')
  vi.stubGlobal('top', { document: { documentElement: { dataset: {} } } })
  expect(region()).toBe('US')
})

it('Letter regions print on Letter and the rest on A4', () => {
  for (const code of ['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'PR'])
    expect(paperForRegion(code)).toBe('Letter')
  for (const code of ['GB', 'DE', 'CN', 'JP', 'AU', 'IN', 'BR'])
    expect(paperForRegion(code)).toBe('A4')
})

it('Region default follows the region', () => {
  browser(['en-US'])
  expect(defaultPaper().key).toBe('letter')
  stored.set(REGION_KEY, 'DE')
  expect(defaultPaper()).toMatchObject({ key: 'a4', w: 11906, h: 16838 })
  stored.set(DEFAULT_PAPER_KEY, 'tabloid-xl')
  expect(defaultPaper().key).toBe('a4')
  chooseDefaultPaper('legal')
  expect(stored.get(DEFAULT_PAPER_KEY)).toBe('legal')
  expect(defaultPaper()).toMatchObject({ key: 'legal', w: 12240, h: 20160 })
  chooseDefaultPaper('')
  expect(stored.has(DEFAULT_PAPER_KEY)).toBe(false)
  expect(defaultPaper().key).toBe('a4')
  expect(PAPER_SIZES.map((paper) => paper.key)).toEqual(
    expect.arrayContaining(['a4', 'letter', 'legal', 'a5', 'b5', 'executive']),
  )
})

it("a written date is Gregorian with Latin digits, in the document's language or the Region's", () => {
  browser(['en-US'])
  const date = new Date(2026, 11, 24, 9, 34, 5)
  const inRegion = (code: string) => {
    stored.set(REGION_KEY, code)
    return writtenDate(date)
  }
  expect(regionLocale('CH')).toBe('de-CH')
  expect(['US', 'DE', 'TH', 'IR'].map(inRegion)).toEqual([
    '12/24/2026',
    '24.12.2026',
    '24/12/2026',
    '2026/12/24',
  ])
  // the document's own language comes first; one Intl refuses gives the Region's
  expect(writtenDate(date, { dateStyle: 'long' }, 'fr-FR')).toBe('24 décembre 2026')
  expect(writtenDate(date, {}, 'x-none')).toBe('2026/12/24')
  // a plain space before AM, which every font has
  expect(writtenDate(date, { timeStyle: 'short' }, 'en-US')).toBe('9:34 AM')
})
