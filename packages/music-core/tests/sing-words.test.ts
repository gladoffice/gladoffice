// SPDX-License-Identifier: Apache-2.0
// The robot singer's words (docs/spec/music/singer.md, From words to phones).
import { describe, expect, it } from 'vitest'
import type { Syllable } from '../src/sing/phones'
import { readWords, singFiles, type SungText } from '../src/sing/words'
import { loadDataFromDisk } from '../src/synth/data-disk'
import { song } from './sing-song'

loadDataFromDisk()

/** "lit-tle star" as the score keeps it, one text a note. */
const texts = (words: string): SungText[] =>
  words.split(' ').flatMap((word) => {
    const parts = word.split('-')
    return parts.map((text, i): SungText => {
      if (parts.length === 1) return { text }
      return { text, syllabic: i === 0 ? 'begin' : i === parts.length - 1 ? 'end' : 'middle' }
    })
  })
/** the phones, the held vowel in brackets */
const spell = (s: Syllable | undefined) => (s ? [...s.on, `[${s.held}]`, ...s.off].join(' ') : '-')
const sung = (words: string, lang: string) => readWords(texts(words), lang).map(spell)

describe('sung words', () => {
  it('English words are read whole and shared out over their syllables', () => {
    expect(sung('Twin-kle, twin-kle, lit-tle star', 'en')).toEqual([
      'T W [IH] NG',
      'K [AX] L',
      'T W [IH] NG',
      'K [AX] L',
      'L [IH]',
      'T [AX] L',
      'S T [AA] R',
    ])
    // a through ough: the spelling says little
    expect(sung('though through', 'en')).toEqual(['DH [O] ~UH', 'TH R [UW]'])
    // fewer notes than the word has vowels, by what each part spells
    expect(sung('ev-ery fire', 'en')).toEqual(['[EH]', 'V [ER] IY', 'F [A] ~IH ER'])
    expect(sung("don't in_the", 'en')[0]).toBe('D [O] ~UH N T')
  })

  it('common words and irregular inflections keep their own sounds', () => {
    expect(sung('is his has into says', 'en')).toEqual([
      '[IH] Z',
      'HH [IH] Z',
      'HH [AE] Z',
      '[IH] N T UW',
      'S [EH] Z',
    ])
    expect(sung('great-est clo-ser', 'en')).toEqual([
      'G R [E] ~IY',
      'T [AX] S T',
      'K L [O] ~UH',
      'S [ER]',
    ])
    // built from two letters, from a listed word's plural, and a British spelling
    expect(sung('only letters centre', 'en')).toEqual([
      '[O] ~UH N L IY',
      'L [EH] T ER Z',
      'S [EH] N T ER',
    ])
  })

  it('a word the dictionary lacks is read by its letters', () => {
    expect(sung('blorp', 'en')).toEqual(['B L [AO] R P'])
    expect(sung("singin' ev'ry", 'en')[0]).toMatch(/^S \[IH\] NG/)
    expect(sung('mm', 'en')).toEqual(['[M]'])
  })

  it('Chinese is read by character, and by word where the reading changes', () => {
    expect(sung('中 国', 'zh')).toEqual(['D SH [O] NG', 'G W [AO]'])
    // chang (long) alone, zhang in zhang da (grow up); le alone, liao in liao jie (understand)
    expect(sung('长 长 大', 'zh')).toEqual(['T SH [AA] NG', 'D SH [AA] NG', 'D [A]'])
    expect(sung('了 解', 'zh')[0]).toBe('L Y [A] ~O')
    expect(sung('我 爱 你', 'und')).toEqual(['W [AO]', '[A] ~IH', 'N [IY]'])
    expect(sung('愛 們', 'zh-Hant')).not.toContain('-')
    // two characters on one note
    expect(sung('知道', 'zh')).toEqual(['D SH [IR] D A ~O'])
    // the glide of yuan is ü
    expect(sung('元', 'zh')).toEqual(['YU [EH] N'])
  })

  it('Spanish, Italian, German, Japanese and Korean are read by their own rules', () => {
    expect(sung('Cie-li-to lin-do', 'es')).toEqual([
      'S Y [E]',
      'L [IY]',
      'T [O]',
      'L [IY] N',
      'D [O]',
    ])
    expect(sung('gui-ta-rra ho-la', 'es')).toEqual(['G [IY]', 'T [A]', 'DX DX [A]', '[O]', 'L [A]'])
    expect(sung('o so-le mio che gio-ia', 'it')).toEqual([
      '[O]',
      'S [O]',
      'L [E]',
      'M Y [O]',
      'K [E]',
      'D ZH [O]',
      'Y [A]',
    ])
    expect(sung('Stil-le Nacht, hei-li-ge', 'de')).toEqual([
      'SH T [IY] L',
      'L [AX]',
      'N [A] KH T',
      'HH [A] ~IH',
      'L [IY]',
      'G [AX]',
    ])
    expect(sung('さ く ら しゃ カ', 'ja')).toEqual(['S [A]', 'K [EU]', 'DX [A]', 'SH [A]', 'K [A]'])
    expect(sung('ほ ん', 'ja')).toEqual(['HH [O]', '[N]'])
    expect(sung('아 리 랑', 'ko')).toEqual(['[A]', 'DX [IY]', 'DX [A] NG'])
    // no rules of its own: plain letters without accents
    expect(sung('été', 'fr')).toEqual(['[E] T E'])
  })

  it('words in a script without rules are sung on la', () => {
    expect(sung('мир 桜', 'ja')).toEqual(['-', '-'])
  })

  it('only the dictionaries the words need are loaded', () => {
    expect(singFiles(song('C D', 'la-la'))).toEqual(['lexicon-en'])
    expect(singFiles(song('C D', '你 好', 'zh'))).toEqual(['sing-zh.txt'])
    expect(singFiles(song('C D', 'ho-la', 'es'))).toEqual([])
    const piano = song('C D', 'la-la')
    piano.tracks[0]!.instrument = { preset: 'piano', params: {} }
    expect(singFiles(piano)).toEqual([])
    expect(singFiles({ tracks: song('C D', 'la-la').tracks })).toEqual([])
  })
})
