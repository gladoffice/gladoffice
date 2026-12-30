// SPDX-License-Identifier: Apache-2.0
// Chinese numerals for [DBNum1]/[DBNum2] General formats (docs/spec/editors.md, Chinese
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

function numeralsFor(pattern: string): Numerals | null {
  const code = bareFormat(pattern)
  const kind = /\[DBNum([12])\]/i.exec(code)?.[1]
  if (kind === undefined) return null
  // every section General, with no digit placeholders or date codes beside it
  const sections = code.split(';').map((section) => section.replace(/\[[^\]]*\]/g, ''))
  if (!sections.every((section) => /general/i.test(section))) return null
  if (sections.some((section) => /[0#?ymdhs]/i.test(section.replace(/general/gi, '')))) {
    return null
  }
  const locale = /\[\$[^\]-]*-([0-9a-f]+)\]/i.exec(code)?.[1]
  const lcid = locale === undefined ? 0x804 : parseInt(locale, 16) & 0xffff
  const table = SIMPLIFIED_LCIDS.has(lcid)
    ? SIMPLIFIED
    : TRADITIONAL_LCIDS.has(lcid)
      ? TRADITIONAL
      : null
  return table ? table[kind === '1' ? 1 : 2] : null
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
 * is a Chinese [DBNum1]/[DBNum2] General format; null when it is not one, so the caller
 * keeps the formatted text.
 */
export function chineseNumerals(pattern: string, formatted: string): string | null {
  if (!/dbnum/i.test(pattern)) return null
  const numerals = numeralsFor(pattern)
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
