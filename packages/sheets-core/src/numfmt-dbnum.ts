// SPDX-License-Identifier: Apache-2.0
// Chinese numerals for [DBNum1]/[DBNum2] General and date formats (docs/spec/editors.md, Chinese
// numerals). numfmt parses the token and ignores it, so the formatted text keeps Arabic
// digits; Excel reads a General number out in the financial numerals (12345 under
// [DBNum2][$-804]General: one ten-thousand, two thousand, three hundred, four ten, five).

interface Numerals {
  readonly digits: string
  /** ten, hundred, thousand */
  readonly units: readonly [string, string, string]
  /** ten thousand, hundred million */
  readonly groups: readonly [string, string]
}

const SIMPLIFIED: Record<1 | 2, Numerals> = {
  1: { digits: '〇一二三四五六七八九', units: ['十', '百', '千'], groups: ['万', '亿'] },
  2: { digits: '零壹贰叁肆伍陆柒捌玖', units: ['拾', '佰', '仟'], groups: ['万', '亿'] },
}

const TRADITIONAL: Record<1 | 2, Numerals> = {
  1: { digits: '〇一二三四五六七八九', units: ['十', '百', '千'], groups: ['萬', '億'] },
  2: { digits: '零壹貳參肆伍陸柒捌玖', units: ['拾', '佰', '仟'], groups: ['萬', '億'] },
}

/** Chinese LCIDs: zh-CN, zh-Hans, zh-SG; zh-TW, zh-HK, zh-MO, zh-Hant. */
const SIMPLIFIED_LCIDS = new Set([0x804, 0x4, 0x1004])
const TRADITIONAL_LCIDS = new Set([0x404, 0xc04, 0x1404, 0x7c04])

/** The pattern with quoted literals and `\x` escapes removed. */
export function bareFormat(pattern: string): string {
  return pattern.replace(/"[^"]*"|\\./g, '')
}

function numeralsFor(pattern: string): (Numerals & { readonly date: boolean }) | null {
  const code = bareFormat(pattern)
  const kind = /\[DBNum([12])\]/i.exec(code)?.[1]
  if (kind === undefined) return null
  // every section General or every one a date, with no digit placeholders beside it
  const sections = code
    .split(';')
    .map((section) => section.replace(/\[[^\]]*\]/g, ''))
    .filter((section) => section.trim() !== '@')
  const date = sections.every((section) => /[ymdhs]/i.test(section.replace(/general/gi, '')))
  if (!date && !sections.every((section) => /general/i.test(section))) return null
  // a year of two digits is read digit by digit, which the text alone does not tell
  const other = date ? /[0#?]|general|(?<!y)yy?(?!y)/i : /[0#?ymdhs]/i
  if (sections.some((section) => other.test(date ? section : section.replace(/general/gi, ''))))
    return null
  const locale = /\[\$[^\]-]*-([0-9a-f]+)\]/i.exec(code)?.[1]
  const lcid = locale === undefined ? 0x804 : parseInt(locale, 16) & 0xffff
  const table = SIMPLIFIED_LCIDS.has(lcid)
    ? SIMPLIFIED
    : TRADITIONAL_LCIDS.has(lcid)
      ? TRADITIONAL
      : null
  return table ? { ...table[kind === '1' ? 1 : 2], date } : null
}

/** A number of a date: a year and a leading zero digit by digit, and twelve with no "one" before the ten. */
function readDatePart(digits: string, numerals: Numerals): string {
  if (digits.length > 2 || (digits.length === 2 && digits[0] === '0'))
    return [...digits].map((digit) => numerals.digits[Number(digit)]).join('')
  return readInteger(digits, numerals).replace(/^一十/, '十')
}

/** An integer's digits read out: units within each four digits, the ten-thousand and hundred-million units between them. */
function readInteger(digits: string, numerals: Numerals): string {
  const trimmed = digits.replace(/^0+(?=\d)/, '')
  if (trimmed === '0') return numerals.digits[0]!
  let out = ''
  let pendingZero = false
  let groupHasDigit = false
  for (let index = 0; index < trimmed.length; index += 1) {
    const place = trimmed.length - 1 - index
    const digit = Number(trimmed[index])
    if (digit === 0) {
      if (out !== '') pendingZero = true
    } else {
      if (pendingZero) out += numerals.digits[0]
      pendingZero = false
      out += numerals.digits[digit]! + (place % 4 === 0 ? '' : numerals.units[(place % 4) - 1])
      groupHasDigit = true
    }
    if (place % 4 === 0 && place > 0) {
      if (groupHasDigit) {
        // General shows at most 11 digits, so ten thousand and hundred million are all it needs
        out += numerals.groups[place === 8 ? 1 : 0]
      }
      // eslint-disable-next-line no-useless-assignment -- the next four-digit group starts empty
      groupHasDigit = false
    }
  }
  return out
}

/**
 * The text Excel shows for `formatted` (numfmt's output of `pattern`) when the pattern
 * is a Chinese [DBNum1]/[DBNum2] General or date format; null when it is not one, so the
 * caller keeps the formatted text.
 */
export function chineseNumerals(pattern: string, formatted: string): string | null {
  if (!/dbnum/i.test(pattern)) return null
  const numerals = numeralsFor(pattern)
  if (numerals?.date) return formatted.replace(/\d+/g, (part) => readDatePart(part, numerals))
  if (numerals === null || /e/i.test(formatted.replace(/[^\dEe.+-]/g, ''))) return null
  return formatted.replace(
    /(\d+)(?:\.(\d+))?/g,
    (_, whole: string, decimals: string | undefined) =>
      readInteger(whole, numerals) +
      (decimals === undefined
        ? ''
        : `.${[...decimals].map((digit) => numerals.digits[Number(digit)]).join('')}`),
  )
}
