// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { LANGS } from '../src/index'
import { regionAliases, regionName, regionOptions } from '../src/region-name'

const four = ['CN', 'TW', 'HK', 'MO']

describe('names of countries and regions', () => {
  it('are Mainland China, Taiwan, Hong Kong and Macau', () => {
    const names = (lang: 'en' | 'zh') => four.map((code) => regionName(code, lang))
    expect(names('en')).toEqual(['Mainland China', 'Taiwan', 'Hong Kong', 'Macau'])
    expect(names('zh')).toEqual(['中国大陆', '台湾', '香港', '澳门'])
  })

  it.each(LANGS)('in %s never say China alone, nor an administrative region of it', (lang) => {
    const china = new Intl.DisplayNames([lang], { type: 'region' }).of('CN')!
    const [mainland, ...others] = four.map((code) => regionName(code, lang))
    expect(mainland).not.toBe(china)
    for (const name of others) {
      expect(name.toLowerCase()).not.toContain(china.toLowerCase())
      expect(name).not.toMatch(/SAR|RAE|R\.A\.S|RAS|DAK|SRA|ZAO|САР|行政|[(,–]/)
      // a name, no sentence
      expect(name.length).toBeLessThan(14)
    }
    expect(new Set(four.map((code) => regionName(code, lang))).size).toBe(4)
  })

  it('are Intl’s for every other one, and the code where Intl has none', () => {
    expect(regionName('FR', 'de')).toBe('Frankreich')
    expect(regionName('CH', 'ja')).toBe('スイス')
    expect(regionName('XX', 'en')).toBe('XX')
  })

  it('are found by China, in English and in the interface language', () => {
    for (const code of four) {
      expect(regionAliases(code, 'de')).toContain('China')
      expect(regionAliases(code, 'zh')).toContain('中国')
    }
    expect(regionAliases('JP', 'fr')).toEqual(['JP', 'Japan'])
  })

  it('are found by the short names that are no code', () => {
    expect(regionAliases('US', 'de')).toContain('USA')
    expect(regionAliases('GB', 'de')).toContain('UK')
    expect(regionAliases('AE', 'de')).toContain('UAE')
  })

  it('stand in a list in the order of those names', () => {
    expect(regionOptions(['CN', 'MX', 'CL', 'MO'], 'en').map(({ label }) => label)).toEqual([
      'Chile',
      'Macau',
      'Mainland China',
      'Mexico',
    ])
  })
})
