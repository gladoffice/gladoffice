// SPDX-License-Identifier: Apache-2.0
/**
 * A line of lyrics as syllables the robot singer can sing (docs/spec/music/singer.md): the script
 * and the language choose the reader, and the dictionaries it needs are data files loaded on use.
 */
import { scoreEvents, UNKNOWN_LYRIC_LANG } from '../lyric-versions'
import type { MusicDoc, Syllabic } from '../model'
import { sings } from '../played-track'
import { dataOf, LEXICON } from '../synth/data'
import { englishSyllables, type Lexicon } from './english'
import { hangulPhones, kanaPhones, pinyinPhones } from './letters'
import { syllableOf, type PhoneName, type Syllable } from './phones'
import { spelledPhones } from './spelling'
import { hasKanji, primaryLanguage, sungVersion, withReadings } from './verse'

export interface SungText {
  text: string
  syllabic?: Syllabic
}

type Reader = 'en' | 'zh' | 'ja' | 'ko' | 'letters'
const FILES: Partial<Record<Reader, string>> = { en: LEXICON, zh: 'sing-zh.txt' }

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u

/** What reads a syllable, or undefined when nothing can. */
function readerOf(text: string, lang: string): Reader | undefined {
  if (/\p{Script=Hangul}/u.test(text)) return 'ko'
  const kana = KANA.test(text)
  // the kana beside a kanji are not its sound: that word is not known
  if (hasKanji(text)) return lang === 'ja' || kana ? undefined : 'zh'
  if (kana) return 'ja'
  if (!/\p{Script=Latin}/u.test(text)) return undefined
  // Latin letters among Chinese or Korean words are English ones
  return ['en', 'und', 'zh', 'ko'].includes(lang) ? 'en' : 'letters'
}

type Words = Partial<Pick<MusicDoc, 'sections' | 'lyrics'>>

/** The language of the sung words. An import often names none: words with kana are Japanese. */
export function sungLanguage(doc: Words): string {
  const version = sungVersion(doc)
  const lang = primaryLanguage(doc.lyrics?.versions[version ?? '']?.lang ?? UNKNOWN_LYRIC_LANG)
  if (lang !== UNKNOWN_LYRIC_LANG) return lang
  for (const event of scoreEvents({ sections: doc.sections ?? [] }))
    if (event.lyric?.some((l) => l.version === version && KANA.test(l.text))) return 'ja'
  return lang
}

/** The dictionaries the words of the score's singing tracks need. */
export function singFiles(doc: Pick<MusicDoc, 'tracks'> & Words): string[] {
  const singers = doc.tracks.filter(sings).map((t) => t.id)
  const files = new Set<string>()
  if (!singers.length || !doc.lyrics) return []
  const lang = sungLanguage(doc)
  const sung = sungVersion(doc)
  for (const section of doc.sections ?? [])
    for (const bar of section.bars)
      for (const id of singers)
        for (const event of bar.notes[id] ?? [])
          for (const { text, version } of event.lyric ?? []) {
            const file = version === sung && FILES[readerOf(text, lang) ?? 'letters']
            if (file) files.add(file)
          }
  return [...files]
}

/** what a data file holds, read once for its bytes */
const parsed = new WeakMap<Uint8Array, Map<string, string>>()
function table(file: string, read: (line: string, out: Map<string, string>) => void) {
  const bytes = dataOf(file)
  let map = parsed.get(bytes)
  if (!map) {
    map = new Map()
    for (const line of new TextDecoder().decode(bytes).split('\n'))
      if (line && !line.startsWith('#')) read(line, map)
    parsed.set(bytes, map)
  }
  return map
}
const lexicon = (): Lexicon =>
  table(FILES.en!, (line, out) => {
    const space = line.indexOf(' ')
    out.set(line.slice(0, space), line.slice(space + 1))
  })
/** a character's reading, and a word's readings when they are not its characters' own */
const readings = () =>
  table(FILES.zh!, (line, out) => {
    const space = line.indexOf(' ')
    const [name, rest] = [line.slice(0, space), line.slice(space + 1)]
    if (name[0] === '=') out.set(name.slice(1), rest)
    else for (const char of rest) out.set(char, name)
  })

const LONGEST_WORD = 4
/** Chinese texts, one a note; a word is found across its notes. */
function chinese(texts: string[]): (Syllable | undefined)[] {
  const known = readings()
  const chars = texts.flatMap((text, note) =>
    [...text].filter((c) => /\p{Script=Han}/u.test(c)).map((char) => ({ char, note })),
  )
  const phones: PhoneName[][] = texts.map(() => [])
  for (let i = 0; i < chars.length;) {
    let count = Math.min(LONGEST_WORD, chars.length - i)
    let found: string | undefined
    for (; count > 1 && !found; count--)
      found = known.get(
        chars
          .slice(i, i + count)
          .map((c) => c.char)
          .join(''),
      )
    const own = found?.split(' ') ?? [known.get(chars[i]!.char) ?? '']
    for (const reading of own)
      phones[chars[i++]!.note]!.push(...(reading ? pinyinPhones(reading) : []))
  }
  return phones.map((p) => syllableOf(p))
}

/** The syllables of consecutive texts, one a note; undefined for one that cannot be read. */
export function readWords(texts: SungText[], lang: string): (Syllable | undefined)[] {
  const out: (Syllable | undefined)[] = []
  const readers = texts.map(({ text }) => readerOf(text, lang))
  while (out.length < texts.length) {
    const from = out.length
    const reader = readers[from]
    const { text, syllabic } = texts[from]!
    let to = from + 1
    const spelled = reader === 'en' || reader === 'letters'
    if (reader === 'zh') while (readers[to] === 'zh') to++
    else if (spelled && (syllabic === 'begin' || syllabic === 'middle'))
      for (; readers[to] === reader && texts[to - 1]!.syllabic !== 'end'; to++)
        if (texts[to]!.syllabic !== 'middle' && texts[to]!.syllabic !== 'end') break
    const run = texts.slice(from, to).map((t) => t.text)
    if (reader === 'zh') out.push(...chinese(run))
    else if (reader === 'en') out.push(...englishSyllables(run, lexicon()))
    else if (reader === 'ja') out.push(syllableOf(kanaPhones(withReadings(text))))
    else if (reader === 'ko') out.push(syllableOf(hangulPhones(text)))
    else if (reader === 'letters') {
      const inner = syllabic === 'middle' || syllabic === 'end'
      const notes = spelledPhones(run, lang, inner, texts[to]?.text)
      out.push(...notes.map((phones) => syllableOf(phones)))
    } else out.push(undefined)
  }
  return out
}
