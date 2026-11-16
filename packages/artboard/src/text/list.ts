// SPDX-License-Identifier: Apache-2.0
// Bullets and numbering (docs/spec/editors.md, Bullets and numbering): a list item's marker.
import type { NumberStyle, TextElement, TextParagraph } from '../types'

export const BULLETS = ['•', '○', '■', '□', '◆', '➢', '✓', '–']
export const NUMBER_STYLES: NumberStyle[] = [
  'arabicPeriod',
  'arabicParenR',
  'alphaLcPeriod',
  'alphaUcPeriod',
  'alphaLcParenR',
  'romanLcPeriod',
  'romanUcPeriod',
]

const roman = (n: number): string => {
  const table: [number, string][] = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ]
  let out = ''
  for (const [v, s] of table)
    while (n >= v) {
      out += s
      n -= v
    }
  return out
}
/** a, b, … z, aa, bb (PowerPoint's alphabetic numbering repeats the letter) */
const alpha = (n: number): string => {
  const letter = String.fromCharCode(97 + ((n - 1) % 26))
  return letter.repeat(Math.floor((n - 1) / 26) + 1)
}

/** the number `n` (1-based) in a numbering style */
export function formatNumber(n: number, style: NumberStyle = 'arabicPeriod'): string {
  switch (style) {
    case 'arabicParenR':
      return `${n})`
    case 'alphaLcPeriod':
      return `${alpha(n)}.`
    case 'alphaUcPeriod':
      return `${alpha(n).toUpperCase()}.`
    case 'alphaLcParenR':
      return `${alpha(n)})`
    case 'romanLcPeriod':
      return `${roman(n)}.`
    case 'romanUcPeriod':
      return `${roman(n).toUpperCase()}.`
    default:
      return `${n}.`
  }
}

/** the marker of the `item`th list item (1-based) of a box */
export function listMarker(el: TextElement, item: number): string {
  if (el.listStyle === 'bullet') return el.bulletChar ?? '•'
  if (el.listStyle === 'number')
    return formatNumber(item + (el.numberStart ?? 1) - 1, el.numberStyle)
  return ''
}

/** the marker's own look: its colour and size */
export function markerCss(el: TextElement): string {
  return [
    el.bulletColor && `color:${el.bulletColor}`,
    el.bulletSize && el.bulletSize !== 100 && `font-size:${el.bulletSize}%`,
  ]
    .filter(Boolean)
    .join(';')
}

const CJK_DIGITS = '〇一二三四五六七八九'
/** 1–99 in Chinese numerals (PowerPoint's ea1Chs / ea1Cht); larger numbers in digits */
const cjk = (n: number): string => {
  if (n < 10) return CJK_DIGITS[n]!
  if (n < 100) {
    const tens = Math.floor(n / 10)
    return `${tens > 1 ? CJK_DIGITS[tens] : ''}十${n % 10 ? CJK_DIGITS[n % 10] : ''}`
  }
  return String(n)
}

/**
 * The number `n` in a PowerPoint numbering scheme (`buAutoNum` type, ST_TextAutonumberScheme).
 * Circled numbers stop at 20, roman numerals at 3999; past them, and for schemes without
 * their own digits, the number is written in Arabic digits.
 */
export function autoNumber(n: number, scheme: string): string {
  if (scheme.startsWith('circleNum')) {
    if (n < 1 || n > 20) return String(n)
    if (scheme === 'circleNumWdBlackPlain')
      return String.fromCodePoint(n <= 10 ? 0x2775 + n : 0x24eb + n - 11)
    return String.fromCodePoint(0x245f + n)
  }
  let body = String(n)
  if (/^alpha(Lc|Uc)/.test(scheme) && n >= 1) body = alpha(n)
  else if (/^roman(Lc|Uc)/.test(scheme) && n >= 1 && n <= 3999) body = roman(n)
  else if (scheme.startsWith('arabicDb'))
    body = [...body].map((d) => String.fromCodePoint(0xff10 + Number(d))).join('')
  else if (/^ea1Ch[st]/.test(scheme)) body = cjk(n)
  if (/^(alpha|roman)Uc/.test(scheme)) body = body.toUpperCase()
  if (scheme.endsWith('ParenBoth')) return `(${body})`
  if (scheme.endsWith('ParenR')) return `${body})`
  if (scheme.endsWith('Plain')) return body
  return `${body}.`
}

/**
 * Each paragraph's own marker as it draws (undefined: the paragraph has none). A numbered
 * marker is counted as PowerPoint counts it: consecutive numbered paragraphs at one level
 * continue; a deeper level neither resets nor advances the outer count; a paragraph at an
 * outer level restarts the levels below it; a paragraph without a number, another scheme
 * or another start restarts its level. A blank paragraph, or the line after a soft break,
 * shows nothing and changes nothing.
 */
export function paragraphMarkers(paragraphs: TextParagraph[]): (string | undefined)[] {
  const runs: { n: number; scheme: string; start: number }[] = []
  return paragraphs.map((p) => {
    const m = p.marker
    if (m?.soft || !p.runs.some((r) => r.text.trim())) return m && ''
    const level = Math.max(0, Math.min(8, Math.trunc(p.level ?? 0)))
    // this paragraph ends the sequences below it, and its own unless it is numbered
    runs.length = Math.min(runs.length, m?.numType ? level + 1 : level)
    if (!m?.numType) return m?.text
    const start = m.startAt ?? 1
    const at = runs[level]
    const n = at && at.scheme === m.numType && at.start === start ? at.n + 1 : start
    for (let l = runs.length; l < level; l++) runs[l] = { n: 0, scheme: '', start: 0 }
    runs[level] = { n, scheme: m.numType, start }
    return autoNumber(n, m.numType)
  })
}
