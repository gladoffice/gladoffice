// SPDX-License-Identifier: Apache-2.0
// Formulas in Excel's file form (docs/spec/architecture.md, Office compatibility on save).
// Excel shows a spill reference as `F2#`, implicit intersection as `@A1:A9` and LET/LAMBDA
// parameters by their names, but stores `_xlfn.ANCHORARRAY(F2)`, `_xlfn.SINGLE(A1:A9)` and
// `_xlpm.name`; a workbook that stores the shown form does not open. String literals,
// quoted sheet names and bracketed (structured or external) references are never changed.

import { decode, escapeText, touch, walk, type El } from './xml'

const NAME = /[\p{L}\p{N}_.\\$?]/u
const isName = (c: string | undefined) => c !== undefined && NAME.test(c)
const QUICK = /[#@]|LET|LAMBDA/i

/** end of the name token that starts at `i` (`i` when there is none) */
function nameEnd(f: string, i: number): number {
  while (i < f.length && isName(f[i])) i++
  return i
}

/** end of the quoted text (`"…"` or `'…'`, doubled quotes inside) that starts at `i` */
function quotedEnd(f: string, i: number): number {
  const q = f[i]
  for (let j = i + 1; j < f.length; j++) {
    if (f[j] !== q) continue
    if (f[j + 1] === q) j++
    else return j + 1
  }
  return f.length
}

/** end of the bracketed reference (nested `[[…]]`) that starts at `i` */
function bracketEnd(f: string, i: number): number {
  let depth = 0
  for (let j = i; j < f.length; j++) {
    if (f[j] === '[') depth++
    else if (f[j] === ']' && --depth === 0) return j + 1
  }
  return f.length
}

/** the position after the atom at `i`: a literal, a bracketed reference or one character */
function skip(f: string, i: number): number {
  const c = f[i]
  if (c === '"' || c === "'") return quotedEnd(f, i)
  if (c === '[') return bracketEnd(f, i)
  return i + 1
}

/** end of the parenthesised group that opens at `i` */
function groupEnd(f: string, i: number): number {
  let depth = 0
  for (let j = i; j < f.length; j = skip(f, j)) {
    if (f[j] === '(' || f[j] === '{') depth++
    else if ((f[j] === ')' || f[j] === '}') && --depth === 0) return j + 1
  }
  return f.length
}

/** end of a sheet prefix (`Sheet1!`, `'My sheet'!`) at `i`; `i` when there is none */
function prefixEnd(f: string, i: number): number {
  const end = f[i] === "'" ? quotedEnd(f, i) : nameEnd(f, i)
  return end > i && f[end] === '!' ? end + 1 : i
}

/** end of the operand of `@` that starts at `i`: a reference, range, name, call or group */
function operandEnd(f: string, i: number): number {
  if (f[i] === '(') return groupEnd(f, i)
  let j = prefixEnd(f, i)
  const end = nameEnd(f, j)
  if (end === j) return i
  j = end
  if (f[j] === '(') return groupEnd(f, j)
  if (f[j] === '[') j = bracketEnd(f, j)
  if (f[j] === ':') {
    const from = prefixEnd(f, j + 1)
    const to = nameEnd(f, from)
    if (to > from) j = to
  }
  if (f[j] === '#') j++
  return j
}

/** `F2#` → `_xlfn.ANCHORARRAY(F2)`, `@x` → `_xlfn.SINGLE(x)` */
function operators(f: string): string {
  let out = ''
  // where the reference just written starts in `out`, and where it ends (-1: none)
  let refStart = 0
  let refEnd = -1
  let prefixStart = -1
  for (let i = 0; i < f.length;) {
    const c = f[i]!
    if (c === "'") {
      const end = quotedEnd(f, i)
      const start = out.length
      out += f.slice(i, end)
      i = end
      refEnd = -1
      if (f[i] === '!') {
        out += '!'
        i++
        prefixStart = start
      } else prefixStart = -1
      continue
    }
    if (isName(c)) {
      const end = nameEnd(f, i)
      const start = out.length
      out += f.slice(i, end)
      i = end
      if (f[i] === '!') {
        out += '!'
        i++
        prefixStart = start
        refEnd = -1
        continue
      }
      refStart = prefixStart >= 0 && out[start - 1] === '!' ? prefixStart : start
      refEnd = out.length
      prefixStart = -1
      continue
    }
    prefixStart = -1
    if (c === '#' && refEnd === out.length) {
      out = `${out.slice(0, refStart)}_xlfn.ANCHORARRAY(${out.slice(refStart)})`
      refEnd = -1
      i++
      continue
    }
    refEnd = -1
    if (c === '@') {
      const end = operandEnd(f, i + 1)
      if (end > i + 1) {
        // `@(A1:A3*2)` is stored as `_xlfn.SINGLE(A1:A3*2)`
        const group = f[i + 1] === '(' && f[end - 1] === ')'
        out += `_xlfn.SINGLE(${operators(group ? f.slice(i + 2, end - 1) : f.slice(i + 1, end))})`
        i = end
        continue
      }
    }
    const end = skip(f, i)
    out += f.slice(i, end)
    i = end
  }
  return out
}

interface Token {
  start: number
  end: number
}

/** the name tokens outside literals and bracketed references */
function nameTokens(f: string): Token[] {
  const tokens: Token[] = []
  for (let i = 0; i < f.length;) {
    if (isName(f[i])) {
      const end = nameEnd(f, i)
      tokens.push({ start: i, end })
      i = end
    } else i = skip(f, i)
  }
  return tokens
}

/** the top-level arguments of the call whose `(` is at `open`, where each starts, and the
 * call's end */
function callArguments(f: string, open: number): { args: string[]; starts: number[]; end: number } {
  const args: string[] = []
  const starts: number[] = []
  let depth = 0
  let from = open + 1
  const push = (to: number) => {
    args.push(f.slice(from, to))
    starts.push(from)
  }
  for (let j = open; j < f.length; j = skip(f, j)) {
    const c = f[j]
    if (c === '(' || c === '{') depth++
    else if (c === ')' || c === '}') {
      if (--depth === 0) {
        push(j)
        return { args, starts, end: j + 1 }
      }
    } else if (c === ',' && depth === 1) {
      push(j)
      from = j + 1
    }
  }
  push(f.length)
  return { args, starts, end: f.length }
}

const PARAMETER = /^\s*(?:_xlpm\.)?([\p{L}_][\p{L}\p{N}_.]*)\s*$/iu
const COLUMN_LETTERS = /^\$?([A-Za-z]{1,3})$/
/** Excel's last column, XFD */
const LAST_COLUMN = 16_384

/** letters naming a column Excel has (`A` to `XFD`, `$` allowed); `zzz` is past it, a name */
function isColumn(token: string): boolean {
  const letters = COLUMN_LETTERS.exec(token)?.[1]
  if (!letters) return false
  let column = 0
  for (const letter of letters.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64
  return column <= LAST_COLUMN
}

/** whether the token is one end of a column range (`X:X`, `a:$C`, `X : X`), which Excel reads
 * as columns even where a LET name is spelt the same */
function inColumnRange(f: string, token: Token, tokens: readonly Token[]): boolean {
  const text = (t: Token) => f.slice(t.start, t.end)
  if (!isColumn(text(token))) return false
  const index = tokens.indexOf(token)
  const before = tokens[index - 1]
  const after = tokens[index + 1]
  const colon = (from: number, to: number) => /^\s*:\s*$/.test(f.slice(from, to))
  return (
    (after !== undefined && colon(token.end, after.start) && isColumn(text(after))) ||
    (before !== undefined && colon(before.end, token.start) && isColumn(text(before)))
  )
}

/** LET/LAMBDA get `_xlfn.`, their parameters `_xlpm.` within the call */
export function parameterPrefixes(f: string): Map<number, string> {
  const tokens = nameTokens(f)
  const inserts = new Map<number, string>()
  for (const token of tokens) {
    const name = f.slice(token.start, token.end)
    const plain = name.replace(/^_xlfn\./i, '').toUpperCase()
    if (plain !== 'LET' && plain !== 'LAMBDA') continue
    let open = token.end
    while (/\s/.test(f[open] ?? '')) open++
    if (f[open] !== '(') continue
    if (plain === name.toUpperCase()) inserts.set(token.start, '_xlfn.')
    const { args, starts, end } = callArguments(f, open)
    // each name: its declaration, and where it comes into scope (a LET name after its own
    // value, which still reads an outer name of the same spelling; a LAMBDA one at once)
    const names = new Map<string, { declaration: [number, number]; from: number }>()
    args.forEach((arg, index) => {
      const declares =
        plain === 'LET' ? index % 2 === 0 && index < args.length - 1 : index < args.length - 1
      const m = declares ? PARAMETER.exec(arg) : null
      if (!m || names.has(m[1]!.toLowerCase())) return
      names.set(m[1]!.toLowerCase(), {
        declaration: [starts[index]!, starts[index + 1] ?? end],
        from: plain === 'LET' ? (starts[index + 2] ?? end) : open,
      })
    })
    if (names.size === 0) continue
    for (const use of tokens) {
      if (use.start <= open || use.end >= end) continue
      const scope = names.get(f.slice(use.start, use.end).toLowerCase())
      if (!scope) continue
      const [declared, valueStart] = scope.declaration
      const declaring = use.start >= declared && use.start < valueStart
      if (!declaring && use.start < scope.from) continue
      // a sheet name, a name on a sheet, or a table
      if (f[use.start - 1] === '!' || f[use.end] === '!' || f[use.end] === '[') continue
      if (inColumnRange(f, use, tokens)) continue
      inserts.set(use.start, '_xlpm.')
    }
  }
  return inserts
}

/** A formula (without its `=`) in Excel's file form; a formula already in it is unchanged. */
export function fileFormula(formula: string): string {
  if (!QUICK.test(formula)) return formula
  const f = operators(formula)
  const inserts = parameterPrefixes(f)
  if (inserts.size === 0) return f
  let out = ''
  let from = 0
  for (const at of [...inserts.keys()].sort((a, b) => a - b)) {
    out += f.slice(from, at) + inserts.get(at)!
    from = at
  }
  return out + f.slice(from)
}

/** Every worksheet formula (`x:f`) and defined name (`x:definedName`) in file form. */
export function fileFormulas(root: El): void {
  for (const el of walk(root)) {
    if (el.name !== 'x:f' && el.name !== 'x:definedName') continue
    const text = el.kids.length === 1 && typeof el.kids[0] === 'string' ? el.kids[0] : null
    if (text === null || !QUICK.test(text)) continue
    const formula = decode(text)
    const stored = fileFormula(formula)
    if (stored === formula) continue
    el.kids = [escapeText(stored)]
    touch(el)
  }
}
