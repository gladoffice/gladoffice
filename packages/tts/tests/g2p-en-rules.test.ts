// SPDX-License-Identifier: Apache-2.0
/** The English G2P's rules one by one (docs/spec/tts.md, 4); the golden set is g2p-en.test.ts. */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { toMisaki } from '../src/g2p/en/arpabet'
import { enG2P, loadEnData } from '../src/g2p/en'
import { addEd, addS, decodePhones, derive, encodePhones } from '@gladoffice/music-core/arpabet'
import { letterToSound } from '@gladoffice/music-core/letter-to-sound'
import { cardinal, decimal, ordinal, year } from '../src/g2p/en/numbers'
import { joinParts, spelled } from '../src/g2p/en/stress'
import { phonemeString } from '../src/g2p/types'

describe('numbers', () => {
  it('reads cardinals without "and"', () => {
    expect(cardinal(980000)).toBe('nine hundred eighty thousand')
    expect(cardinal(8100000)).toBe('eight million one hundred thousand')
    expect(cardinal(0)).toBe('zero')
  })
  it('reads ordinals, years in pairs and decimals digit by digit', () => {
    expect(ordinal(21)).toBe('twenty first')
    expect(ordinal(100)).toBe('one hundredth')
    expect(year(2026)).toBe('twenty twenty six')
    expect(year(1906)).toBe('nineteen oh six')
    expect(year(2005)).toBe('two thousand five')
    expect(year(1900)).toBe('nineteen hundred')
    expect(decimal('3.14159')).toBe('three point one four one five nine')
  })
})

describe('ARPAbet to misaki', () => {
  it('writes diphthongs as one letter, stress before the vowel and flaps the t', () => {
    expect(toMisaki(['L', 'AY1', 'T', 'HH', 'AW2', 'S'])).toBe('lˈIthˌWs')
    expect(toMisaki(['W', 'AO1', 'T', 'ER0'])).toBe('wˈɔTəɹ')
    expect(toMisaki(['K', 'IH1', 'T', 'AH0', 'N'])).toBe('kˈɪtn')
    expect(toMisaki(['L', 'IH1', 'T', 'AH0', 'L'])).toBe('lˈɪTᵊl')
    expect(toMisaki(['L', 'AE1', 'N', 'D', 'AH0', 'D'])).toBe('lˈændᵻd')
  })
  it('keeps one primary stress of several', () => {
    expect(toMisaki(['N', 'AY1', 'N', 'T', 'IY1', 'N'])).toBe('nˌIntˈin')
  })
})

describe('inflections and stress', () => {
  it('adds -s and -ed as the stem ends', () => {
    expect(addS(['K', 'AE1', 'T'])).toEqual(['K', 'AE1', 'T', 'S'])
    expect(addS(['B', 'AA1', 'K', 'S'])).toEqual(['B', 'AA1', 'K', 'S', 'IH0', 'Z'])
    expect(addEd(['W', 'EY1', 'T'])).toEqual(['W', 'EY1', 'T', 'IH0', 'D'])
    expect(derive('stopped', (w) => (w === 'stop' ? ['S', 'T', 'AA1', 'P'] : undefined))).toEqual([
      'S',
      'T',
      'AA1',
      'P',
      'T',
    ])
  })
  it('round-trips phone codes', () => {
    expect(decodePhones(encodePhones(['DH', 'AH0', 'ZH', 'OY2']))).toEqual([
      'DH',
      'AH0',
      'ZH',
      'OY2',
    ])
  })
  it('joins compound parts with one primary stress and spells acronyms', () => {
    expect(joinParts(['ɡlˈæd', 'ˈɔfəs'])).toBe('ɡlˌædˈɔfəs')
    expect(spelled(['ˈɛf', 'bˈi', 'ˈI'])).toBe('ˌɛfbˌiˈI')
  })
  it('gives unknown words a reading with one primary stress', () => {
    const phones = letterToSound('blipster')
    expect(phones.filter((p) => p.endsWith('1'))).toHaveLength(1)
    expect(phones[0]).toBe('B')
  })
})

const LEXICON = fileURLToPath(new URL('../files/en/lexicon.txt', import.meta.url))

describe.skipIf(!existsSync(LEXICON))('enG2P (needs packages/tts/files/en/)', () => {
  const data = existsSync(LEXICON)
    ? loadEnData({ 'lexicon.txt': readFileSync(LEXICON, 'utf8') })
    : loadEnData({ 'lexicon.txt': '' })
  it('reads a single word and a short phrase, as the Chinese G2P hands them over', () => {
    expect(phonemeString(enG2P('GladOffice', data))).toBe('ɡlˌædˈɔfəs')
    expect(phonemeString(enG2P('PDF', data))).toBe('pˌidˌiˈɛf')
    expect(phonemeString(enG2P('Hello world', data))).toBe('həlˈO wˈɜɹld')
  })
  it('keeps spans on the original text for normalised numbers', () => {
    const text = 'Sales rose to $1.2 million (42.5%).'
    const words = enG2P(text, data)
    for (const w of words) expect(text.slice(w.start, w.end)).toBe(w.text)
    const money = words.find((w) => w.text === '$1.2')
    expect(money?.phonemes).toBe('wˈʌn pYnt tˈu')
    expect(words.find((w) => w.text === 'million')?.phonemes).toBe('mˈɪljᵊn dˈɑləɹz')
    expect(phonemeString(words)).toBe(
      'sˈAlz ɹˈOz tə wˈʌn pYnt tˈu mˈɪljᵊn dˈɑləɹz (fˈɔɹTi tˈu pYnt fˈIv pəɹsˈɛnt).',
    )
  })
  it('marks punctuation and reads it as misaki does', () => {
    const words = enG2P('Wait - what?', data)
    expect(words.filter((w) => w.punct).map((w) => w.phonemes)).toEqual(['—', '?'])
    expect(phonemeString(enG2P('pages 3-5', data))).toBe('pˈAʤᵻz θɹˈi fˈIv')
  })
  it('reads times, dates and the article before a vowel', () => {
    expect(phonemeString(enG2P('at 7:45', data))).toBe('æt sˈɛvən fˈɔɹTi fˈIv')
    expect(phonemeString(enG2P('the apple', data))).toBe('ði ˈæpᵊl')
    expect(phonemeString(enG2P('the 1990s', data))).toBe('ðə nˌIntˈin nˈIndiz')
  })
  it('chooses a heteronym by its neighbours', () => {
    expect(phonemeString(enG2P('I have read it', data))).toContain('ɹˈɛd')
    expect(phonemeString(enG2P('Please read it', data))).toContain('ɹˈid')
    expect(phonemeString(enG2P('He broke the world record', data))).toContain('ɹˈɛkəɹd')
  })
})
