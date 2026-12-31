// SPDX-License-Identifier: Apache-2.0
// The text each lyric syllable is drawn with (docs/spec/music/score-model.md, Right-to-left
// lyrics): its direction, the hyphen after it, and the joining tatweels of Arabic script.
import { describe, expect, it } from 'vitest'
import {
  drawnSyllables,
  isRtlText,
  lyricWidth,
  settleLyrics,
  shownSyllables,
  type Lyrical,
} from '../src/lyric-text'

type Syllabic = 'begin' | 'middle' | 'end'
const words = (line: string) => {
  let open = false
  return line.split(' ').map((token) => {
    const cont = token.endsWith('-')
    const text = cont ? token.slice(0, -1) : token
    const syllabic: Syllabic | undefined = cont
      ? open
        ? 'middle'
        : 'begin'
      : open
        ? 'end'
        : undefined
    open = cont
    return { text, ...(syllabic ? { syllabic } : {}) }
  })
}
const texts = (line: string) => drawnSyllables(words(line)).map((s) => s.text)
const T = '\u{640}'

describe('music lyric text direction', () => {
  it('music lyrics: a syllable whose first strong letter is Hebrew, Arabic or Persian is right to left', () => {
    expect(isRtlText('יום')).toBe(true)
    expect(isRtlText('سنة')).toBe(true)
    expect(isRtlText('گل')).toBe(true)
    expect(isRtlText('(«מח»)')).toBe(true)
    expect(isRtlText('Hap')).toBe(false)
    expect(isRtlText('12 יום')).toBe(true)
    expect(isRtlText('Ok יום')).toBe(false)
    expect(isRtlText('…')).toBe(false)
  })
})

describe('music lyric hyphens', () => {
  it('music lyrics keep the hyphen between left-to-right syllables', () => {
    expect(drawnSyllables(words('Hap- py birth- day')).map((s) => s.hyphen)).toEqual([
      true,
      false,
      true,
      false,
    ])
  })

  it('music lyrics draw no hyphen after a Hebrew or Arabic syllable', () => {
    const he = drawnSyllables(words('יום הו- ל- דת'))
    expect(he.map((s) => s.hyphen)).toEqual([false, false, false, false])
    expect(he.every((s) => s.rtl)).toBe(true)
    expect(drawnSyllables(words('س- نة')).map((s) => s.hyphen)).toEqual([false, false])
  })

  it('music lyrics: a word continued at the end of a line keeps its hyphen only in left-to-right text', () => {
    expect(drawnSyllables([{ text: 'Hap', syllabic: 'begin' }])[0]!.hyphen).toBe(true)
    expect(drawnSyllables([{ text: 'הו', syllabic: 'begin' }])[0]!.hyphen).toBe(false)
  })
})

describe('music lyric tatweels', () => {
  it('music lyrics join a split Arabic word with tatweels after a dual-joining letter', () => {
    expect(texts('س- نة حل- وة يا ج- ميل')).toEqual([
      `س${T}`,
      `${T}نة`,
      `حل${T}`,
      `${T}وة`,
      'يا',
      `ج${T}`,
      `${T}ميل`,
    ])
  })

  it('music lyrics add no tatweel after a letter that joins only to the right', () => {
    // ا, د, ر, و and ژ never join the letter after them
    expect(texts('سا- مي')).toEqual(['سا', 'مي'])
    expect(texts('ورد- ة')).toEqual(['ورد', 'ة'])
    expect(texts('مژ- گان')).toEqual(['مژ', 'گان'])
  })

  it('music lyrics join a middle syllable on both sides', () => {
    expect(texts('مـ- حمـ- مد')).toEqual([`م${T}`, `${T}حم${T}`, `${T}مد`])
    expect(texts('م- حم- مد')).toEqual([`م${T}`, `${T}حم${T}`, `${T}مد`])
  })

  it('music lyrics: a tatweel typed at the start of the next syllable still joins the one before', () => {
    expect(texts(`حل- ${T}وة`)).toEqual([`حل${T}`, `${T}وة`])
  })

  it('music lyrics: a diacritic does not hide the letter before it', () => {
    expect(texts('حَ- بِيب')).toEqual([`حَ${T}`, `${T}بِيب`])
  })

  it('music lyrics: a Persian word joins like an Arabic one', () => {
    expect(texts('گل- ها')).toEqual([`گل${T}`, `${T}ها`])
  })

  it('music lyrics never put a tatweel next to Hebrew, Latin or a whole word', () => {
    expect(texts('יום הו- ל- דת')).toEqual(['יום', 'הו', 'ל', 'דת'])
    expect(texts('Hap- py')).toEqual(['Hap', 'py'])
    // a word that changes script at the split: nothing to join
    expect(texts('سل- py')).toEqual(['سل', 'py'])
    expect(texts('Hap- سل')).toEqual(['Hap', 'سل'])
    expect(texts('سل- הו')).toEqual(['سل', 'הו'])
    // whole words next to each other: no joining between words
    expect(texts('سنة حلوة')).toEqual(['سنة', 'حلوة'])
  })

  it('music lyrics: a split Arabic word across a line break still joins on each line', () => {
    expect(drawnSyllables([{ text: 'حل', syllabic: 'begin' }])[0]!.text).toBe(`حل${T}`)
    expect(drawnSyllables([{ text: 'وة', syllabic: 'end' }])[0]!.text).toBe(`${T}وة`)
    expect(drawnSyllables([{ text: 'Hap', syllabic: 'begin' }])[0]!.text).toBe('Hap')
  })

  it('music lyrics: a word split across a system break joins as its whole verse reads', () => {
    const sa = { text: 'سا', syllabic: 'begin' as const }
    const mi = { text: 'مي', syllabic: 'end' as const }
    const hal = { text: 'حل', syllabic: 'begin' as const }
    const wa = { text: 'وة', syllabic: 'end' as const }
    const voice: Lyrical[] = [sa, mi, hal, wa].map((l) => ({ lyric: [l] }))
    settleLyrics(voice)
    const alone = (i: number) =>
      shownSyllables([{ lyric: voice[i]!.lyric![0]!, settled: voice[i]!.lyricShown?.[1] }])[0]!.text
    // alone on the next line, مي would get a leading tatweel; after سا it joins nothing
    expect(alone(1)).toBe('مي')
    expect(alone(3)).toBe(`${T}وة`)
    expect(alone(2)).toBe(`حل${T}`)
    // a syllable no layout settled is drawn from its line
    expect(shownSyllables([{ lyric: { text: 'نة', syllabic: 'end' } }])[0]!.text).toBe(`${T}نة`)
    // settling again after an edit replaces what was settled
    voice[0] = { lyric: [{ text: 'سم', syllabic: 'begin' }] }
    settleLyrics(voice)
    expect(alone(1)).toBe(`${T}مي`)
  })

  it('music lyrics: letters that join only backwards get no tatweel after them, rarer ones too', () => {
    expect(texts('\u{8AC}- ب')).toEqual(['\u{8AC}', 'ب'])
    expect(texts('\u{870}- ب')).toEqual(['\u{870}', 'ب'])
    expect(texts('\u{88E}- ب')).toEqual(['\u{88E}', 'ب'])
    // Unicode's table: a high hamza alef joins neither side, nor does a presentation form
    expect(texts('ب- \u{8AD}')).toEqual(['ب', '\u{8AD}'])
    expect(texts('\u{FEE6}- ب')).toEqual(['\u{FEE6}', 'ب'])
  })
})

describe('music lyric widths', () => {
  it('music lyrics measure each text once, however often the score reflows', () => {
    let calls = 0
    HTMLCanvasElement.prototype.getContext = (() => ({
      font: '',
      measureText: (text: string) => {
        calls++
        return { width: 8 * text.length }
      },
    })) as unknown as HTMLCanvasElement['getContext']
    const first = lyricWidth('wonderful')
    for (let i = 0; i < 50; i++) expect(lyricWidth('wonderful')).toBe(first)
    expect(calls).toBe(1)
  })
})
