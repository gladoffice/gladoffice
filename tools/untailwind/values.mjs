// SPDX-License-Identifier: Apache-2.0
// Value helpers of the conversion tool: var() substitution, calc() folding and shadow
// clean-up, all on plain strings. The results must compute exactly as the input did.

/** Split at a separator that is not inside parentheses or quotes. */
export function splitTop(value, sep = ',') {
  const parts = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (depth === 0 && c === sep) {
      parts.push(value.slice(start, i))
      start = i + 1
    }
  }
  parts.push(value.slice(start))
  return parts
}

/** The index of the parenthesis that closes the one at `open`. */
export function closing(value, open) {
  let depth = 0
  let quote = ''
  for (let i = open; i < value.length; i++) {
    const c = value[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  return -1
}

export function tidy(value) {
  return value
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+,/g, ',')
    .replace(/,(?=\S)/g, ', ')
    .replace(/,\s*,/g, ',')
    .trim()
}

/**
 * Replace every var() whose name `lookup` knows. lookup(name) returns
 *   { value }    the variable's value (already substituted),
 *   { invalid }  the guaranteed-invalid value: the fallback applies,
 *   undefined    keep the var() as written (its fallback is still substituted).
 * Returns null when the declaration is invalid at computed-value time.
 */
export function substitute(value, lookup) {
  let out = ''
  let i = 0
  for (;;) {
    const at = value.indexOf('var(', i)
    if (at < 0) break
    // `var(` inside a longer identifier (`--avar(`) is not a var()
    if (at > 0 && /[\w-]/.test(value[at - 1])) {
      out += value.slice(i, at + 4)
      i = at + 4
      continue
    }
    const end = closing(value, at + 3)
    if (end < 0) break
    out += value.slice(i, at)
    const inner = value.slice(at + 4, end)
    const comma = splitTop(inner)
    const name = comma[0].trim()
    const hasFallback = comma.length > 1
    const fallback = hasFallback ? comma.slice(1).join(',') : null
    const found = lookup(name)
    if (found && 'value' in found) {
      if (found.value === null) return null
      out += found.value
    } else if (found && found.invalid) {
      if (!hasFallback) return null
      const fb = substitute(fallback, lookup)
      if (fb === null) return null
      out += fb
    } else {
      if (hasFallback) {
        const fb = substitute(fallback, lookup)
        out += fb === null ? `var(${inner})` : `var(${name},${fb.trim() ? ' ' + fb.trim() : ''})`
      } else out += `var(${name})`
    }
    i = end + 1
  }
  return tidy(out + value.slice(i))
}

const UNIT = /^(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)([a-z%]*)$/i

function tokenize(expr) {
  const tokens = []
  let i = 0
  while (i < expr.length) {
    const c = expr[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (expr.startsWith('calc(', i)) {
      tokens.push('(')
      i += 5
      continue
    }
    if (c === '(' || c === ')' || c === '*' || c === '/') {
      tokens.push(c)
      i++
      continue
    }
    // + and - are operators only between spaces (CSS calc syntax); otherwise a sign
    if ((c === '+' || c === '-') && /\s/.test(expr[i + 1] ?? '') && tokens.length) {
      tokens.push(c)
      i++
      continue
    }
    const m = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?[a-z%]*/i.exec(expr.slice(i))
    if (!m) return null
    tokens.push(m[0])
    i += m[0].length
  }
  return tokens
}

function evaluate(tokens) {
  let pos = 0
  const num = (t) => {
    const m = UNIT.exec(t.replace(/^\+/, ''))
    return m ? { n: Number(m[1]), u: m[2].toLowerCase() } : null
  }
  function primary() {
    const t = tokens[pos++]
    if (t === '(') {
      const v = sum()
      if (tokens[pos++] !== ')') throw new Error('paren')
      return v
    }
    const v = t && num(t)
    if (!v) throw new Error('token')
    return v
  }
  function product() {
    let a = primary()
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      const op = tokens[pos++]
      const b = primary()
      if (op === '*') {
        if (a.u && b.u) throw new Error('units')
        a = { n: a.n * b.n, u: a.u || b.u }
      } else {
        if (b.u || b.n === 0) throw new Error('units')
        a = { n: a.n / b.n, u: a.u }
      }
    }
    return a
  }
  function sum() {
    let a = product()
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      const op = tokens[pos++]
      const b = product()
      if (a.u !== b.u) throw new Error('units')
      a = { n: op === '+' ? a.n + b.n : a.n - b.n, u: a.u }
    }
    return a
  }
  const v = sum()
  if (pos !== tokens.length) throw new Error('rest')
  return v
}

/** a number written exactly in at most six decimals, or null */
function exact(n) {
  const r = Number(n.toFixed(6))
  if (Math.abs(r - n) > 1e-9) return null
  return String(r === 0 ? 0 : r)
}

/** Fold calc() expressions whose result is an exact plain value; keep the others. */
export function foldCalc(value) {
  let out = value
  for (let guard = 0; guard < 50; guard++) {
    // innermost calc( first
    let at = -1
    for (let i = out.indexOf('calc('); i >= 0; i = out.indexOf('calc(', i + 1)) {
      const end = closing(out, i + 4)
      if (!out.slice(i + 5, end).includes('calc(')) {
        at = i
        break
      }
    }
    if (at < 0) break
    const end = closing(out, at + 4)
    const expr = out.slice(at + 5, end)
    const tokens = tokenize(expr)
    let replacement = null
    if (tokens) {
      try {
        const v = evaluate(tokens)
        const n = exact(v.n)
        if (n !== null) replacement = n + v.u
      } catch {
        replacement = null
      }
    }
    if (replacement === null) {
      // not foldable: mark it so the search moves on, restore at the end
      out = out.slice(0, at) + '\u0000alc(' + expr + ')' + out.slice(end + 1)
      continue
    }
    // a nested calc folds into its parent's arithmetic as a plain value
    out = out.slice(0, at) + replacement + out.slice(end + 1)
  }
  return out.replaceAll('\u0000alc(', 'calc(')
}

const LENGTH_ZERO = /^-?0(?:\.0+)?(?:px|rem|em)?$/

/** A box shadow that paints nothing: no offset, blur or spread. */
function invisibleShadow(shadow) {
  const parts = shadow.trim().split(/\s+(?![^(]*\))/)
  const lengths = parts.filter((p) => /^-?(?:\d|\.\d)/.test(p))
  return lengths.length >= 2 && lengths.every((p) => LENGTH_ZERO.test(p))
}

/** Drop the transparent zero shadows Tailwind keeps as list placeholders. */
export function cleanShadow(value) {
  if (/^(?:none|inherit|initial|unset|revert)$/.test(value.trim())) return value
  const kept = splitTop(value)
    .map((s) => s.trim())
    .filter((s) => s && !invisibleShadow(s))
  return kept.length ? kept.join(', ') : 'none'
}

/** Zero lengths outside functions in their plainest form, and `#0000` as `transparent`. */
export function plain(prop, value) {
  const v = value.replace(/#0000(?![0-9a-f])/gi, 'transparent')
  if (prop === 'line-height' || prop.startsWith('--')) return v
  let out = ''
  let depth = 0
  let token = ''
  const flush = () => {
    out += depth === 0 && /^-?0(?:\.0+)?(?:px|rem|em)$/.test(token) ? '0' : token
    token = ''
  }
  for (const c of v) {
    if (c === '(' || c === ')' || c === ',' || /\s/.test(c)) {
      flush()
      if (c === '(') depth++
      if (c === ')') depth--
      out += c
    } else token += c
  }
  flush()
  return out
}

export const RAW_COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/i
