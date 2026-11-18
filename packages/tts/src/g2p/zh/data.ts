// SPDX-License-Identifier: Apache-2.0
/**
 * The Chinese G2P data (docs/spec/tts.md, 3), parsed from the three files that
 * tools/tts/zh/build.mjs writes into the `tts` pack: the trimmed jieba dictionary, pypinyin's
 * phrase readings and its single-character readings. No fetching here: the caller hands in
 * the files' bytes or text.
 */

/** one syllable as "initial-final" with the tone digit on the final, e.g. "zh-ong1", "-an4" */
export type Syllable = string

export interface ZhData {
  /** jieba: word frequencies, every prefix of a word present with 0 (jieba's FREQ) */
  freq: Map<string, number>
  /** jieba: the sum of all frequencies */
  logTotal: number
  /** jieba: part-of-speech tags */
  tags: Map<string, string>
  /** pypinyin: phrase readings */
  phrases: Map<string, Syllable[]>
  /** pypinyin: every prefix of a phrase (its forward maximum matching) */
  phrasePrefixes: Set<string>
  /** pypinyin: a character's first reading */
  chars: Map<string, Syllable>
}

export interface ZhFiles {
  dict: string | Uint8Array
  phrases: string | Uint8Array
  chars: string | Uint8Array
}

/**
 * misaki's own additions to pypinyin's data (ZHFrontend._init_pypinyin; algorithm after
 * misaki, Apache-2.0), already in our syllable form.
 */
const MISAKI_PHRASES: Record<string, string> = {
  '开户行': 'k-ai1 h-u4 h-ang2',
  '发卡行': 'f-a4 k-a3 h-ang2',
  '放款行': 'f-ang4 k-uan3 h-ang2',
  '茧行': 'j-ian3 h-ang2',
  '行号': 'h-ang2 h-ao4',
  '各地': 'g-e4 d-i4',
  '借还款': 'j-ie4 h-uan2 k-uan3',
  '时间为': 'sh-i2 j-ian1 -uei2',
  '为准': '-uei2 zh-uen3',
  '色差': 's-e4 ch-a1',
  '嗲': 'd-ia3',
  '呗': 'b-ei5',
  '不': 'b-u4',
  '咗': 'z-uo5',
  '嘞': 'l-ei5',
  '掺和': 'ch-an1 h-uo5',
}
/**
 * Our own readings (Apache-2.0) for common words whose default reading is wrong, checked against
 * standard dictionaries: bei1 "carry on the back", tan2 "play an instrument", luo4 "fall".
 * They are also added to the segmentation dictionary, so that each is read as one word.
 */
const OUR_WORDS: Record<string, string> = {
  背着: 'b-ei1 zh-e5',
  背书包: 'b-ei1 sh-u1 b-ao1',
  背不动: 'b-ei1 b-u4 d-ong4',
  弹钢琴: 't-an2 g-ang1 q-in2',
  弹吉他: 't-an2 j-i2 t-a1',
  弹奏: 't-an2 z-ou4',
  弹唱: 't-an2 ch-ang4',
  弹得: 't-an2 d-e5',
  落下来: 'l-uo4 x-ia4 l-ai2',
}
/** the frequency an added word gets in the segmentation dictionary */
const OUR_FREQ = 1000

/** misaki puts the neutral reading of de first for this character */
const MISAKI_CHARS: Record<string, string> = { '地': 'd-e5' }

const text = (data: string | Uint8Array): string =>
  typeof data === 'string' ? data : new TextDecoder().decode(data)

const lines = (data: string | Uint8Array): string[] => text(data).split('\n').filter((line) => line.trim())

export function loadZhData(files: ZhFiles): ZhData {
  const freq = new Map<string, number>()
  const tags = new Map<string, string>()
  let total = 0
  for (const line of lines(files.dict)) {
    const [word = '', count = '0', tag] = line.trim().split(' ')
    const n = Number(count)
    freq.set(word, n)
    total += n
    if (tag) tags.set(word, tag)
    for (let i = 1; i < word.length; i++) {
      const prefix = word.slice(0, i)
      if (!freq.has(prefix)) freq.set(prefix, 0)
    }
  }
  const phrases = new Map<string, Syllable[]>()
  for (const line of lines(files.phrases)) {
    const tab = line.indexOf('\t')
    phrases.set(line.slice(0, tab), line.slice(tab + 1).split(' '))
  }
  for (const [word, syllables] of Object.entries({ ...MISAKI_PHRASES, ...OUR_WORDS }))
    phrases.set(word, syllables.split(' '))
  for (const word of Object.keys(OUR_WORDS)) {
    if (freq.get(word)) continue
    freq.set(word, OUR_FREQ)
    tags.set(word, 'v')
    for (let i = 1; i < word.length; i++) if (!freq.has(word.slice(0, i))) freq.set(word.slice(0, i), 0)
  }
  const phrasePrefixes = new Set<string>()
  for (const word of phrases.keys()) for (let i = 1; i <= word.length; i++) phrasePrefixes.add(word.slice(0, i))
  const chars = new Map<string, Syllable>()
  for (const line of lines(files.chars)) {
    const tab = line.indexOf('\t')
    chars.set(line.slice(0, tab), line.slice(tab + 1))
  }
  for (const [char, syllable] of Object.entries(MISAKI_CHARS)) chars.set(char, syllable)
  return { freq, logTotal: Math.log(total), tags, phrases, phrasePrefixes, chars }
}
