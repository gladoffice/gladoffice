// SPDX-License-Identifier: Apache-2.0
/**
 * Text to phoneme words in either language (docs/spec/tts.md, 2): Chinese text goes to the
 * Chinese G2P whole, which hands its Latin-script words to the English G2P; English text is
 * cut into runs, and a run of Chinese characters (with the digits attached to them, as in a
 * year written in digits) goes to the Chinese G2P. The G2Ps come with their data already bound:
 * `zh: (text, en) => zhG2P(text, zhData, en)`, `en: (text) => enG2P(text, enData)`.
 */
import type { TtsLang } from '../api'
import type { EnglishG2P, PhonemeWord } from './types'

export interface G2P {
  zh(text: string, en: EnglishG2P): PhonemeWord[]
  en: EnglishG2P
}

/** a run of Chinese: Han characters and CJK marks, with the digits attached to them */
const CHINESE_RUN = /\d*[\p{Script=Han}\u3000-〿！-｠](?:[\p{Script=Han}\u3000-〿！-｠]|\d)*/gu

/** the words of `run`, with their spans moved to `at` in the whole text */
const shifted = (words: PhonemeWord[], at: number): PhonemeWord[] =>
  words.map((w) => ({ ...w, start: w.start + at, end: w.end + at }))

export function phonemize(text: string, lang: TtsLang, g2p: G2P): PhonemeWord[] {
  if (lang === 'zh') return g2p.zh(text, g2p.en)
  const out: PhonemeWord[] = []
  const add = (words: PhonemeWord[]) => {
    // runs are read as one: the last word of a run is followed by a space
    const last = out.at(-1)
    if (last && !last.join && words.length) out[out.length - 1] = { ...last, join: ' ' }
    out.push(...words)
  }
  let at = 0
  for (const run of text.matchAll(CHINESE_RUN)) {
    if (run.index > at) add(shifted(g2p.en(text.slice(at, run.index)), at))
    add(shifted(g2p.zh(run[0], g2p.en), run.index))
    at = run.index + run[0].length
  }
  if (at < text.length) add(shifted(g2p.en(text.slice(at)), at))
  return out
}
