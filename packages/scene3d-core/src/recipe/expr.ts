// SPDX-License-Identifier: Apache-2.0
/**
 * Recipe expressions (docs/spec/scene3d.md, Parametric objects): a small recursive-descent
 * parser and evaluator. Nothing is ever executed: no `eval`, no `Function`.
 *
 *   expr   := cmp
 *   cmp    := sum (('<' | '<=' | '>' | '>=' | '==' | '!=') sum)*
 *   sum    := prod (('+' | '-') prod)*
 *   prod   := unary (('*' | '/' | '%') unary)*
 *   unary  := '-' unary | '+' unary | atom
 *   atom   := number | name | name '(' args ')' | '(' expr ')'
 */

/** The longest expression accepted, in characters. */
export const MAX_EXPRESSION_LENGTH = 200

export class ExpressionError extends Error {
  override name = 'ExpressionError'
}

export type Expr =
  | { t: 'num'; v: number }
  | { t: 'name'; n: string; at: number }
  | { t: 'neg'; e: Expr }
  | { t: 'bin'; op: string; a: Expr; b: Expr }
  | { t: 'call'; f: string; args: Expr[]; at: number }

const RAD = Math.PI / 180

/** Functions with their argument counts ([min, max]); trigonometry is in degrees. */
const FUNCTIONS: Record<string, { arity: [number, number]; fn: (...a: number[]) => number }> = {
  min: { arity: [1, 64], fn: Math.min },
  max: { arity: [1, 64], fn: Math.max },
  abs: { arity: [1, 1], fn: Math.abs },
  sign: { arity: [1, 1], fn: Math.sign },
  floor: { arity: [1, 1], fn: Math.floor },
  ceil: { arity: [1, 1], fn: Math.ceil },
  round: { arity: [1, 1], fn: Math.round },
  sqrt: { arity: [1, 1], fn: Math.sqrt },
  pow: { arity: [2, 2], fn: Math.pow },
  sin: { arity: [1, 1], fn: (x) => Math.sin(x * RAD) },
  cos: { arity: [1, 1], fn: (x) => Math.cos(x * RAD) },
  tan: { arity: [1, 1], fn: (x) => Math.tan(x * RAD) },
  atan2: { arity: [2, 2], fn: (y, x) => Math.atan2(y, x) / RAD },
  clamp: { arity: [3, 3], fn: (x, lo, hi) => Math.min(Math.max(x, lo), hi) },
  lerp: { arity: [3, 3], fn: (a, b, t) => a + (b - a) * t },
}

const CONSTANTS: Record<string, number> = { pi: Math.PI }

/** Names a recipe cannot use for parameters or repeat indices. */
export function isReservedName(name: string): boolean {
  return name in FUNCTIONS || name in CONSTANTS
}

export const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/

type Token = { k: 'num'; v: number; at: number } | { k: 'name' | 'op'; s: string; at: number }

const OPERATORS = ['<=', '>=', '==', '!=', '<', '>', '+', '-', '*', '/', '%', '(', ')', ',']

function tokenize(src: string): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++
      continue
    }
    const num = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))
    if (num) {
      out.push({ k: 'num', v: Number(num[0]), at: i })
      i += num[0].length
      continue
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))
    if (name) {
      out.push({ k: 'name', s: name[0], at: i })
      i += name[0].length
      continue
    }
    const op = OPERATORS.find((o) => src.startsWith(o, i))
    if (!op) throw new ExpressionError(`unexpected character "${c}" at ${i + 1}`)
    out.push({ k: 'op', s: op, at: i })
    i += op.length
  }
  return out
}

/** Parses an expression into a tree; throws {@link ExpressionError} on a syntax error. */
export function parseExpression(src: string): Expr {
  if (src.length > MAX_EXPRESSION_LENGTH)
    throw new ExpressionError(
      `the expression has ${src.length} characters; at most ${MAX_EXPRESSION_LENGTH}`,
    )
  const tokens = tokenize(src)
  let p = 0
  const peekOp = (...ops: string[]): string | undefined => {
    const t = tokens[p]
    return t && t.k === 'op' && ops.includes(t.s) ? t.s : undefined
  }
  const describe = (t: Token | undefined): string =>
    !t ? 'the end' : t.k === 'num' ? `"${t.v}" at ${t.at + 1}` : `"${t.s}" at ${t.at + 1}`
  const expect = (op: string): void => {
    if (!peekOp(op)) throw new ExpressionError(`expected "${op}" but found ${describe(tokens[p])}`)
    p++
  }
  const binary = (next: () => Expr, ops: string[]) => (): Expr => {
    let a = next()
    for (let op = peekOp(...ops); op; op = peekOp(...ops)) {
      p++
      a = { t: 'bin', op, a, b: next() }
    }
    return a
  }
  const unary = (): Expr => {
    const op = peekOp('-', '+')
    if (op) {
      p++
      const e = unary()
      return op === '-' ? { t: 'neg', e } : e
    }
    return atom()
  }
  const prod = binary(unary, ['*', '/', '%'])
  const sum = binary(prod, ['+', '-'])
  const cmp = binary(sum, ['<', '<=', '>', '>=', '==', '!='])
  const atom = (): Expr => {
    const t = tokens[p]
    if (!t) throw new ExpressionError('the expression ends too early')
    if (t.k === 'num') {
      p++
      return { t: 'num', v: t.v }
    }
    if (t.k === 'name') {
      p++
      if (!peekOp('(')) return { t: 'name', n: t.s, at: t.at }
      p++
      const args: Expr[] = []
      if (!peekOp(')')) {
        args.push(cmp())
        while (peekOp(',')) {
          p++
          args.push(cmp())
        }
      }
      expect(')')
      return { t: 'call', f: t.s, args, at: t.at }
    }
    if (t.s === '(') {
      p++
      const e = cmp()
      expect(')')
      return e
    }
    throw new ExpressionError(`unexpected ${describe(t)}`)
  }
  if (tokens.length === 0) throw new ExpressionError('the expression is empty')
  const tree = cmp()
  if (p < tokens.length) throw new ExpressionError(`unexpected ${describe(tokens[p])}`)
  return tree
}

/**
 * Checks the names and function calls of a parsed expression against the names in
 * scope; returns the first problem, or undefined.
 */
export function checkNames(e: Expr, names: ReadonlySet<string>): string | undefined {
  switch (e.t) {
    case 'num':
      return undefined
    case 'name':
      return names.has(e.n) || e.n in CONSTANTS ? undefined : `unknown name "${e.n}"`
    case 'neg':
      return checkNames(e.e, names)
    case 'bin':
      return checkNames(e.a, names) ?? checkNames(e.b, names)
    case 'call': {
      const f = FUNCTIONS[e.f]
      if (!f) return `unknown function "${e.f}"`
      const [lo, hi] = f.arity
      if (e.args.length < lo || e.args.length > hi)
        return `${e.f}() takes ${lo === hi ? lo : `${lo} to ${hi}`} argument${hi === 1 ? '' : 's'}, not ${e.args.length}`
      for (const a of e.args) {
        const r = checkNames(a, names)
        if (r) return r
      }
      return undefined
    }
  }
}

/** Evaluates a checked tree; unknown names throw. */
export function evaluateTree(e: Expr, scope: Readonly<Record<string, number>>): number {
  switch (e.t) {
    case 'num':
      return e.v
    case 'name': {
      const v = Object.hasOwn(scope, e.n) ? scope[e.n] : CONSTANTS[e.n]
      if (v === undefined) throw new ExpressionError(`unknown name "${e.n}"`)
      return v
    }
    case 'neg':
      return -evaluateTree(e.e, scope)
    case 'bin': {
      const a = evaluateTree(e.a, scope)
      const b = evaluateTree(e.b, scope)
      switch (e.op) {
        case '+':
          return a + b
        case '-':
          return a - b
        case '*':
          return a * b
        case '/':
          return a / b
        case '%':
          return a % b
        case '<':
          return a < b ? 1 : 0
        case '<=':
          return a <= b ? 1 : 0
        case '>':
          return a > b ? 1 : 0
        case '>=':
          return a >= b ? 1 : 0
        case '==':
          return a === b ? 1 : 0
        default:
          return a !== b ? 1 : 0
      }
    }
    case 'call': {
      const f = FUNCTIONS[e.f]
      if (!f) throw new ExpressionError(`unknown function "${e.f}"`)
      return f.fn(...e.args.map((a) => evaluateTree(a, scope)))
    }
  }
}

const cache = new Map<string, Expr>()

/** Parses with a small cache (recipes repeat the same expressions in every repeat). */
export function parseCached(src: string): Expr {
  let e = cache.get(src)
  if (!e) {
    e = parseExpression(src)
    if (cache.size > 2000) cache.clear()
    cache.set(src, e)
  }
  return e
}

/**
 * Evaluates a number or an expression string over the names in `scope` (parameters and
 * repeat indices). Throws {@link ExpressionError} on a syntax error, an unknown name or
 * function, a wrong argument count, or a value that is not finite.
 */
export function evaluate(
  expression: number | string,
  scope: Readonly<Record<string, number>> = {},
): number {
  let v: number
  if (typeof expression === 'number') v = expression
  else {
    const tree = parseCached(expression)
    const problem = checkNames(tree, new Set(Object.keys(scope)))
    if (problem) throw new ExpressionError(problem)
    v = evaluateTree(tree, scope)
  }
  if (!Number.isFinite(v)) throw new ExpressionError(`the value is not finite (${v})`)
  return v
}
