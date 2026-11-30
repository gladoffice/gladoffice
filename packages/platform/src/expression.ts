// SPDX-License-Identifier: Apache-2.0
/**
 * Safe expressions: a small recursive-descent parser and evaluator, shared by the 3D
 * recipes (docs/spec/scene3d.md, Parametric objects) and the calculated results of
 * interactive slides (docs/spec/editors/presentation.md, Interactive slides). Nothing is
 * ever executed: no `eval`, no `Function`.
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

/** what went wrong, for a message in the user's language */
export type ExpressionErrorCode =
  'empty' | 'too-long' | 'syntax' | 'unknown-name' | 'unknown-function' | 'arity' | 'not-finite'

export class ExpressionError extends Error {
  override name = 'ExpressionError'
  /** the kind of problem; 'syntax' when not given */
  readonly code: ExpressionErrorCode
  /** the 1-based character a syntax error is at, or the name or function in question */
  readonly detail: number | string | undefined
  constructor(message: string, code: ExpressionErrorCode = 'syntax', detail?: number | string) {
    super(message)
    this.code = code
    this.detail = detail
  }
}

/** A parsed expression: plain JSON, so an export can carry it to a tiny tree walker. */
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
  round: {
    arity: [1, 2],
    fn: (x, digits = 0) => {
      const k = 10 ** Math.max(-15, Math.min(15, Math.trunc(digits)))
      return Math.round(x * k) / k
    },
  },
  sum: { arity: [1, 64], fn: (...a) => a.reduce((s, x) => s + x, 0) },
  // its arms are evaluated lazily (evaluateTree); this is for the arity check only
  if: { arity: [3, 3], fn: (c, a, b) => (c ? a : b) },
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
  return Object.hasOwn(FUNCTIONS, name) || Object.hasOwn(CONSTANTS, name)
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
    if (!op) throw new ExpressionError(`unexpected character "${c}" at ${i + 1}`, 'syntax', i + 1)
    out.push({ k: 'op', s: op, at: i })
    i += op.length
  }
  return out
}

/** the signs people type for minus, times and divide, as the operators they mean */
const TYPED_SIGNS: Record<string, string> = { '\u2212': '-', '\u00d7': '*', '\u00f7': '/' }

/** Parses an expression into a tree; throws {@link ExpressionError} on a syntax error. */
export function parseExpression(source: string): Expr {
  if (source.length > MAX_EXPRESSION_LENGTH)
    throw new ExpressionError(
      `the expression has ${source.length} characters; at most ${MAX_EXPRESSION_LENGTH}`,
      'too-long',
      MAX_EXPRESSION_LENGTH,
    )
  const src = source.replace(/[\u2212\u00d7\u00f7]/g, (c) => TYPED_SIGNS[c]!)
  const tokens = tokenize(src)
  let p = 0
  const peekOp = (...ops: string[]): string | undefined => {
    const t = tokens[p]
    return t && t.k === 'op' && ops.includes(t.s) ? t.s : undefined
  }
  const describe = (t: Token | undefined): string =>
    !t ? 'the end' : t.k === 'num' ? `"${t.v}" at ${t.at + 1}` : `"${t.s}" at ${t.at + 1}`
  const expect = (op: string): void => {
    if (!peekOp(op))
      throw new ExpressionError(
        `expected "${op}" but found ${describe(tokens[p])}`,
        'syntax',
        (tokens[p]?.at ?? src.length) + 1,
      )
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
    if (!t) throw new ExpressionError('the expression ends too early', 'syntax', src.length + 1)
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
    throw new ExpressionError(`unexpected ${describe(t)}`, 'syntax', t.at + 1)
  }
  if (tokens.length === 0) throw new ExpressionError('the expression is empty', 'empty')
  const tree = cmp()
  if (p < tokens.length)
    throw new ExpressionError(`unexpected ${describe(tokens[p])}`, 'syntax', tokens[p]!.at + 1)
  return tree
}

/**
 * Checks the names and function calls of a parsed expression against the names in scope
 * (and, when given, the functions allowed); returns the first problem, or undefined.
 */
export function checkTree(
  e: Expr,
  names: ReadonlySet<string>,
  functions?: ReadonlySet<string>,
): ExpressionError | undefined {
  switch (e.t) {
    case 'num':
      return undefined
    case 'name':
      return names.has(e.n) || Object.hasOwn(CONSTANTS, e.n)
        ? undefined
        : new ExpressionError(`unknown name "${e.n}"`, 'unknown-name', e.n)
    case 'neg':
      return checkTree(e.e, names, functions)
    case 'bin':
      return checkTree(e.a, names, functions) ?? checkTree(e.b, names, functions)
    case 'call': {
      const f = Object.hasOwn(FUNCTIONS, e.f) ? FUNCTIONS[e.f] : undefined
      if (!f || (functions && !functions.has(e.f)))
        return new ExpressionError(`unknown function "${e.f}"`, 'unknown-function', e.f)
      const [lo, hi] = f.arity
      if (e.args.length < lo || e.args.length > hi)
        return new ExpressionError(
          `${e.f}() takes ${lo === hi ? lo : `${lo} to ${hi}`} argument${hi === 1 ? '' : 's'}, not ${e.args.length}`,
          'arity',
          e.f,
        )
      for (const a of e.args) {
        const r = checkTree(a, names, functions)
        if (r) return r
      }
      return undefined
    }
  }
}

/** {@link checkTree}'s problem as a message, or undefined (the recipes' checks) */
export const checkNames = (e: Expr, names: ReadonlySet<string>): string | undefined =>
  checkTree(e, names)?.message

/** Evaluates a checked tree; unknown names throw. The value may be infinite or NaN. */
export function evaluateTree(e: Expr, scope: Readonly<Record<string, number>>): number {
  switch (e.t) {
    case 'num':
      return e.v
    case 'name': {
      const v = Object.hasOwn(scope, e.n)
        ? scope[e.n]
        : Object.hasOwn(CONSTANTS, e.n)
          ? CONSTANTS[e.n]
          : undefined
      if (v === undefined) throw new ExpressionError(`unknown name "${e.n}"`, 'unknown-name', e.n)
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
      const f = Object.hasOwn(FUNCTIONS, e.f) ? FUNCTIONS[e.f] : undefined
      if (!f) throw new ExpressionError(`unknown function "${e.f}"`, 'unknown-function', e.f)
      if (e.f === 'if')
        return evaluateTree(e.args[0]!, scope)
          ? evaluateTree(e.args[1]!, scope)
          : evaluateTree(e.args[2]!, scope)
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
    const problem = checkTree(tree, new Set(Object.keys(scope)))
    if (problem) throw problem
    v = evaluateTree(tree, scope)
  }
  if (!Number.isFinite(v)) throw new ExpressionError(`the value is not finite (${v})`, 'not-finite')
  return v
}
