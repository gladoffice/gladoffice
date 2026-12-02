// SPDX-License-Identifier: Apache-2.0
/**
 * The REGEXTEST patterns both engines compute alike (docs/spec/editors/spreadsheet.md,
 * Formula functions the headless engine adds). The headless twin is
 * `packages/xlsx-wasm/vendor/ironcalc_base/src/functions/gladoffice/regex_subset.rs`; both run
 * the case table `apps/sheets/tests/regextest-cases.json`, so a change here is made there too.
 *
 * The subset: literals, `.`, `^`, `$`, classes, `\d \w \s` and their negations (ASCII),
 * `\n \t \r \f \v`, escaped punctuation, groups `( )` and `(?: )`, `|`, and the quantifiers
 * `* + ? {n} {n,} {n,m}` (counts up to 1000, lazy allowed). A quantified group may hold no
 * quantifier or `|`, and the pattern's worst-case work on the text must stay under MAX_COST,
 * so JavaScript's backtracking engine cannot stall the grid. Anything else is refused.
 */

const MAX_COST = 5e7
const MAX_COUNT = 1000
const DIGIT = '0-9'
const WORD = '0-9A-Za-z_'
const SPACE = '\\t\\n\\v\\f\\r '
const CONTROL = 'ntrfv'

const escapable = (c: string, inClass: boolean): boolean =>
  '\\.^$|?*+()[]{}/'.includes(c) || (inClass && c === '-')

type Atom = 'none' | 'simple' | 'busy-group' | 'group'

/** The pattern in the form both engines compile, or null when it is outside the subset or
 * too costly for a text of `textLength` characters. */
export function safePattern(pattern: string, textLength: number): string | null {
  const chars = [...pattern]
  const length = textLength + 1
  let out = ''
  const busy: boolean[] = [false]
  let atom: Atom = 'none'
  let cost = length
  let i = 0
  while (i < chars.length) {
    const c = chars[i]!
    if (c === '\\') {
      const e = chars[i + 1]
      if (e === undefined) return null
      const shorthand: Record<string, string> = {
        d: `[${DIGIT}]`,
        D: `[^${DIGIT}]`,
        w: `[${WORD}]`,
        W: `[^${WORD}]`,
        s: `[${SPACE}]`,
        S: `[^${SPACE}]`,
      }
      if (shorthand[e]) out += shorthand[e]
      else if (CONTROL.includes(e) || escapable(e, false)) out += `\\${e}`
      else return null
      atom = 'simple'
      i += 2
    } else if (c === '.') {
      out += '[^\\n]'
      atom = 'simple'
      i += 1
    } else if (c === '[') {
      const end = charClass(chars, i)
      if (!end) return null
      out += end.text
      i = end.next
      atom = 'simple'
    } else if (c === '(') {
      if (chars[i + 1] === '?') {
        if (chars[i + 2] !== ':') return null
        out += '(?:'
        i += 3
      } else {
        out += '('
        i += 1
      }
      busy.push(false)
      atom = 'none'
    } else if (c === ')') {
      if (busy.length < 2) return null
      const inner = busy.pop()!
      if (inner) busy[busy.length - 1] = true
      out += ')'
      atom = inner ? 'busy-group' : 'group'
      i += 1
    } else if (c === '|') {
      busy[busy.length - 1] = true
      out += '|'
      atom = 'none'
      i += 1
    } else if (c === '*' || c === '+' || c === '?' || c === '{') {
      const quantity = quantifier(chars, i, length)
      if (!quantity || atom === 'none' || atom === 'busy-group') return null
      cost *= quantity.factor
      busy[busy.length - 1] = true
      let end = quantity.next
      if (chars[end] === '?') end += 1
      if ('*+?{'.includes(chars[end] ?? '.')) return null
      out += chars.slice(i, end).join('')
      atom = 'none'
      i = end
    } else if (c === ']' || c === '}') {
      return null
    } else if (c === '^' || c === '$') {
      out += c
      atom = 'none'
      i += 1
    } else {
      out += c
      atom = 'simple'
      i += 1
    }
    if (cost > MAX_COST) return null
  }
  return busy.length === 1 ? out : null
}

function charClass(chars: string[], start: number): { text: string; next: number } | null {
  let i = start + 1
  let text = '['
  if (chars[i] === '^') {
    text += '^'
    i += 1
  }
  if (chars[i] === ']') return null
  while (i < chars.length) {
    const c = chars[i]!
    if (c === ']') return { text: `${text}]`, next: i + 1 }
    if (c === '[') return null
    if (c === '\\') {
      const e = chars[i + 1]
      if (e === undefined) return null
      if (e === 'd') text += DIGIT
      else if (e === 'w') text += WORD
      else if (e === 's') text += SPACE
      else if (CONTROL.includes(e) || escapable(e, true)) text += `\\${e}`
      else return null
      i += 2
      continue
    }
    if ((c === '&' || c === '~' || c === '-') && chars[i + 1] === c) return null
    text += c
    i += 1
  }
  return null
}

function quantifier(
  chars: string[],
  start: number,
  length: number,
): { factor: number; next: number } | null {
  const c = chars[start]
  if (c === '*' || c === '+') return { factor: length, next: start + 1 }
  if (c === '?') return { factor: 2, next: start + 1 }
  const rest = chars.slice(start).join('')
  const match = /^\{(\d{1,4})(,(\d{1,4})?)?\}/.exec(rest)
  if (!match) return null
  const min = Number(match[1])
  const max = match[2] === undefined ? min : match[3] === undefined ? null : Number(match[3])
  if (min > MAX_COUNT || (max !== null && (max > MAX_COUNT || max < min))) return null
  return { factor: max === null ? length : max - min + 1, next: start + [...match[0]].length }
}

/** A number as REGEXTEST reads it as text, where both engines agree with Excel's General
 * format (15 significant digits, no exponent); null outside that. */
export function numberText(value: number): string | null {
  if (value === 0) return '0'
  const size = Math.abs(value)
  if (!(size >= 1e-4 && size < 1e15)) return null
  return String(Number(value.toPrecision(15)))
}

/** case_sensitivity given as text: a plain decimal number only (no `0x1`, no spaces). */
export function strictNumber(text: string): number | null {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ? Number(text) : null
}

const compiled = new Map<string, RegExp | null>()

/** REGEXTEST's test: true or false, 'refused' outside the subset, null for a
 * case_sensitivity that is not 0 or 1 (#VALUE!). */
export function regexTest(
  text: string,
  pattern: string,
  caseSensitivity = 0,
): boolean | 'refused' | null {
  if (caseSensitivity !== 0 && caseSensitivity !== 1) return null
  const normal = safePattern(pattern, [...text].length)
  if (normal === null) return 'refused'
  const key = `${caseSensitivity}\u0000${normal}`
  let regex = compiled.get(key)
  if (regex === undefined) {
    if (compiled.size > 256) compiled.clear()
    try {
      regex = new RegExp(normal, caseSensitivity === 1 ? 'iu' : 'u')
    } catch {
      regex = null
    }
    compiled.set(key, regex)
  }
  return regex === null ? 'refused' : regex.test(text)
}
