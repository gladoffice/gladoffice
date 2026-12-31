// SPDX-License-Identifier: Apache-2.0
/**
 * Count up (docs/spec/editors.md, Count up): the first number of a short text rolls from 0
 * to its value, keeping how it is written (prefix, suffix, separators, decimals, digits'
 * script), with the step's easing (docs/spec/motion/effects.md, 2.1). The value at a time
 * is a function of that time alone, so any frame can be drawn.
 */
import type { ElementAnimation } from '../types'
import { easing, STEPPED_FPS, type Ease } from './easing'
import { countUp } from './effects/count-up'

/** the zero of each decimal-digit script the counter knows (Unicode `Nd` blocks) */
const ZEROS = [
  0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6,
  0xe50, 0xed0, 0xf20, 0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50,
  0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10,
]

/** the zero of a digit's script, or -1 when the character is not a digit */
export function zeroOf(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0
  for (const z of ZEROS) if (cp >= z && cp < z + 10) return z
  return -1
}

/** characters that group thousands or mark decimals between digits */
const SEPARATORS = new Set(['.', ',', ' ', '\u00a0', '\u202f', "'", '\u066b', '\u066c'])
/** a month's name or its abbreviation as a word of its own, or am / pm after a number */
const MONTHS =
  /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?(\s|$)|\d\s*(am|pm)\b/i

/** ISO 4217 currency codes: one may stand right before a number ("NZD65") */
const CURRENCIES =
  'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RMB RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWL'.split(
    ' ',
  )

interface CountToken {
  /** where the number is in the text */
  start: number
  end: number
  /** its value */
  value: number
  decimals: number
  /** the decimal mark, when it has decimals */
  point: string
  /** the grouping mark, and the group sizes from the right (the last one repeats) */
  group: string
  sizes: number[]
  /** the digits' zero code point */
  zero: number
  /** the whole part's width when it is written with leading zeros ("007") */
  pad?: number
}

/**
 * The number a count up rolls: the first one of a text of 24 characters or fewer or of a
 * longer text that opens with it ("45-minute sample programme"; `any`: of any text), or null
 * when the text is not a figure (a year, date, time, phone number, version, range, "3rd"
 * or rank). A currency code may stand right before it ("NZD65"), and a list may follow it
 * ("NZD 65, 2 h": 65 counts).
 */
export function countToken(
  text: string,
  opts: { years?: boolean; any?: boolean } = {},
): CountToken | null {
  const chars = Array.from(text)
  // indices in UTF-16 units of each character
  const at: number[] = []
  let u = 0
  for (const c of chars) {
    at.push(u)
    u += c.length
  }
  at.push(u)
  const first = chars.findIndex((c) => zeroOf(c) >= 0)
  if (first < 0) return null
  const zero = zeroOf(chars[first]!)
  const lead = chars.slice(0, first).join('')
  const code = /(^|[^\p{L}#№])([A-Z]{3})\s?$/u.exec(lead)
  const currency = !!code && CURRENCIES.includes(code[2]!)
  // a code or a version (v2, A4), a rank (#1, №1); a currency code is not one (NZD65)
  if (/[\p{L}#№]$/u.test(lead) && !currency) return null
  // a figure is short, or opens its text: only signs, currency and spaces before it
  const short = text.trim().length <= 24
  if (
    !short &&
    !opts.any &&
    !/^[\s\p{Sc}+\-\u2212~≈]*$/u.test(
      currency ? lead.slice(0, code!.index + code![1]!.length) : lead,
    )
  )
    return null
  // the run: digits of one script with single separators between them
  const groups: string[] = []
  const marks: string[] = []
  let i = first
  let digits = ''
  for (; i < chars.length; i++) {
    const c = chars[i]!
    if (zeroOf(c) === zero) {
      digits += String((c.codePointAt(0) ?? 0) - zero)
      continue
    }
    if (SEPARATORS.has(c) && zeroOf(chars[i + 1] ?? '') === zero) {
      groups.push(digits)
      marks.push(c)
      digits = ''
      continue
    }
    break
  }
  groups.push(digits)
  const rest = chars.slice(i).join('')
  // a range, a date, a time, a phone number: another number joined right after this one
  // (a comma and a space start a list instead: "65, 2 h"; before a year it is a date)
  if (/^\s?([-\u2010-\u2015/:~.]\s?|,)\p{Nd}|^,\s\p{Nd}{4}(\D|$)/u.test(rest)) return null
  if (/^(st|nd|rd|th)\b/i.test(rest)) return null
  // a date or a time: a month or am / pm in the text (in a long one, in the words within
  // 24 characters of the number)
  let a = 0
  let b = chars.length
  if (!short) {
    a = Math.max(0, first - 24)
    b = Math.min(b, i + 24)
    while (a > 0 && /\S/.test(chars[a - 1]!)) a--
    while (b < chars.length && /\S/.test(chars[b]!)) b++
  }
  const near = chars.slice(a, b)
  if (MONTHS.test(near.join(''))) return null
  // many digits outside the number: a phone number or a code
  const all = near.filter((c) => zeroOf(c) >= 0).length
  const own = groups.join('').length
  if (all > own && all >= 7) return null

  // which mark is the decimal point: the last one, when it differs from the others or
  // stands once before other than three digits
  let point = ''
  let decimals = ''
  const kinds = [...new Set(marks)]
  const last = marks.at(-1)
  if (last !== undefined) {
    const decimalLike = last === '.' || last === ',' || last === '\u066b'
    const lastGroup = groups.at(-1)!
    if (kinds.length > 1) {
      if (!decimalLike || marks.filter((m) => m === last).length > 1) return null
      point = last
    } else if (marks.length === 1 && lastGroup.length !== 3) {
      if (!decimalLike) return null
      point = last
    }
    if (point) {
      decimals = groups.pop()!
      marks.pop()
    }
  }
  const group = marks[0] ?? ''
  if (marks.some((m) => m !== group)) return null
  // thousands groups: three digits at the right, then twos or threes, one to three first
  const sizes = groups
    .slice(1)
    .map((g) => g.length)
    .reverse()
  if (groups.length > 1) {
    if (sizes[0] !== 3 || sizes.some((n) => n !== 2 && n !== 3)) return null
    if (groups[0]!.length < 1 || groups[0]!.length > 3) return null
  }
  const whole = groups.join('')
  // a year standing alone: no grouping, no currency, percent or multiplier
  const yearLike = !group && !point && whole.length === 4 && +whole >= 1800 && +whole <= 2199
  if (yearLike && !opts.years && !/\p{Sc}/u.test(text) && !/^\s?[%‰×x]/u.test(rest)) return null
  return {
    start: at[first]!,
    end: at[i]!,
    value: Number(`${whole}${decimals ? `.${decimals}` : ''}`),
    decimals: decimals.length,
    point,
    group,
    sizes: sizes.length ? sizes : [3],
    zero,
    ...(!group && whole.length > 1 && whole[0] === '0' ? { pad: whole.length } : {}),
  }
}

/** a value written as the token writes its number */
function format(token: CountToken, value: number): string {
  const [whole = '0', fraction = ''] = value.toFixed(token.decimals).split('.')
  let left = whole.padStart(token.pad ?? 0, '0')
  const parts: string[] = []
  if (token.group) {
    let k = 0
    while (left.length > (token.sizes[Math.min(k, token.sizes.length - 1)] ?? 3)) {
      const n = token.sizes[Math.min(k, token.sizes.length - 1)] ?? 3
      parts.unshift(left.slice(-n))
      left = left.slice(0, -n)
      k++
    }
  }
  parts.unshift(left)
  const latin = parts.join(token.group) + (fraction ? token.point + fraction : '')
  return latin.replace(/[0-9]/g, (d) => String.fromCodePoint(token.zero + Number(d)))
}

/**
 * The curve a count up counts with: the step's easing, else the effect's own (`classic`,
 * eased out); a stepped rate (`on-twos`) keeps the effect's curve, as its fade does
 */
function countEasing(spec?: string): Ease {
  return easing(spec && !(spec in STEPPED_FPS) ? spec : (countUp.easing as string))
}

/** The number at time `t` (0–1) of its count, written as the text writes it. */
function numberAt(token: CountToken, t: number, ease: Ease): string {
  return format(token, token.value * ease(Math.min(1, Math.max(0, t))))
}

/** The text at time `t` (0–1) of a count up eased by `spec`: its own text from t = 1 on. */
export function countUpAt(text: string, t: number, spec?: string): string {
  const token = countToken(text)
  if (!token || t >= 1) return text
  return text.slice(0, token.start) + numberAt(token, t, countEasing(spec)) + text.slice(token.end)
}

/**
 * The frames a player shows (one each 1/60 s of `duration`, eased by the step's easing
 * `spec`): the number as written (`number`, which the player finds in the element's text)
 * and what stands in its place.
 */
export function countUpFrames(
  text: string,
  duration: number,
  spec?: string,
): { number: string; frames: string[] } | null {
  const token = countToken(text)
  if (!token) return null
  const ease = countEasing(spec)
  const number = text.slice(token.start, token.end)
  const n = Math.max(2, Math.round((duration / 1000) * 60) + 1)
  const frames = Array.from({ length: n }, (_, i) =>
    i === n - 1 ? number : numberAt(token, i / (n - 1), ease),
  )
  return { number, frames }
}

/** the most texts a count up's list holds: ten a second for three minutes */
export const COUNT_TEXTS_MAX = 1800
const COUNT_TEXT_LENGTH = 60

/** The frames of a count up: its list of texts (`params.kf`, count-up.ts), else its number's. */
export function countStepFrames(
  text: string,
  a: Pick<ElementAnimation, 'duration' | 'easing' | 'params'>,
): { number: string; frames: string[] } | null {
  if (a.params?.kf === undefined) return countUpFrames(text, a.duration, a.easing)
  let list: unknown
  try {
    list = JSON.parse(String(a.params.kf))
  } catch {
    return null
  }
  if (!text || !Array.isArray(list)) return null
  const frames = list
    .slice(0, COUNT_TEXTS_MAX)
    .filter((t) => typeof t === 'string')
    .map((t: string) => t.slice(0, COUNT_TEXT_LENGTH))
  return frames.length ? { number: text, frames: [...frames, text] } : null
}

/**
 * The number a count up shows `local` ms into its run of `duration` ms: the frame begun by
 * then, the number as written once it has played (the player picks the same frame)
 */
export function countFrame(
  count: { number: string; frames: string[] },
  local: number,
  duration: number,
): string {
  const last = count.frames.length - 1
  if (local >= duration || last < 0) return count.number
  return count.frames[Math.min(last, Math.max(0, Math.floor((local / duration) * last)))]!
}

/**
 * A value bound to the scroll (docs/spec/motion.md, 9.11, `scroll-value`): `n` frames of the
 * text's first time (`HH:MM`, from the time `from`, by the minute begun) or else its first
 * number (years too, from the number `from`), evenly from `from` to the text as written.
 */
export function valueFrames(
  text: string,
  from: number | string,
  n = 121,
): { number: string; frames: string[] } | null {
  const steps = (f: (k: number) => string) => Array.from({ length: n }, (_, i) => f(i / (n - 1)))
  const time = /(\d{1,2}):(\d{2})/.exec(text)
  if (time) {
    const mins = (h: string, m: string) => Number(h) * 60 + Number(m)
    const end = mins(time[1]!, time[2]!)
    const start = /^(\d{1,2}):(\d{2})$/.exec(String(from))
    const begin = start ? mins(start[1]!, start[2]!) : 0
    const pad = (v: number, w: number) => String(v).padStart(w, '0')
    return {
      number: time[0],
      frames: steps((k) => {
        const m = Math.floor(begin + (end - begin) * k + 1e-9)
        return pad(Math.floor(m / 60) % 24, time[1]!.length) + ':' + pad(m % 60, 2)
      }),
    }
  }
  const token = countToken(text, { years: true, any: true })
  if (!token) return null
  const start = Number(from) || 0
  const number = text.slice(token.start, token.end)
  return {
    number,
    frames: steps((k) => (k >= 1 ? number : format(token, start + (token.value - start) * k))),
  }
}
