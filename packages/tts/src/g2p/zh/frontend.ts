// SPDX-License-Identifier: Apache-2.0
/**
 * Chinese text (numbers already read out, Latin removed) to Kokoro v1.1 phonemes, as misaki's
 * ZHFrontend (zh_frontend.py; algorithm after misaki and PaddleSpeech, Apache-2.0): tagged
 * words, merges for tone sandhi, pinyin, sandhi, erhua, then misaki's zhuyin-like symbols
 * with tone digits. Words are joined by '/', marks keep their spaces.
 */
import type { Syllable, ZhData } from './data'
import { lazyPinyin } from './pinyin'
import { ownReadings } from './polyphones'
import { modifiedTone, preMerge, type Seg } from './sandhi'
import { posCut } from './segment'

export const UNK = '❓'

/** misaki's ZH_MAP: initials, finals and the marks that pass through */
const ZH_MAP: Record<string, string> = {
  b: 'ㄅ',
  p: 'ㄆ',
  m: 'ㄇ',
  f: 'ㄈ',
  d: 'ㄉ',
  t: 'ㄊ',
  n: 'ㄋ',
  l: 'ㄌ',
  g: 'ㄍ',
  k: 'ㄎ',
  h: 'ㄏ',
  j: 'ㄐ',
  q: 'ㄑ',
  x: 'ㄒ',
  zh: 'ㄓ',
  ch: 'ㄔ',
  sh: 'ㄕ',
  r: 'ㄖ',
  z: 'ㄗ',
  c: 'ㄘ',
  s: 'ㄙ',
  a: 'ㄚ',
  o: 'ㄛ',
  e: 'ㄜ',
  ie: 'ㄝ',
  ai: 'ㄞ',
  ei: 'ㄟ',
  ao: 'ㄠ',
  ou: 'ㄡ',
  an: 'ㄢ',
  en: 'ㄣ',
  ang: 'ㄤ',
  eng: 'ㄥ',
  er: 'ㄦ',
  i: 'ㄧ',
  u: 'ㄨ',
  v: 'ㄩ',
  ii: 'ㄭ',
  iii: '十',
  ve: '月',
  ia: '压',
  ian: '言',
  iang: '阳',
  iao: '要',
  in: '阴',
  ing: '应',
  iong: '用',
  iou: '又',
  ong: '中',
  ua: '穵',
  uai: '外',
  uan: '万',
  uang: '王',
  uei: '为',
  uen: '文',
  ueng: '瓮',
  uo: '我',
  van: '元',
  vn: '云',
}
for (const p of ';:,.!?/—…"()“” 12345R') ZH_MAP[p] = p

const PUNC = new Set(';:,.!?—…"()“”')
const X_ENG = new Set(['x', 'eng'])
const ER = '儿'

/** misaki's must_erhua and not_erhua */
const MUST_ERHUA = new Set(
  '妥妥儿 媳妇儿 寻老礼儿 小院儿 撒欢儿 老汉儿 胡同儿 范儿 '.trim().split(' '),
)
const NOT_ERHUA = new Set(
  (
    '一儿 为儿 乞儿 体弱儿 侄儿 侄孙儿 俺儿 可儿 女儿 妻儿 婴儿 婴幼儿 ' +
    '孙儿 孤儿 少儿 幼儿 应采儿 患儿 我儿 护儿 拐儿 救儿 替儿 有儿 流浪儿 ' +
    '混血儿 狗儿 猪儿 猫儿 男儿 瞒儿 祖儿 红孩儿 美儿 聋儿 脑瘫儿 舫儿 ' +
    '花儿 虐儿 虫儿 蜜雪儿 连体儿 马儿 鸟儿 '
  )
    .trim()
    .split(' '),
)

interface ZhToken {
  /** offsets into the text given to zhFrontend */
  start: number
  end: number
  tag: string
  /** null: no reading (misaki writes its unknown mark) */
  phonemes: string | null
  whitespace: string
}

function initialsFinals(
  word: string,
  data: ZhData,
  own: ReadonlyMap<number, string>,
  start: number,
): { initials: string[]; finals: string[] } {
  const { initials, finals } = lazyPinyin(word, data, own, start)
  ;[...word].forEach((c, i) => {
    if (c === '嗯') finals[i] = 'n2'
  })
  initials.forEach((c, i) => {
    const v = finals[i] ?? ''
    if (!/^i\d/.test(v)) return
    if (['z', 'c', 's'].includes(c)) finals[i] = v.replace('i', 'ii')
    else if (['zh', 'ch', 'sh', 'r'].includes(c)) finals[i] = v.replace('i', 'iii')
  })
  return { initials, finals }
}

function erhua(
  initials: string[],
  finals: string[],
  word: string,
  pos: string,
): [string[], string[]] {
  const last = finals.length - 1
  if (word[last] === ER && finals[last] === 'er1') finals[last] = 'er2'
  if (!MUST_ERHUA.has(word) && (NOT_ERHUA.has(word) || ['a', 'j', 'nr'].includes(pos)))
    return [initials, finals]
  if (finals.length !== word.length) return [initials, finals]
  const newInitials: string[] = []
  const newFinals: string[] = []
  finals.forEach((phn, i) => {
    const prev = newFinals.length - 1
    if (
      i === last &&
      word[i] === ER &&
      ['er2', 'er5'].includes(phn) &&
      !NOT_ERHUA.has(word.slice(-2)) &&
      prev >= 0
    ) {
      const f = newFinals[prev] ?? ''
      newFinals[prev] = f.slice(0, -1) + 'R' + f.slice(-1)
    } else {
      newInitials.push(initials[i] ?? '')
      newFinals.push(phn)
    }
  })
  return [newInitials, newFinals]
}

function symbols(initials: string[], finals: string[]): string {
  const phones: string[] = []
  initials.forEach((c, i) => {
    const v = finals[i] ?? ''
    if (c) phones.push(c)
    if (v && (!PUNC.has(v) || v !== c)) phones.push(v)
  })
  return phones
    .join('_')
    .replaceAll('_eR', '_er')
    .replaceAll('R', '_R')
    .replace(/(?=\d)/g, '_')
    .split('_')
    .map((p) => ZH_MAP[p] ?? UNK)
    .join('')
}

const isHanWord = (word: string): boolean => [...word].every((c) => c >= '一' && c <= '鿿')

/**
 * misaki's ZHFrontend.__call__, with each token's span in `text`; `settled` gives the reading of
 * a character that the text as written leaves no doubt about (traditional.ts)
 */
export function zhFrontend(
  text: string,
  data: ZhData,
  settled: (at: number) => Syllable | undefined,
): ZhToken[] {
  const cut = posCut(text, data).map((t): Seg => [t.word, t.tag])
  const own = ownReadings(cut, data)
  for (let i = 0; i < text.length; i++) {
    const reading = settled(i)
    if (reading) own.set(i, reading)
  }
  const seg = preMerge(cut, data, own)
  const tokens: ZhToken[] = []
  let at = 0
  for (const [word, tag] of seg) {
    const start = at
    at += word.length
    let pos = tag
    if (pos === 'x' && isHanWord(word)) pos = 'X'
    else if (pos !== 'x' && PUNC.has(word)) pos = 'x'
    const token: ZhToken = { start, end: at, tag: pos, phonemes: null, whitespace: '' }
    const last = tokens[tokens.length - 1]
    if (X_ENG.has(pos)) {
      if (!/^\s+$/.test(word)) {
        if (pos === 'x' && PUNC.has(word)) token.phonemes = word
        tokens.push(token)
      } else if (last) last.whitespace += word
      continue
    }
    if (last && !X_ENG.has(last.tag) && !last.whitespace) last.whitespace = '/'
    const { initials, finals } = initialsFinals(word, data, own, start)
    const toned = modifiedTone(
      word,
      pos,
      finals,
      data,
      text.slice(start - 1, start),
      text.slice(at, at + 2),
    )
    const [i2, f2] = erhua(initials, toned, word, pos)
    token.phonemes = symbols(i2, f2)
    tokens.push(token)
  }
  return tokens
}
