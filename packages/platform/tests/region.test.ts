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
import { typedNumber } from '../src/digits'
import { readTypedNumber, typedNumberText } from '../src/typed-number'
import { cutText } from '../src/cut-text'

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

it('a comma before three digits groups thousands in a field where the Region groups with a comma', () => {
  const read = (text: string) => typedNumber(text)
  browser(['en-US'])
  expect(read('1,920')).toEqual({ value: 1920, rest: '' })
  expect(read('－１，９２０ px')).toEqual({ value: -1920, rest: 'px' })
  expect(read('1,234,567.5')?.value).toBe(1234567.5)
  // every other comma is a decimal mark
  expect(['0,500', '1,92', '1,9205', '1920,000'].map((text) => read(text)?.value)).toEqual([
    0.5, 1.92, 1.9205, 1920,
  ])
  stored.set(REGION_KEY, 'IN')
  expect(read('1,20,000')?.value).toBe(120000)
  for (const code of ['DE', 'FR', 'EG']) {
    stored.set(REGION_KEY, code)
    expect(read('1,920'), code).toEqual({ value: 1.92, rest: '' })
  }
})

it('a typed or pasted number is read as the Region writes it, or not at all', () => {
  browser(['en-US'])
  const read = (texts: string[]) => texts.map(readTypedNumber)
  expect(read(['12,500', '1,234,567', '980', '$ 5', '€ 5', '12%', '(5)', '−5', '007'])).toEqual([
    12500, 1234567, 980, 5, 5, 0.12, -5, -5, 7,
  ])
  // the Arabic marks mean what they are, whatever the Region writes
  expect(read(['١٬٢٣٤٫٥', '۱۲', '１２．５', ' 1.5 '])).toEqual([1234.5, 12, 12.5, 1.5])
  expect(read(['1,5', '1.234,50', '2.5.', 'x', '', '1/2'])).toEqual(Array(6).fill(null))

  stored.set(REGION_KEY, 'DE')
  expect(read(['1.234,50', '2,5', '1234,56', '1.234', '١٬٢٣٤٫٥'])).toEqual([
    1234.5, 2.5, 1234.56, 1234, 1234.5,
  ])
  expect(read(['1.5', '12,500.5'])).toEqual([null, null])
  for (const value of [1.234, -0.5, 1e21, 1.5e-7, 0])
    expect(readTypedNumber(typedNumberText(value)), String(value)).toBe(value)
  expect(typedNumberText(1.234)).toBe('1,234')
})

it('a cut text never ends in half an emoji', () => {
  expect([cutText('ab🙂', 3), cutText('ab🙂', 4), cutText('ab🙂c', 4)]).toEqual([
    'ab',
    'ab🙂',
    'ab🙂',
  ])
})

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

it("the first of the browser's languages decides the region, in every browser's default list", () => {
  // Firefox: intl.accept_languages of l10n-central; Chrome: IDS_ACCEPT_LANGUAGES of its locale
  // settings (none of its own for Malay); Safari: the first language with the system's region
  const lists: Record<string, string[]> = {
    US: ['en-US, en', 'en-US,en', 'en', 'en, eo', 'en-001, en'],
    CN: ['zh-CN, zh, zh-TW, zh-HK, en-US, en', 'zh-CN,zh', 'zh, en-US', 'zh-Hans, en-US'],
    TW: ['zh-tw, zh, en-us, en', 'zh-TW,zh,en-US,en', 'zh-Hant, en-US'],
    JP: ['ja, en-US, en', 'ja,en-US,en', 'ja-JP'],
    KR: ['ko-KR, ko, en-US, en', 'ko-KR,ko,en-US,en'],
    FR: ['fr, fr-fr, en-us, en', 'fr-FR,fr,en-US,en', 'fr-FR'],
    DE: ['de, en-US, en', 'de-DE,de,en-US,en', 'de-DE', 'en, de-DE', 'en-DE'],
    ES: ['es-ES, es, en-US, en', 'es-ES,es', 'es-419,es'],
    TH: ['th, en-US, en', 'th-TH,th'],
    ID: ['id, en-us, en', 'id-ID,id,en-US,en'],
    RU: ['ru-RU, ru, en-US, en', 'ru-RU,ru,en-US,en'],
    EG: ['ar, en-us, en', 'ar,en-US,en'],
    BR: ['pt-BR, pt, en-US, en', 'pt-BR,pt,en-US,en', 'pt, en-US, en'],
    PT: ['pt-PT, pt, en, en-US', 'pt-PT,pt,en-US,en'],
    IT: ['it-IT, it, en-US, en', 'it-IT,it,en-US,en'],
    PL: ['pl, en-US, en', 'pl-PL,pl,en-US,en'],
    CZ: ['cs, sk, en-US, en', 'cs-CZ,cs'],
    NL: ['nl, en-US, en', 'nl-NL,nl,en-US,en'],
    MY: ['ms,en-us, en', 'ms-MY'],
    IL: ['he, he-IL, en-US, en', 'he-IL,he,en-US,en'],
    IN: ['hi-in, hi, en-us, en', 'hi-IN,hi,en-US,en'],
    VN: ['vi-vn, vi, en-us, en', 'vi-VN,vi,fr-FR,fr,en-US,en'],
  }
  for (const [code, own] of Object.entries(lists))
    for (const list of own) {
      browser(list.split(/, ?/))
      expect(region(), list).toBe(code)
    }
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
