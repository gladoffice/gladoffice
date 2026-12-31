// SPDX-License-Identifier: Apache-2.0
/** Kana, hangul and pinyin, whose signs are their sounds (docs/spec/music/singer.md). */
import { isVowelPhone, phonesOf, type PhoneName } from './phones'
import { joined } from './spelling'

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
