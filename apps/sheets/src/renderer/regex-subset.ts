// SPDX-License-Identifier: Apache-2.0
/**
 * The REGEXTEST patterns both engines compute alike (docs/spec/editors/spreadsheet.md,
 * Formula functions the headless engine adds). The headless twin is
 * `packages/xlsx-wasm/vendor/ironcalc_base/src/functions/gladoffice/regex_subset.rs`; both run
 * the case table `apps/sheets/tests/regextest-cases.json`, so a change here is made there too.
 *
 * The subset: literals, `.`, `^`, `$`, classes, `\d \w \s` and their negations (ASCII),
 * `\n \t \r \f`, `\v` (PCRE2's vertical space: line feed, vertical tab, form feed, carriage
 * return, U+0085, U+2028, U+2029), escaped punctuation, groups `( )` and `(?: )`, `|`, and
 * the quantifiers `* + ? {n} {n,} {n,m}` (counts up to 1000, lazy allowed). A quantified group
 * may hold no quantifier or `|`. The pattern's worst-case work on the text, (text length + 1)
 * × each quantifier's range × the number of alternatives of each group, must stay under
 * MAX_COST, so JavaScript's backtracking engine cannot stall the grid. `$` on a text that
 * ends in a line feed is refused (PCRE2's `$` also matches before that line feed, the
 * engines' does not). Anything else is refused. The elements of one element-wise call share
 * MAX_CALL_COST (regexBudget), which pays for reading each text and pattern (their lengths,
 * refused or not) and for each pattern's cost: those past it are refused, unread.
 */

/** The most steps a pattern may need on one text (about 7 ms in V8). */
const MAX_COST = 1e6
/** The longest pattern both engines accept, in characters (V8 refuses to compile some longer ones). */
const MAX_PATTERN = 1000
/** The most steps one REGEXTEST call may spend over all its elements (about 0.3 s). */
const MAX_CALL_COST = 5e7
const MAX_COUNT = 1000
const DIGIT = '0-9'
const WORD = '0-9A-Za-z_'
const SPACE = '\\t\\n\\v\\f\\r '
/** PCRE2's `\v`, written out (both engines read these characters literally in a class). */
const VERTICAL = '\n\u000b\u000c\r\u0085\u2028\u2029'
const CONTROL = 'ntrf'

const escapable = (c: string, inClass: boolean): boolean =>
  '\\.^$|?*+()[]{}/'.includes(c) || (inClass && c === '-')

type Atom = 'none' | 'simple' | 'busy-group' | 'group'

/** An open group: whether it holds a quantifier or `|`, and how many alternatives it has. */
interface Frame {
  busy: boolean
  alternatives: number
}

/** The pattern in the form both engines compile, or null when it is outside the subset or
 * too costly for `text`. */
function safePattern(pattern: string, text: string): { text: string; cost: number } | null {
  const chars = [...pattern]
  if (chars.length > MAX_PATTERN) return null
  const length = [...text].length + 1
  let out = ''
  const frames: Frame[] = [{ busy: false, alternatives: 1 }]
  const top = () => frames[frames.length - 1]!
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
        v: `[${VERTICAL}]`,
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
      frames.push({ busy: false, alternatives: 1 })
      atom = 'none'
    } else if (c === ')') {
      if (frames.length < 2) return null
      const inner = frames.pop()!
      cost *= inner.alternatives
      if (inner.busy) top().busy = true
      out += ')'
      atom = inner.busy ? 'busy-group' : 'group'
      i += 1
    } else if (c === '|') {
      top().busy = true
      top().alternatives += 1
      out += '|'
      atom = 'none'
      i += 1
    } else if (c === '*' || c === '+' || c === '?' || c === '{') {
      const quantity = quantifier(chars, i, length)
      if (!quantity || atom === 'none' || atom === 'busy-group') return null
      cost *= quantity.factor
      top().busy = true
      let end = quantity.next
      if (chars[end] === '?') end += 1
      if ('*+?{'.includes(chars[end] ?? '.')) return null
      out += chars.slice(i, end).join('')
      atom = 'none'
      i = end
    } else if (c === ']' || c === '}') {
      return null
    } else if (c === '^' || c === '$') {
      if (c === '$' && text.endsWith('\n')) return null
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
  cost *= top().alternatives
  if (frames.length !== 1 || cost > MAX_COST) return null
  return { text: out, cost }
}

/** What one REGEXTEST call may still spend over its elements. */
interface RegexBudget {
  left: number
}

export const regexBudget = (): RegexBudget => ({ left: MAX_CALL_COST })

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
      else if (e === 'v') text += VERTICAL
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
  // `{n}`, `{n,}` or `{n,m}` read in place (copying the rest of the pattern for every count
  // made checking a long pattern quadratic), as regex_subset.rs reads it
  let i = start + 1
  const number = (): number | null => {
    const from = i
    while (i < chars.length && i - from <= 4 && /[0-9]/.test(chars[i]!)) i += 1
    return i === from || i - from > 4 ? null : Number(chars.slice(from, i).join(''))
  }
  const min = number()
  if (min === null) return null
  let max: number | null = min
  if (chars[i] === ',') {
    i += 1
    if (chars[i] === '}') max = null
    else {
      // a bound that does not read (five digits) is refused, never taken as omitted
      max = number()
      if (max === null) return null
    }
  }
  if (chars[i] !== '}') return null
  if (min > MAX_COUNT || (max !== null && (max > MAX_COUNT || max < min))) return null
  return { factor: max === null ? length : max - min + 1, next: i + 1 }
}

/** A number as REGEXTEST reads it as text, where both engines agree with Excel's General
 * format (no exponent): the number's exact value to 15 significant digits, a tie rounded away
 * from zero (as `toPrecision` does), trailing zeros dropped; null outside that. */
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

/** REGEXTEST's test: true or false, 'refused' outside the subset or past the call's
 * `budget`, null for a case_sensitivity that is not 0 or 1 (#VALUE!). */
export function regexTest(
  text: string,
  pattern: string,
  caseSensitivity = 0,
  budget: RegexBudget = regexBudget(),
): boolean | 'refused' | null {
  if (caseSensitivity !== 0 && caseSensitivity !== 1) return null
  // reading the text and the pattern is paid for first, whether the pattern is kept or not;
  // past the budget nothing more is read
  const reading = text.length + pattern.length
  if (reading > budget.left) return 'refused'
  budget.left -= reading
  const safe = safePattern(pattern, text)
  if (safe === null || safe.cost > budget.left) return 'refused'
  budget.left -= safe.cost
  const normal = safe.text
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
  if (regex === null) return 'refused'
  try {
    return regex.test(text)
  } catch {
    // V8 compiles on first use and refuses a pattern too large then
    compiled.set(key, null)
    return 'refused'
  }
}
