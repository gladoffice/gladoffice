// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import * as numfmt from 'numfmt'

import {
  bareFormat,
  chineseNumerals,
  hideLiteralDigits,
  showLiteralDigits,
} from '@gladoffice/sheets-core/numfmt-dbnum'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'

/// The number-format rules the Sheets grid and `displayText` share: `numfmt` (the library under
/// Univer's grid) plus the corrections where Excel shows a value differently. Pure: no Univer,
/// no DOM. The grid's width rules (General shrunk to the column, `*x` fill, ####) stay in
/// apps/sheets/src/renderer/numfmt-fix.ts, which builds on these.

/// Days between the 1900 and 1904 date-system epochs. numfmt is 1900-only, so 1904 workbooks
/// shift date serials before formatting (display-only; the model keeps the file's serials).
export const DATE_1904_OFFSET = 1462

const CURRENCY_LCID_TAG = /\[\$([^\]-]+)-[^\]]*\]/g
const EMPTY_CURRENCY_TAG = /\[\$\]/g

/// The commas between a digit and the decimal point (`#,.#`), outside quotes.
const COMMAS_BEFORE_POINT = /([0#?])(,+)(\.[0#?]*)(?=(?:[^"]*"[^"]*")*[^"]*$)/g

/// Excel accepts `[$]` (no symbol, no locale) as a token that prints nothing; numfmt rejects
/// the pattern and returns its `######` error text. It scales by a comma only after the last digit.
export function dropEmptyCurrency(pattern: string): string {
  return pattern.replace(EMPTY_CURRENCY_TAG, '').replace(COMMAS_BEFORE_POINT, '$1$3$2')
}

const patternTypeCache = new Map<string, string>()

/** numfmt's kind of a pattern (`date`, `time`, `number`, `percent`…), `unknown` when it cannot parse it. */
export function patternType(pattern: string): string {
  let type = patternTypeCache.get(pattern)
  if (type === undefined) {
    try {
      type =
        (numfmt.getFormatInfo(dropEmptyCurrency(pattern)) as { type?: string }).type ?? 'unknown'
    } catch {
      type = 'unknown'
    }
    // numfmt types a lone elapsed unit ([h], [mm], [ss].000) as a date; without a calendar code
    // beside it, it is a duration, whose magnitude the 1904 shift must not touch
    const code = bareFormat(pattern)
    if (type === 'date' && /\[(?:h+|m+|s+)\]/i.test(code))
      if (!/[abdegmy]/i.test(code.replace(/\[[^\]]*\]/g, ''))) type = 'time'
    if (patternTypeCache.size > 5_000) patternTypeCache.clear()
    patternTypeCache.set(pattern, type)
  }
  return type
}

/// Calendar dates only: time-only and elapsed patterns ([h]:mm) render the serial's
/// magnitude, which the 1904 epoch shift must not touch.
export function isCalendarDatePattern(pattern: string): boolean {
  const type = patternType(pattern)
  return type === 'date' || type === 'datetime'
}

/**
 * `[$sym-LCID]` picks the currency symbol only; Excel keeps the thousands and decimal
 * separators of the host locale (an EN machine prints `R$ 62,175` for `[$R$-416]`). numfmt
 * lets the tag's locale override the `locale` option, so drop the LCID and keep the symbol.
 * Bare `[$-LCID]` tags and date patterns keep theirs: the locale legitimately picks the
 * month/day names there.
 */
export function hostLocalePattern(pattern: string): string {
  const base = dropEmptyCurrency(pattern)
  const stripped = base.replace(CURRENCY_LCID_TAG, '[$$$1]')
  if (stripped === base) return base
  const type = patternType(base)
  if (type === 'date' || type === 'datetime' || type === 'time') return base
  return stripped
}

/// Splits a format pattern on the `;` section separators outside quotes.
export function patternSections(pattern: string): string[] {
  const sections: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index] ?? ''
    if (character === '"') quoted = !quoted
    if (character === ';' && !quoted) {
      sections.push(current)
      current = ''
      continue
    }
    if (character === '\\' && !quoted) {
      current += character + (pattern[index + 1] ?? '')
      index += 1
      continue
    }
    current += character
  }
  sections.push(current)
  return sections
}

export interface FormatOptions {
  /** The workbook counts dates from 1904-01-01. */
  readonly date1904?: boolean
  /** `_x` padding and escaped spaces as NBSP (the grid's layout keeps them; text output wants spaces). */
  readonly nbsp?: boolean
}

/** numfmt's text for a value under a pattern, the 1904 shift and the host-locale rule applied; null when numfmt throws. */
export function formatPattern(
  pattern: string,
  value: number | string,
  options: FormatOptions = {},
): string | null {
  if (options.date1904 && typeof value === 'number') {
    if (isCalendarDatePattern(pattern)) value += DATE_1904_OFFSET
    else if (patternType(pattern) === 'time') {
      if (Math.abs(value) < 1e-12) value = 0
      if (value < 0) {
        const sections = patternSections(pattern)
        return formatPattern(sections[1] ?? `-${sections[0]}`, -value, options)
      }
    }
  }
  const meridiem = ownMeridiem(pattern)
  const exponent = lowercaseExponentPattern(pattern)
  try {
    const text = numfmt.format(hostLocalePattern(exponent ?? meridiem?.pattern ?? pattern), value, {
      locale: regionFormats().locale,
      nbsp: options.nbsp === true,
      throws: false,
      ...(exponent ? { locale: lowercaseExponentLocale() } : {}),
    })
    if (!meridiem) return text
    return text.replace(MERIDIEM_MARK, (_, marker: string, half: string) => {
      const { letters, tag } = meridiem.markers[Number(marker)]!
      // the word for AM of the section's locale, else of the Region (Japan has its own)
      const am = numfmt.format(`${tag}AM/PM`, 0, { locale: regionFormats().locale })
      return letters[half === am ? 0 : 1]!
    })
  } catch {
    return null
  }
}

// numfmt accepts only language-territory tags; no real locale has this territory
const LOWERCASE_EXPONENT_LOCALE = 'en-lowerexp'
let lowercaseExponentOf = ''

/** The Region's locale with a lowercase exponent, made when the Region changes. */
function lowercaseExponentLocale(): string {
  const { locale } = regionFormats()
  if (lowercaseExponentOf !== locale) {
    numfmt.addLocale({ ...numfmt.getLocale(locale), exponent: 'e' }, LOWERCASE_EXPONENT_LOCALE)
    lowercaseExponentOf = locale
  }
  return LOWERCASE_EXPONENT_LOCALE
}

/**
 * Excel's TEXT reads `e+` and `e-` in a number pattern as the exponent, shown in lowercase
 * (3.14159 under `0.00e+00` is 3.14e+00); numfmt reads the `e` as an era year and rejects the
 * pattern. The pattern with `E` instead, or null when it has no such exponent or is a date.
 */
function lowercaseExponentPattern(pattern: string): string | null {
  if (!/e[+-]/.test(pattern) || patternType(pattern) !== 'error') return null
  const upper = pattern.replace(
    /("[^"]*"|\[[^\]]*\]|[\\_*].)|e(?=[+-])/g,
    (_, kept?: string) => kept ?? 'E',
  )
  return patternType(upper) === 'error' || patternType(upper) === 'unknown' ? null : upper
}

// eslint-disable-next-line no-control-regex -- match the delimiters around a meridiem marker
const MERIDIEM_MARK = /\u0001(\d+)\u0003([^\u0002]*)\u0002/g
const MERIDIEM = /a\/p|上午\/下午/i

/**
 * Excel's one-letter `a/p` (`A/P`) marker: the hours run 1 to 12 and the marker shows `a` or `p`
 * in the case written; Chinese Excel's marker shows its own two words the same way. numfmt
 * knows only AM/PM, so each marker becomes AM/PM between two control characters that mark it
 * in the text, its number first. Null when the pattern has no such marker.
 */
function ownMeridiem(pattern: string): { pattern: string; markers: Meridiem[] } | null {
  if (!MERIDIEM.test(pattern)) return null
  const markers: Meridiem[] = []
  const marked = patternSections(pattern).map((section) => markMeridiem(section, markers))
  return markers.length ? { pattern: marked.join(';'), markers } : null
}

interface Meridiem {
  readonly letters: string[]
  /** the section's locale tag, empty without one */
  readonly tag: string
}

function markMeridiem(pattern: string, markers: Meridiem[]): string {
  const tag = /\[\$-[^\]]*\]/.exec(bareFormat(pattern))?.[0] ?? ''
  let out = ''
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index]!
    if (character === '"' || character === '[') {
      const close = pattern.indexOf(character === '"' ? '"' : ']', index + 1)
      const end = close === -1 ? pattern.length : close + 1
      out += pattern.slice(index, end)
      index = end - 1
    } else if (character === '\\' || character === '_' || character === '*') {
      out += pattern.slice(index, index + 2)
      index += 1
    } else {
      const marker = MERIDIEM.exec(pattern.slice(index, index + 5))
      if (marker?.index === 0) {
        out += `"\u0001${markers.length}\u0003"AM/PM"\u0002"`
        markers.push({ letters: marker[0].split('/'), tag })
        index += marker[0].length - 1
      } else out += character
    }
  }
  return out
}

/** a scientific format's integer places; its exponent is a multiple of their number (`##0.0E+0`) */
const MANTISSA = /([0#?][0#?,]*)(?:\.[0#?]*)?%*E[+-]/i

/** The value with its mantissa rounded to the digits a scientific pattern shows. */
function roundedMantissa(pattern: string, value: number, decimals: number): number | null {
  const places = MANTISSA.exec(pattern)?.[1]?.replace(/,/g, '').length
  if (!places || !value) return null
  const [mantissa = '', exponent = ''] = Math.abs(value).toExponential(14).split('e')
  const digits = mantissa.replace('.', '')
  const power = Number(exponent)
  const kept = (((power % places) + places) % places) + 1 + decimals
  if (kept >= digits.length) return null
  const cut = digits.slice(0, kept)
  const rounded = Number(`${digits[kept]! >= '5' ? incrementDigits(cut) : cut}e${power - kept + 1}`)
  return Number.isFinite(rounded) ? Math.sign(value) * rounded : null
}

const formatInfoCache = new Map<string, { type: string; maxDecimals: number; scale: number }>()

const CONDITION = /\[(<>|[<>]=?|=)\s*(-?[\d.]+(?:E[+-]?\d+)?)\]/i

/** The section that shows the value: the one of its sign, or the first whose condition holds. */
function sectionFor(sections: string[], value: number): string | undefined {
  if (!sections.some((section) => CONDITION.test(section)))
    return sections[value === 0 ? 2 : value < 0 ? 1 : 0] ?? sections[0]
  return sections.slice(0, 3).find((section, index) => {
    const [, sign = index ? '<=>' : '>', operand = 0] = CONDITION.exec(section) ?? []
    const above = value - Number(operand)
    return sign.includes(above > 0 ? '>' : above < 0 ? '<' : '=')
  })
}

/**
 * Excel rounds the value's 15-significant-digit decimal literal half away from zero; numfmt
 * rounds the binary double (`Math.round(v * 10^d)`), so 1.005 → "1.00" and -2.5 under `0` →
 * "-2", 1035 under `0.00E+00` → "1.03E+03". Returns the decimal-rounded value when the two
 * disagree, else null. Rounding must not choose another section, such as zero's.
 */
export function decimalRoundForPattern(pattern: string, value: number): number | null {
  const sections = patternSections(pattern)
  const section = sectionFor(sections, value)
  if (!Number.isFinite(value) || section === undefined) return null
  const rounded = roundedForSection(section, value)
  return rounded !== null && sectionFor(sections, rounded) === section ? rounded : null
}

function roundedForSection(pattern: string, value: number): number | null {
  let info = formatInfoCache.get(pattern)
  if (!info) {
    try {
      info = numfmt.getFormatInfo(pattern) as { type: string; maxDecimals: number; scale: number }
    } catch {
      return null
    }
    if (formatInfoCache.size > 5_000) formatInfoCache.clear()
    formatInfoCache.set(pattern, info)
  }
  if (info.type === 'scientific') return roundedMantissa(pattern, value, info.maxDecimals)
  if (info.type === 'time' || info.type === 'datetime') {
    const fraction = /s\]?\.(0+)/i.exec(bareFormat(pattern))
    return numfmt.round(value * 86_400, fraction ? fraction[1]!.length : 0) / 86_400
  }
  if (!/^(?:number|grouped|percent|currency)$/.test(info.type)) return null
  if (info.type === 'currency' && /\/|e[+-]/i.test(bareFormat(pattern))) return null
  const decimals = info.maxDecimals
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 14) return null
  const scaled = value * (info.scale || 1)
  const text = scaled.toPrecision(15)
  if (text.includes('e') || text.includes('E')) return null
  const dot = text.indexOf('.')
  if (dot === -1) return null
  const cut = dot + 1 + decimals
  if (cut >= text.length) return null
  const digit = text.charCodeAt(cut) - 48
  if (digit < 0 || digit > 9) return null
  const truncated = Number(text.slice(0, cut).replace(/\.$/, ''))
  const step = (scaled < 0 ? -1 : 1) * 10 ** -decimals
  return (digit >= 5 ? truncated + step : truncated) / (info.scale || 1)
}

// Plain digit patterns: an optional canonical grouping prefix, integer placeholders, decimals
// as zeros then `#`s, an optional percent. A comma elsewhere is Excel's divide-by-1000
// scaling, which this rebuild does not model.
const FIXED_DECIMAL_PATTERN = /^(#,##)?([#0]*)(\.0*#*)?(%?)$/

/** A string of decimal digits plus one ('0999' → '1000', '99' → '100'). */
function incrementDigits(digits: string): string {
  const out = digits.split('')
  for (let index = out.length - 1; index >= 0; index -= 1) {
    if (out[index] !== '9') {
      out[index] = String(Number(out[index]) + 1)
      return out.join('')
    }
    out[index] = '0'
  }
  return `1${out.join('')}`
}

/**
 * The text Excel shows for a number under a plain digit pattern (`0`, `#,##0`, `0.00`, `0.0#`, `0.0%`):
 * the value's 15-significant-digit decimal literal (Excel's precision: 347.99232604148267
 * under 15 decimals is 347.992326041483000), rounded half away from zero on the decimal digits
 * (0.0595 under `0.0%` is 6.0%), never in exponent form (numfmt prints 1.87e-8 under
 * `0.0000000000` as 0.87e-800000). Null for any other pattern.
 */
export function fixedDecimalText(pattern: string, value: number): string | null {
  if (!Number.isFinite(value)) return null
  const match = FIXED_DECIMAL_PATTERN.exec(pattern)
  if (!match) return null
  const [, group = '', integerPattern = '', dot, percent = ''] = match
  const fraction = dot?.slice(1) ?? ''
  if (!group && !integerPattern && !fraction) return null
  const decimals = fraction.length
  const scaled = Math.abs(percent ? value * 100 : value)
  if (!Number.isFinite(scaled)) return null
  let whole = ''
  let rest = ''
  if (scaled !== 0) {
    const [mantissa = '', exponent = '0'] = scaled.toExponential(14).split('e')
    const digits = mantissa.replace('.', '')
    const point = Number(exponent) + 1
    if (point <= 0) rest = '0'.repeat(-point) + digits
    else if (point >= digits.length) whole = digits + '0'.repeat(point - digits.length)
    else {
      whole = digits.slice(0, point)
      rest = digits.slice(point)
    }
  }
  let kept = whole + rest.slice(0, decimals).padEnd(decimals, '0')
  if ((rest[decimals] ?? '0') >= '5') kept = incrementDigits(kept || '0')
  whole = kept.slice(0, kept.length - decimals).replace(/^0+/, '')
  // `#` decimals show only significant digits; the point stays, as in Excel (5 under 0.## is 5.)
  const required = fraction.indexOf('#') === -1 ? decimals : fraction.indexOf('#')
  let decimalsText = kept.slice(kept.length - decimals)
  while (decimalsText.length > required && decimalsText.endsWith('0')) {
    decimalsText = decimalsText.slice(0, -1)
  }
  whole = whole.padStart((integerPattern.match(/0/g) ?? []).length, '0')
  const marks = regionFormats()
  if (group) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, marks.group)
  const sign = value < 0 && /[1-9]/.test(kept) ? '-' : ''
  return `${sign}${whole}${dot === undefined ? '' : `${marks.decimal}${decimalsText}`}${percent}`
}

/// Excel's system formats: `[$-F800]` is the system long date and `[$-F400]` the system time,
/// whatever the rest of the code says (the Region's; en-US: Sunday, April 1, 2018 and 3:00:00 PM).
function systemFormat(pattern: string): string | null {
  if (/\[\$-F800\]/i.test(pattern)) return regionFormats().longDate
  if (/\[\$-F400\]/i.test(pattern)) return regionFormats().time
  return null
}

/** The extended LCID of a `[$…-NNCCLLLL]` tag: numeral shape NN, calendar CC, locale LLLL. */
function extendedLcid(pattern: string): number | null {
  const hex = /\[\$[^\]-]*-([0-9a-f]{1,8})\]/i.exec(pattern.replace(/"[^"]*"/g, ''))?.[1]
  return hex === undefined ? null : parseInt(hex, 16)
}

// Japanese eras from the first day of each (Excel's dates start in Meiji 33).
const JAPANESE_ERAS: ReadonlyArray<{
  readonly start: number
  readonly latin: string
  readonly name: string
}> = [
  { start: 20190501, latin: 'R', name: '令和' },
  { start: 19890108, latin: 'H', name: '平成' },
  { start: 19261225, latin: 'S', name: '昭和' },
  { start: 19120730, latin: 'T', name: '大正' },
  { start: 18680125, latin: 'M', name: '明治' },
]

/**
 * A Japanese-locale (`[$-411]`) date pattern with its era tokens spelled out for one date:
 * `g` the era's letter, `gg` its first character, `ggg` its name, `e` the year of the era and
 * `ee` the same in two digits (45440 under `[$-411]ge.m.d` is R6.5.28).
 * numfmt drops `g` and reads `e` as the Gregorian year. Null when the pattern has no era token
 * or another locale.
 */
function japaneseEraPattern(pattern: string, serial: number): string | null {
  const lcid = extendedLcid(pattern)
  if (lcid === null || (lcid & 0xffff) !== 0x411 || !isCalendarDatePattern(pattern)) return null
  const [year, month, day] = numfmt.dateFromSerial(serial) as number[]
  if (year === undefined || month === undefined || day === undefined) return null
  const stamp = year * 10_000 + month * 100 + day
  const era = JAPANESE_ERAS.find((candidate) => stamp >= candidate.start)
  if (!era) return null
  const eraYear = year - Math.floor(era.start / 10_000) + 1
  let out = ''
  let changed = false
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index] ?? ''
    if (character === '"' || character === '[') {
      const end = pattern.indexOf(character === '"' ? '"' : ']', index + 1)
      const stop = end === -1 ? pattern.length : end + 1
      out += pattern.slice(index, stop)
      index = stop - 1
      continue
    }
    if (character === '\\' || character === '_' || character === '*') {
      out += pattern.slice(index, index + 2)
      index += 1
      continue
    }
    const lower = character.toLowerCase()
    if (lower !== 'g' && lower !== 'e') {
      out += character
      continue
    }
    let run = 1
    while ((pattern[index + run] ?? '').toLowerCase() === lower) run += 1
    index += run - 1
    changed = true
    const text =
      lower === 'e'
        ? String(eraYear).padStart(run >= 2 ? 2 : 1, '0')
        : run === 1
          ? era.latin
          : run === 2
            ? era.name.slice(0, 1)
            : era.name
    out += `"${text}"`
  }
  return changed ? out : null
}

// The code point of zero per numeral shape (the NN byte of an extended LCID).
const NUMERAL_ZERO: Readonly<Record<number, number>> = {
  0x02: 0x0660, // Eastern Arabic
  0x03: 0x06f0, // Persian
  0x04: 0x0966, // Devanagari
  0x05: 0x09e6, // Bengali
  0x06: 0x0a66, // Gurmukhi
  0x07: 0x0ae6, // Gujarati
  0x08: 0x0b66, // Oriya
  0x09: 0x0be6, // Tamil
  0x0a: 0x0c66, // Telugu
  0x0b: 0x0ce6, // Kannada
  0x0c: 0x0d66, // Malayalam
  0x0d: 0x0e50, // Thai
  0x0e: 0x0ed0, // Lao
  0x0f: 0x0f20, // Tibetan
  0x10: 0x1040, // Myanmar
}

/**
 * The text with its digits in the numeral shape of the pattern's extended LCID (`[$-NNCCLLLL]`,
 * NN 02 to 10: 123 under `[$-3000401]0` is U+0661 U+0662 U+0663). Persian digits (03) under an Arabic locale
 * are the Eastern Arabic ones, as LibreOffice reads the code. Null without a numeral shape.
 */
function numeralShapeText(pattern: string, text: string): string | null {
  const lcid = extendedLcid(pattern)
  if (lcid === null) return null
  const shape = (lcid >>> 24) & 0xff
  let zero = NUMERAL_ZERO[shape]
  if (zero === undefined) return null
  if (shape === 0x03 && (lcid & 0x3ff) === 0x01) zero = 0x0660
  const base = zero
  return text.replace(/[0-9]/g, (digit) => String.fromCharCode(base + Number(digit)))
}

/**
 * Where Excel shows a number differently from numfmt: the corrected text, or null when
 * numfmt's own text (`formatPattern`) is already Excel's. The cases: an empty section
 * (Excel shows nothing), `[DBNum1]`/`[DBNum2]` Chinese numerals, the system date and time
 * codes, Japanese eras, plain digit patterns (15 significant digits, decimal rounding, no
 * exponent form), half-way rounding within a section, and numeral shapes.
 */
export function excelNumberText(
  rawPattern: string,
  value: number,
  options: FormatOptions = {},
): string | null {
  const pattern = dropEmptyCurrency(rawPattern)
  const plain = formatPattern(pattern, value, options)
  if (plain === null) return null
  let text = plain
  const system = systemFormat(pattern)
  if (system !== null) text = formatPattern(system, value, options) ?? plain
  else if (plain !== '') {
    const serial =
      options.date1904 && isCalendarDatePattern(pattern) ? value + DATE_1904_OFFSET : value
    if (/dbnum/i.test(pattern)) {
      // a last section of `@` is for text: a number takes the others
      const sections = patternSections(pattern).filter(
        (section) =>
          bareFormat(section)
            .replace(/\[[^\]]*\]/g, '')
            .trim() !== '@',
      )
      const hidden = formatPattern(hideLiteralDigits(pattern), value, options) ?? plain
      const chinese = chineseNumerals(sectionFor(sections, serial) ?? '', hidden)
      if (chinese !== null) return showLiteralDigits(chinese)
    }
    const era = japaneseEraPattern(pattern, serial)
    const fixed = era === null ? fixedDecimalText(pattern, value) : null
    if (era !== null) text = formatPattern(era, value, options) ?? plain
    else if (fixed !== null) text = fixed
    else {
      const adjusted = decimalRoundForPattern(lowercaseExponentPattern(pattern) ?? pattern, value)
      if (adjusted !== null && adjusted !== value) {
        const rounded = formatPattern(pattern, adjusted, options)
        if (rounded !== null && rounded !== '') text = rounded
      }
    }
  }
  text = numeralShapeText(pattern, text) ?? text
  // numfmt alone (Univer's grid text) cannot read a lowercase exponent or such a marker: `plain`
  // holds the correction
  const corrected = lowercaseExponentPattern(pattern) ?? ownMeridiem(pattern)
  return text === plain && corrected === null ? null : text
}

/** The text Excel shows for a value under a pattern, without the width rules (General unshrunk, no fill, no ####). */
export function formatCellValue(
  pattern: string,
  value: number | string,
  options: FormatOptions = {},
): string {
  if (typeof value === 'string') return formatPattern(pattern, value, options) ?? value
  return (
    excelNumberText(pattern, value, options) ??
    formatPattern(pattern, value, options) ??
    String(value)
  )
}
