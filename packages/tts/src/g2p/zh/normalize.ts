// SPDX-License-Identifier: Apache-2.0
/**
 * Reads numbers in Chinese text out as Chinese words (our own rules, docs/spec/tts.md, 3;
 * the cardinal follows cn2an's an2cn "low" mode, which misaki uses, so that plain numbers
 * read as misaki reads them) and maps full-width punctuation as misaki's map_punctuation.
 * Every output character remembers the input span it came from, so the G2P's words can
 * point back at the text as written.
 */

/** normalised text; out[i] came from input[from[i], to[i]) */
interface Mapped {
  text: string
  from: number[]
  to: number[]
}

const DIGIT = '零一二三四五六七八九'
const UNITS = [
  '',
  '十',
  '百',
  '千',
  '万',
  '十',
  '百',
  '千',
  '亿',
  '十',
  '百',
  '千',
  '万',
  '十',
  '百',
  '千',
]
/** words after which 2 reads liang3 */
const LIANG_BEFORE =
  /^(小时|分钟|公斤|千克|公里|千米|厘米|毫米|星期|个月|[个位只条张本次件种台辆家名双对份杯瓶块片天周岁倍斤吨米元万千亿口层句遍门所间部套首碗盘])/
/** cn2an's measure words, after which a-b reads "a to b" */
const RANGE_BEFORE =
  /^(斤|克|千克|公斤|吨|米|厘米|毫米|公里|升|毫升|元|角|分|个|只|条|张|块|瓶|杯|份|本|辆|台|匹|头|位|亩|小时|分钟|秒|天|半)/

/** misaki's map_punctuation */
const PUNCT: Record<string, string> = {
  '、': ', ',
  '，': ', ',
  '。': '. ',
  '．': '. ',
  '！': '! ',
  '：': ': ',
  '；': '; ',
  '？': '? ',
  '«': ' “',
  '»': '” ',
  '《': ' “',
  '》': '” ',
  '「': ' “',
  '」': '” ',
  '【': ' “',
  '】': '” ',
  '（': ' (',
  '）': ') ',
}

const digits = (s: string): string => [...s].map((d) => DIGIT[Number(d)] ?? d).join('')
/** phone numbers and codes: one is read yao1, as is usual for digit strings */
const phoneDigits = (s: string): string => digits(s).replaceAll('一', '幺')

/** an integer as cn2an's an2cn(..., "low") reads it */
export function cardinal(numeral: string): string {
  const s = numeral.replace(/^0+(?=\d)/, '')
  if (s.length > UNITS.length) return digits(s)
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i])
    const place = s.length - i - 1
    if (d) out += (DIGIT[d] ?? '') + UNITS[place]
    else {
      if (place % 4 === 0) out += DIGIT[0] + (UNITS[place] ?? '')
      if (i > 0 && !out.endsWith('零')) out += '零'
    }
  }
  out = out
    .replaceAll('零零', '零')
    .replaceAll('零万', '万')
    .replaceAll('零亿', '亿')
    .replaceAll('亿万', '亿')
  out = out.replace(/^零+|零+$/g, '')
  out = out.replace(/([万亿])零([一二三四五六七八九][千])/g, '$1$2')
  if (out.startsWith('一十')) out = out.slice(1)
  return out || '零'
}

/** a decimal number: cardinal integer part, digits after the point */
const decimal = (int: string, frac?: string): string =>
  cardinal(int.replaceAll(',', '')) + (frac ? '点' + digits(frac) : '')

/** liang3 for a leading two before qian1, wan4 or yi4 (2000 reads liang3 qian1) */
const liangLead = (words: string): string => words.replace(/^二(?=[千万亿])/, '两')

function yuan(amount: string): string {
  const [int = '0', frac = ''] = amount.replaceAll(',', '').split('.')
  const jiao = Number(frac[0] ?? 0)
  const fen = Number(frac[1] ?? 0)
  const whole = Number(int) > 0
  let out = whole ? liangLead(int === '2' ? '两' : cardinal(int)) + '元' : ''
  if (jiao) out += cardinal(String(jiao)) + '角'
  if (fen) out += (whole && !jiao ? '零' : '') + cardinal(String(fen)) + '分'
  return out || '零元'
}

const validDate = (m: number, d: number): boolean => m >= 1 && m <= 12 && d >= 1 && d <= 31

interface Rule {
  re: RegExp
  read: (m: RegExpExecArray, prev: string, rest: string) => string | null
}

/** tried in this order at the start of every number (or currency sign) */
const RULES: Rule[] = [
  {
    // ISO and slash dates: 2026-11-18
    re: /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d])/y,
    read: (m) =>
      validDate(Number(m[2]), Number(m[3]))
        ? `${digits(m[1] ?? '')}年${cardinal(m[2] ?? '')}月${cardinal(m[3] ?? '')}日`
        : null,
  },
  {
    // times: 14:05, 9:00:30
    re: /(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\d:])/y,
    read: (m) => {
      const h = Number(m[1])
      const min = Number(m[2])
      if (h > 24 || min > 59) return null
      let out = (h === 2 ? '两' : cardinal(String(h))) + '点'
      if (min) out += (min < 10 ? '零' : '') + cardinal(String(min)) + '分'
      if (m[3] && Number(m[3])) out += cardinal(String(Number(m[3]))) + '秒'
      return out
    },
  },
  // phone-like groups: 010-12345678, 400-800-8888
  {
    re: /(\d{3,4})-(\d{3,8})(?:-(\d{3,8}))?(?![\d])/y,
    read: (m) => phoneDigits(m.slice(1).join('')),
  },
  {
    // ranges before a measure word: 3-5 ge4
    re: /(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)/y,
    read: (m, _prev, rest) => {
      if (!RANGE_BEFORE.test(rest)) return null
      const [a = '', b = ''] = [m[1], m[2]]
      return (
        decimal(...(a.split('.') as [string, string?])) +
        '到' +
        decimal(...(b.split('.') as [string, string?]))
      )
    },
  },
  {
    // month/day or a fraction: 11/18, 1/3
    re: /(\d+)\/(\d+)(?![\d])/y,
    read: (m) => {
      const [a = '', b = ''] = [m[1], m[2]]
      if (validDate(Number(a), Number(b)) && (Number(b) > 12 || /^0/.test(a) || /^0/.test(b)))
        return `${cardinal(a)}月${cardinal(b)}日`
      return `${cardinal(b)}分之${cardinal(a)}`
    },
  },
  // money
  { re: /[¥￥]\s?(\d[\d,]*(?:\.\d+)?)/y, read: (m) => yuan(m[1] ?? '') },
  { re: /(\d[\d,]*\.\d{1,2})元/y, read: (m) => yuan(m[1] ?? '') },
  {
    re: /([$€£])\s?(\d[\d,]*)(?:\.(\d+))?/y,
    read: (m) => {
      const int = (m[2] ?? '').replaceAll(',', '')
      const name = m[1] === '$' ? '美元' : m[1] === '€' ? '欧元' : '英镑'
      return (m[3] ? decimal(int, m[3]) : int === '2' ? '两' : liangLead(cardinal(int))) + name
    },
  },
  // percentages and degrees Celsius
  {
    re: /(-?)(\d[\d,]*)(?:\.(\d+))?[%％]/y,
    read: (m) => '百分之' + (m[1] ? '负' : '') + decimal(m[2] ?? '', m[3]),
  },
  {
    re: /(-?)(\d+)(?:\.(\d+))?℃/y,
    read: (m) => (m[1] ? '负' : '') + decimal(m[2] ?? '', m[3]) + '摄氏度',
  },
  // digit strings: a leading zero, or eleven digits and more (phone numbers)
  { re: /(0\d+|\d{11,})(?![\d.])/y, read: (m) => phoneDigits(m[1] ?? '') },
  // four-digit years
  { re: /(\d{4})(?=年)/y, read: (m) => digits(m[1] ?? '') },
  {
    // any other number, with thousands separators, a sign and decimals
    re: /(-?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/y,
    read: (m, prev, rest) => {
      const int = (m[2] ?? '').replaceAll(',', '')
      let words = decimal(int, m[3])
      if (!m[3] && prev !== '第') {
        if (int === '2' && LIANG_BEFORE.test(rest)) words = '两'
        else words = liangLead(words)
      }
      return (m[1] ? '负' : '') + words
    },
  },
]

const START = /[0-9¥￥$€£-]/

export function normalize(input: string): Mapped {
  const src = input.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
  const out: Mapped = { text: '', from: [], to: [] }
  const emit = (text: string, from: number, to: number) => {
    out.text += text
    for (let k = 0; k < text.length; k++) {
      out.from.push(from)
      out.to.push(to)
    }
  }
  let i = 0
  while (i < src.length) {
    const ch = src[i] ?? ''
    const prev = src[i - 1] ?? ''
    // a number starts here, not inside another number; a minus sign not after a word
    const next = src[i + 1] ?? ''
    if (
      START.test(ch) &&
      !/[0-9.]/.test(prev) &&
      (ch !== '-' || (/\d/.test(next) && !/[A-Za-z]/.test(prev)))
    ) {
      let done = false
      for (const rule of RULES) {
        rule.re.lastIndex = i
        const m = rule.re.exec(src)
        if (!m) continue
        const read = rule.read(m, prev, src.slice(i + m[0].length, i + m[0].length + 2))
        if (read === null) continue
        emit(read, i, i + m[0].length)
        i += m[0].length
        done = true
        break
      }
      if (done) continue
    }
    emit(PUNCT[ch] ?? ch, i, i + 1)
    i++
  }
  return out
}
