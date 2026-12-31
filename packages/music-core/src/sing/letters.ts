// SPDX-License-Identifier: Apache-2.0
/**
 * Languages whose spelling says how a syllable sounds (docs/spec/music/singer.md): rules from
 * spelling to phones, tried in order at each place, then the letters' plain values.
 */
import { isVowelPhone, phonesOf, type PhoneName } from './phones'

type Rules = [spelling: string, phones: string][]

const PLAIN: Record<string, string> = {
  a: 'A',
  b: 'B',
  c: 'K',
  d: 'D',
  e: 'E',
  f: 'F',
  g: 'G',
  h: 'HH',
  i: 'IY',
  j: 'ZH',
  k: 'K',
  l: 'L',
  m: 'M',
  n: 'N',
  o: 'O',
  p: 'P',
  q: 'K',
  r: 'DX',
  s: 'S',
  t: 'T',
  u: 'UW',
  v: 'V',
  w: 'W',
  x: 'K S',
  y: 'Y',
  z: 'Z',
  ß: 'S',
  ə: 'AX',
}

const ITALIAN: Rules = [
  ['gli(?=[aeou])', 'L Y'],
  ['gli', 'L Y IY'],
  ['gn', 'N Y'],
  ['sci(?=[aou])', 'SH'],
  ['sc(?=[eièé])', 'SH'],
  ['c?ci(?=[aou])', 'T SH'],
  ['c?c(?=[eièéì])', 'T SH'],
  ['g?gi(?=[aou])', 'D ZH'],
  ['g?g(?=[eièéì])', 'D ZH'],
  ['c?ch', 'K'],
  ['g?gh', 'G'],
  ['qu', 'K W'],
  ['zz?', 'T S'],
  ['rr', 'DX DX'],
  ['h', ''],
]
const LANGUAGES: Record<string, Rules> = {
  es: [
    ['ch', 'T SH'],
    ['ll', 'Y'],
    ['rr|^r', 'DX DX'],
    ['qu(?=[eiéí])', 'K'],
    ['gu(?=[eiéí])', 'G'],
    ['gü', 'G W'],
    ['c(?=[eiéí])|z', 'S'],
    ['j|g(?=[eiéí])', 'HH'],
    ['ñ', 'N Y'],
    ['v', 'B'],
    ['y$', 'IY'],
    ['h', ''],
  ],
  it: ITALIAN,
  la: [
    ['ae|oe', 'E'],
    ['ti(?=[aeou])', 'T S Y'],
    ['ph', 'F'],
    ['th', 'T'],
    ['y', 'IY'],
    ['j', 'Y'],
    ...ITALIAN,
  ],
  de: [
    ['tsch', 'T SH'],
    ['sch', 'SH'],
    ['chs', 'K S'],
    ['(?<=[aou])ch', 'KH'],
    ['ch', 'X'],
    ['ei|ai|ey|ay', 'A ~IH'],
    ['eu|äu', 'AO ~IH'],
    ['au', 'A ~UH'],
    ['ie', 'IY'],
    ['aa|ah', 'A'],
    ['ee|eh', 'E'],
    ['oo|oh', 'O'],
    ['ä', 'EH'],
    ['öh?', 'OE'],
    ['üh?|y', 'UE'],
    ['^st', 'SH T'],
    ['^sp', 'SH P'],
    ['ss|ß', 'S'],
    ['s(?=[aeiouäöüə])', 'Z'],
    ['tz|z', 'T S'],
    ['w', 'V'],
    ['v', 'F'],
    ['j', 'Y'],
    ['qu', 'K V'],
    ['ck', 'K'],
    ['ph', 'F'],
    ['th', 'T'],
    ['ng', 'NG'],
    ['b$', 'P'],
    ['d$', 'T'],
    ['g$', 'K'],
    ['ər$', 'AH'],
    ['r(?![aeiouäöüə])', '~AH'],
    ['r', 'R'],
  ],
  id: [
    ['ng', 'NG'],
    ['ny', 'N Y'],
    ['sy', 'SH'],
    ['kh', 'KH'],
    ['c', 'T SH'],
    ['j', 'D ZH'],
  ],
}
LANGUAGES.ms = LANGUAGES.id!
/** Latin letters of any other language, and Japanese in Latin letters */
const OTHER: Rules = [
  ['sh', 'SH'],
  ['ch', 'T SH'],
  ['ts', 'T S'],
  ['j', 'D ZH'],
  ['ng', 'NG'],
  ['y$', 'IY'],
]

const compiled = new Map<Rules, RegExp>()
function matcher(rules: Rules): RegExp {
  let regex = compiled.get(rules)
  if (!regex)
    compiled.set(rules, (regex = new RegExp(rules.map(([s]) => `(${s})`).join('|'), 'yu')))
  return regex
}

/** i and u beside another vowel glide (pia-no, lau-da); a doubled sound is one. */
function joined(phones: PhoneName[]): PhoneName[] {
  const out: PhoneName[] = []
  phones.forEach((p, i) => {
    const last = out.at(-1)
    const high = p === 'IY' || p === 'UW'
    if (p === last && p !== 'DX') return
    if (high && last && isVowelPhone(last)) out.push(p === 'IY' ? '~IH' : '~UH')
    else if (high && isVowelPhone(phones[i + 1] ?? '') && phones[i + 1] !== p)
      out.push(p === 'IY' ? 'Y' : 'W')
    else out.push(p)
  })
  return out
}

/** The phones of a syllable in Latin letters. `inner`: it is not its word's first or only one. */
export function letterPhones(text: string, lang: string, inner: boolean): PhoneName[] {
  const rules = LANGUAGES[lang] ?? OTHER
  const regex = matcher(rules)
  const phones = text
    .normalize('NFC')
    .toLowerCase()
    .split(/[\s\u203F-]+/)
    .flatMap((plain) => {
      let word = plain.replace(/[^\p{L}\p{M}]/gu, '')
      // German: the e of an ending (Lie-be, wie-der)
      if (lang === 'de' && inner) word = word.replace(/e(?=[nlrmst]{0,2}$)/, 'ə')
      const out: PhoneName[] = []
      for (let i = 0; i < word.length;) {
        regex.lastIndex = i
        const match = regex.exec(word)
        if (match) {
          out.push(...phonesOf(rules[match.slice(1).findIndex((g) => g !== undefined)]![1]))
          i += match[0].length
        } else out.push(...phonesOf(PLAIN[word[i++]!.normalize('NFD')[0]!] ?? ''))
      }
      return out
    })
  return joined(phones)
}

const KANA_ROWS: Record<string, string> = {
  '': 'あいうえお',
  K: 'かきくけこ',
  G: 'がぎぐげご',
  S: 'さ すせそ',
  Z: 'ざ ずぜぞ',
  T: 'た  てと',
  D: 'だ  でど',
  N: 'なにぬねの',
  HH: 'はひ へほ',
  B: 'ばびぶべぼ',
  P: 'ぱぴぷぺぽ',
  M: 'まみむめも',
  Y: 'や ゆ よ',
  DX: 'らりるれろ',
  W: 'わ   ',
  V: '  ゔ  ',
}
const KANA_VOWELS = ['A', 'IY', 'EU', 'E', 'O']
let kana: Map<string, string> | undefined
function kanaTable(): Map<string, string> {
  if (kana) return kana
  kana = new Map([
    ['し', 'SH IY'],
    ['ち', 'T SH IY'],
    ['つ', 'T S EU'],
    ['ふ', 'F EU'],
    ['じ', 'D ZH IY'],
    ['ぢ', 'D ZH IY'],
    ['づ', 'Z EU'],
    ['を', 'O'],
    ['ん', 'N'],
  ])
  for (const [consonant, row] of Object.entries(KANA_ROWS))
    [...row].forEach((c, i) => {
      if (c !== ' ') kana!.set(c, `${consonant} ${KANA_VOWELS[i]}`.trim())
    })
  return kana
}
const SMALL: Record<string, string> = {
  ゃ: 'Y A',
  ゅ: 'Y EU',
  ょ: 'Y O',
  ぁ: 'A',
  ぃ: 'IY',
  ぅ: 'EU',
  ぇ: 'E',
  ぉ: 'O',
}

/** The phones of kana; a small vowel or y replaces the vowel before it (shi + small ya, fu + small a). */
export function kanaPhones(text: string): PhoneName[] {
  const out: PhoneName[] = []
  for (const char of text.normalize('NFC')) {
    // katakana lie 0x60 above hiragana
    const c = /[ァ-ヶ]/.test(char) ? String.fromCharCode(char.charCodeAt(0) - 0x60) : char
    const small = SMALL[c]
    if (small) {
      if (out.length && isVowelPhone(out.at(-1)!)) out.pop()
      const palatal = out.at(-1) === 'SH' || out.at(-1) === 'ZH'
      out.push(...phonesOf(palatal ? small.replace('Y ', '') : small))
    } else out.push(...phonesOf(kanaTable().get(c) ?? ''))
  }
  return joined(out)
}

const HANGUL_START = 'G,K,N,D,T,DX,M,B,P,S,S,,D ZH,T SH,T SH,K,T,P,HH'.split(',')
const HANGUL_VOWEL =
  'A,EH,Y A,Y EH,AH,E,Y AH,Y E,O,W A,W EH,W E,Y O,UW,W AH,W E,W IY,Y UW,EU,EU ~IH,IY'.split(',')
const HANGUL_END = ',K,K,K,N,N,N,T,L,K,M,L,L,L,P,L,M,P,P,T,T,NG,T,T,K,T,P,'.split(',')

/** The phones of hangul: each character spells its start, vowel and end. */
export const hangulPhones = (text: string): PhoneName[] =>
  [...text.normalize('NFC')].flatMap((char) => {
    const code = char.charCodeAt(0) - 0xac00
    if (code < 0 || code >= 11172) return []
    return phonesOf(
      [
        HANGUL_START[Math.floor(code / 588)],
        HANGUL_VOWEL[Math.floor((code % 588) / 28)],
        HANGUL_END[code % 28],
      ]
        .filter(Boolean)
        .join(' '),
    )
  })

const PINYIN_START: Record<string, string> = {
  b: 'B',
  p: 'P',
  m: 'M',
  f: 'F',
  d: 'D',
  t: 'T',
  n: 'N',
  l: 'L',
  g: 'G',
  k: 'K',
  h: 'HH',
  j: 'D X',
  q: 'T X',
  x: 'X',
  zh: 'D SH',
  ch: 'T SH',
  sh: 'SH',
  r: 'R',
  z: 'D S',
  c: 'T S',
  s: 'S',
}
const PINYIN_END: Record<string, string> = {
  a: 'A',
  o: 'AO',
  e: 'EE',
  ai: 'A ~IH',
  ei: 'E ~IY',
  ao: 'A ~O',
  ou: 'O ~UW',
  an: 'A N',
  en: 'AX N',
  ang: 'AA NG',
  eng: 'EE NG',
  ong: 'O NG',
  er: 'AH ~ER',
  i: 'IY',
  ie: 'Y EH',
  iou: 'Y O ~UW',
  ian: 'Y EH N',
  in: 'IY N',
  ing: 'IY NG',
  iong: 'YU O NG',
  u: 'UW',
  uo: 'W AO',
  uei: 'W E ~IY',
  uen: 'W AX N',
  v: 'UE',
  ve: 'YU EH',
  van: 'YU EH N',
  vn: 'UE N',
}
/** The phones of a reading of `models/sing-zh.txt`: "zh-ong", "-an". */
export function pinyinPhones(reading: string): PhoneName[] {
  const [start = '', end = ''] = reading.split('-')
  const buzz = end === 'i' && (/^[zcs]$/.test(start) ? 'IZ' : /^(?:[zcs]h|r)$/.test(start) && 'IR')
  // ia, iao, iang and ua, uai, uan, uang: the glide and the rest
  const vowel =
    buzz || (PINYIN_END[end] ?? `${end[0] === 'i' ? 'Y' : 'W'} ${PINYIN_END[end.slice(1)] ?? 'A'}`)
  return phonesOf(`${PINYIN_START[start] ?? ''} ${vowel}`.trim())
}
