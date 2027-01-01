// SPDX-License-Identifier: Apache-2.0
// The robot singer's words (docs/spec/music/singer.md, From words to phones).
import { describe, expect, it } from 'vitest'
import type { TimelineBar } from '../src/arrange'
import type { Syllable } from '../src/sing/phones'
import { sungBy, sungVersion } from '../src/sing/verse'
import { readWords, singFiles, sungLanguage, type SungText } from '../src/sing/words'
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
      'SH T [IH] L',
      'L [AX]',
      'N [A] KH T',
      'HH [A] ~IH',
      'L [IH]',
      'G [AX]',
    ])
    expect(sung('さ く ら しゃ カ', 'ja')).toEqual(['S [A]', 'K [EU]', 'DX [A]', 'SH [A]', 'K [A]'])
    expect(sung('ほ ん', 'ja')).toEqual(['HH [O]', '[N]'])
    expect(sung('아 리 랑', 'ko')).toEqual(['[A]', 'DX [IY]', 'DX [A] NG'])
    // no rules of its own: plain letters without accents
    expect(sung('dům', 'cs')).toEqual(['D [UW] M'])
  })

  it('a word in Latin letters is read whole and shared out over its notes', () => {
    // the s between vowels, the two l and the silent t lie across or beyond the notes' edges
    expect(sung('ro-se fil-le chan-tent', 'fr')).toEqual([
      'DX [O]',
      'Z [AX]',
      'F [IY]',
      'Y [AX]',
      'SH [AA*]',
      'T [AX]',
    ])
    expect(sung('las-sen Hän-de', 'de')).toEqual(['L [A]', 'S [AX] N', 'HH [EH] N', 'D [AX]'])
    // a line that starts inside a word
    expect(readWords([{ text: 'le', syllabic: 'end' }], 'fr').map(spell)).toEqual(['L [AX]'])
  })

  it('an accent parts two vowels of one note, and a double consonant closes the note before', () => {
    expect(sung('día historia', 'es')).toEqual(['D [IY] A', '[IY] S T O DX Y A'])
    expect(sung('uc-cel-lo mag-gio', 'it')).toEqual([
      '[UW] T',
      'T SH [E] L',
      'L [O]',
      'M [A] D',
      'D ZH [O]',
    ])
    expect(sung('Na-ti-on', 'de')).toEqual(['N [A]', 'T S [IY]', '[O] N'])
  })

  it('French sounds a silent end before a vowel, and drops a weak e before one on its note', () => {
    expect(sung("les en-fants c'est un a-mi", 'fr')).toEqual([
      'L [E] Z',
      '[AA*]',
      'F [AA*]',
      'S [EH] T',
      '[OE*] N',
      '[A]',
      'M [IY]',
    ])
    // a silent h lets the sound through, an aspirated one does not
    for (const word of ['roses', 'hé-ros', 'huit', 'hi-boux', 'hau-tes', 'hors'])
      expect(sung(`les ${word}`, 'fr')[0], word).toBe('L [E]')
    for (const word of ['heu-res', 'hi-vers', 'hé-ro-ï-nes', 'hom-mes', 'hui-les', 'her-bes'])
      expect(sung(`les ${word}`, 'fr')[0], word).toBe('L [E] Z')
    expect(sung('u-ne\u203Fa-mie', 'fr')).toEqual(['[UE]', 'N [A]', 'M [IY]'])
  })

  it('a nasal vowel is sung as one, and ends in m, n or ng before a stop but in French', () => {
    expect(sung('tem-po can-to não fim', 'pt')).toEqual([
      'T [E*] M',
      'P [UW]',
      'K [AH*] N',
      'T [UW]',
      'N [AH*] ~UH',
      'F [IY*]',
    ])
    expect(sung('chan-te bon', 'fr')).toEqual(['SH [AA*]', 'T [AX]', 'B [AO*]'])
  })

  it('Latin, Polish, Czech, Dutch, Swedish, Turkish, Indonesian and Vietnamese have their own rules', () => {
    expect(sung('gra-ti-a cœ-li ex-cel-sis', 'la')).toEqual([
      'G DX [A]',
      'T S [IY]',
      '[A]',
      'T SH [E]',
      'L [IY]',
      '[E] K',
      'SH [E] L',
      'S [IY] S',
    ])
    expect(sung('trzy krzy-że są', 'pl')).toEqual(['T SH [IH]', 'K SH [IH]', 'ZH [EH]', 'S [AO*]'])
    expect(sung('dě-ti vlk', 'cs')).toEqual(['D Y [EH]', 'T Y [IH]', 'V [AX] L K'])
    expect(sung('vrou-wen ge-zet', 'nl')).toEqual([
      'V DX [AA] ~UH',
      '[AX] N',
      'KH [AX]',
      'Z [EH] T',
    ])
    expect(sung('kär-lek stjär-na', 'sv')).toEqual(['X [EH] DX', 'L [EH] K', 'SH [EH] DX', 'N [A]'])
    expect(sung('IŞIK ço-cuk', 'tr')).toEqual(['[EU] SH EU K', 'T SH [O]', 'D ZH [UW] K'])
    expect(sung('bu-nga cin-ta', 'ms')).toEqual(['B [UW]', 'NG [A]', 'T SH [IY] N', 'T [A]'])
    expect(sung('người thương', 'vi')).toEqual(['NG [EU] ~AX ~IH', 'T HH [EU] ~AX NG'])
  })

  it('Portuguese o is open before a last a or e, but for common words and -ores', () => {
    const vowel = (word: string) => readWords(texts(word), 'pt').at(-2)?.held
    for (const word of ['bo-la', 'for-te', 'mo-das']) expect(vowel(word), word).toBe('AO')
    for (const word of [
      'to-da',
      'to-das',
      'bo-ca',
      'do-ces',
      'es-po-sa',
      'so-bre',
      'flo-res',
      'a-mo-res',
    ])
      expect(vowel(word), word).toBe('O')
  })

  it('kanji are sung by the reading the file gives, and on la without one', () => {
    expect(sung('桜(さくら) 君《きみ》が', 'ja')).toEqual(['S [A] K EU DX A', 'K [IY] M IY G A'])
    // the kana after a kanji are not the word
    expect(sung('桜 君が', 'ja')).toEqual(['-', '-'])
    expect(sung('食べ', 'und')).toEqual(['-'])
    expect(sungLanguage(song('C D', '君 は', 'und'))).toBe('ja')
    expect(singFiles(song('C D', '君 は', 'und'))).toEqual([])
  })

  it('a Japanese version in kana or Latin letters is the reading of one with kanji', () => {
    const doc = song('C D E', '桜 _ _', 'ja')
    doc.lyrics!.versions.latin = { lang: 'ja-Latn' }
    const notes = doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!
    expect(sungVersion(doc)).toBe('words')
    ;['sa', 'ku', 'ra'].forEach((text, i) =>
      (notes[i]!.lyric ??= []).push({ text, version: 'latin' }),
    )
    expect(sungVersion(doc)).toBe('latin')
    const timeline = [{ section: doc.sections[0]!, bar: 1, repeatPass: 1 }] as TimelineBar[]
    const sings = sungBy(doc, doc.tracks[0]!, timeline)
    expect(notes.slice(0, 3).map((n) => sings(n, 0).text)).toEqual(['sa', 'ku', 'ra'])
    // the shown words name no language, but their kana do
    doc.lyrics!.versions.words!.lang = 'und'
    notes[2]!.lyric!.unshift({ text: 'ら', version: 'words' })
    expect([sungVersion(doc), sungLanguage(doc)]).toEqual(['latin', 'ja'])
    // a reading that lacks a note's words would lose them
    const last = notes[2]!.lyric!.pop()!
    expect(sungVersion(doc)).toBe('words')
    notes[2]!.lyric!.push(last)
    // a version without kanji is sung itself, and one with other verses is no reading of it
    notes[0]!.lyric!.push({ text: 'sa', version: 'latin', verse: 2 })
    expect(sungVersion(doc)).toBe('words')
    expect(sungVersion(song('C', 'さ', 'ja'))).toBe('words')
  })

  it('of several versions the one the score shows is sung, in its language', () => {
    const doc = song('C', 'die', 'en')
    doc.lyrics!.versions.de = { lang: 'de-AT' }
    expect([sungVersion(doc), sungLanguage(doc)]).toEqual(['words', 'en'])
    doc.lyrics!.default = 'de'
    expect([sungVersion(doc), sungLanguage(doc)]).toEqual(['de', 'de'])
  })

  it('words in a script without rules are sung on la', () => {
    expect(sung('мир 桜', 'ja')).toEqual(['-', '-'])
  })

  it('only the dictionaries the words need are loaded', () => {
    expect(singFiles(song('C D', 'la-la'))).toEqual(['lexicon-en'])
    expect(singFiles(song('C D', '你 好', 'zh'))).toEqual(['sing-zh.txt'])
    expect(singFiles(song('C D', 'ho-la', 'es'))).toEqual([])
    expect(singFiles(song('C D', 'A-men', 'la'))).toEqual(['sing-la.txt'])
    expect(singFiles(song('C D', 'bu-nga', 'ms-MY'))).toEqual(['sing-id.txt'])
    const piano = song('C D', 'la-la')
    piano.tracks[0]!.instrument = { preset: 'piano', params: {} }
    expect(singFiles(piano)).toEqual([])
    expect(singFiles({ tracks: song('C D', 'la-la').tracks })).toEqual([])
  })
})
