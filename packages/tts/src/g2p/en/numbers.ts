// SPDX-License-Identifier: Apache-2.0
/**
 * English number words (our own code; num2words is LGPL): cardinals in American style
 * without "and", ordinals, years read in pairs, decimals read digit by digit after
 * "point". Every function returns plain words separated by spaces, hyphens already split,
 * so that each word is then looked up in the lexicon as misaki does.
 */

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCALES: [bigint, string][] = [
  [10n ** 15n, 'quadrillion'],
  [10n ** 12n, 'trillion'],
  [10n ** 9n, 'billion'],
  [10n ** 6n, 'million'],
  [1000n, 'thousand'],
]

const under1000 = (n: number): string[] => {
  const out: string[] = []
  if (n >= 100) {
    out.push(ONES[Math.floor(n / 100)] ?? '', 'hundred')
    n %= 100
    if (!n) return out
  }
  if (n < 20) out.push(ONES[n] ?? '')
  else {
    out.push(TENS[Math.floor(n / 10)] ?? '')
    if (n % 10) out.push(ONES[n % 10] ?? '')
  }
  return out
}

/** 980000 → "nine hundred eighty thousand" */
export function cardinal(value: number | bigint): string {
  let n = BigInt(value)
  if (n < 0n) return 'minus ' + cardinal(-n)
  if (n === 0n) return 'zero'
  const out: string[] = []
  for (const [size, name] of SCALES) {
    if (n >= size) {
      out.push(cardinal(n / size), name)
      n %= size
    }
  }
  if (n > 0n) out.push(...under1000(Number(n)))
  return out.join(' ')
}

const ORDINAL_WORD: Record<string, string> = {
  one: 'first',
  two: 'second',
  three: 'third',
  five: 'fifth',
  eight: 'eighth',
  nine: 'ninth',
  twelve: 'twelfth',
}

/** 21 → "twenty first" */
export function ordinal(value: number | bigint): string {
  const words = cardinal(value).split(' ')
  const last = words.pop() ?? ''
  const ord = ORDINAL_WORD[last] ?? (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th')
  return [...words, ord].join(' ')
}

/** a four-digit year in pairs: 1906 → "nineteen oh six", 2005 → "two thousand five" */
export function year(value: number): string {
  const high = Math.floor(value / 100)
  const low = value % 100
  if (high === 0 || (high % 10 === 0 && low < 10) || high >= 100) return cardinal(value)
  const lowText = low === 0 ? 'hundred' : low < 10 ? 'oh ' + cardinal(low) : cardinal(low)
  return `${cardinal(high)} ${lowText}`
}

const digits = (s: string): string => [...s].map((d) => ONES[Number(d)]).join(' ')

/** "42.5" → "forty two point five", ".5" → "point five" */
export function decimal(text: string): string {
  const [int = '', frac = ''] = text.split('.')
  const head = int ? cardinal(BigInt(int)) : ''
  if (!frac || /^0+$/.test(frac)) return head || 'zero'
  return [head, 'point', digits(frac)].filter(Boolean).join(' ')
}

/** each digit by name: "0123" → "zero one two three" */
export const digitByDigit = digits
