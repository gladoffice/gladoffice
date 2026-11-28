// SPDX-License-Identifier: Apache-2.0
/**
 * The distributions built on the regularized incomplete beta function (BETA, F and Student's t,
 * CONFIDENCE.T) to near double precision, as Excel computes them; Univer's continued fraction and
 * inverse stop at 1e-8 (docs/spec/editors/spreadsheet.md, Formula results the corpus checks).
 * Univer still checks the arguments and decides every error; only its numbers are recomputed.
 */
import {
  functionCompatibility,
  functionStatistical,
  NumberValueObject,
  type BaseFunction,
  type BaseValueObject,
} from '@univerjs/engine-formula'

import { builtin, elementwise } from './formula-functions'

// The remainder of Stirling's log-gamma formula. Move small arguments up by the gamma
// recurrence, then use the first eight Bernoulli terms (at z >= 8 the next is below 1e-16).
function stirlingRemainder(z: number): number {
  let remainder = 0
  while (z < 8) {
    const logRatio = z < 1 ? Math.log1p(z) - Math.log(z) : Math.log1p(1 / z)
    remainder += (z + 0.5) * logRatio - 1
    z++
  }
  const coefficients = [
    1 / 12,
    -1 / 360,
    1 / 1260,
    -1 / 1680,
    1 / 1188,
    -691 / 360360,
    1 / 156,
    -3617 / 122400,
  ]
  const square = (1 / z) ** 2
  const series = coefficients.reduceRight((sum, coefficient) => coefficient + square * sum, 0)
  return remainder + series / z
}

function log1pMinusX(x: number): number {
  if (Math.abs(x) > 0.125) return Math.log1p(x) - x
  let power = -x * x
  let sum = power / 2
  for (let n = 3; ; n++) {
    power *= -x
    const next = sum + power / n
    if (next === sum) return sum
    sum = next
  }
}

// x^a (1-x)^b / B(a,b), in log space. Combine the leading log-gamma terms before
// evaluating them so large shapes near the mean do not lose digits by subtraction.
function betaKernel(a: number, b: number) {
  const ratio = Math.min(a, b) / Math.max(a, b)
  const smallMean = ratio / (1 + ratio)
  const largeMean = 1 / (1 + ratio)
  const [mean, otherMean] = a <= b ? [smallMean, largeMean] : [largeMean, smallMean]
  const scale =
    (Math.log(Math.min(a, b) / (1 + ratio)) - Math.log(2 * Math.PI)) / 2 +
    stirlingRemainder(a + b) -
    stirlingRemainder(a) -
    stirlingRemainder(b)
  const logPower = (x: number, y: number): number => {
    const difference = a <= b ? x - mean : otherMean - y
    const u = difference / mean
    const v = -difference / otherMean
    if (u >= -0.5 && v >= -0.5) return scale + a * log1pMinusX(u) + b * log1pMinusX(v)
    const left = u < -0.5 ? Math.log(x / mean) : Math.log1p(u)
    const right = v < -0.5 ? Math.log(y / otherMean) : Math.log1p(v)
    return scale + a * left + b * right
  }
  return { logPower, logBeta: a * Math.log(mean) + b * Math.log(otherMean) - scale }
}

function nonzero(x: number): number {
  const tiny = 1e-300
  return Math.abs(x) >= tiny ? x : x < 0 ? -tiny : tiny
}

// Gauss's incomplete-beta fraction, evaluated with the modified Lentz method.
function betaFraction(x: number, y: number, a: number, b: number): number {
  let c = 1
  let d = 1 / nonzero((1 + (a * y - b * x)) / (a + 1))
  let fraction = d
  for (let n = 1; n <= 20_000; n++) {
    const m = Math.ceil(n / 2)
    const denominator = a + 2 * m
    const odd = n % 2 === 1
    const term = odd
      ? (m / denominator) * ((b - m) / (denominator - 1)) * x
      : -((a + m) / denominator) * ((a + b + m) / (denominator + 1)) * x
    c = nonzero(1 + term / c)
    d = 1 / nonzero(1 + term * d)
    const change = c * d
    fraction *= change
    if (!odd && Math.abs(change - 1) <= 2 * Number.EPSILON) break
  }
  return fraction
}

function betaCdf(
  x: number,
  y: number,
  a: number,
  b: number,
  logPower?: (x: number, y: number) => number,
): number {
  if (x === 0 || y === 0) return y === 0 ? 1 : 0
  if (a === b && x === y) return 0.5
  if (a === 1) return b === 1 ? x : -Math.expm1(b * (x < y ? Math.log1p(-x) : Math.log(y)))
  if (b === 1) return x < y ? x ** a : Math.exp(a * Math.log1p(-y))
  const power = (logPower ?? betaKernel(a, b).logPower)(x, y)
  if (x * (b + 1) > y * (a + 1)) {
    return -Math.expm1(power + Math.log(betaFraction(y, x, b, a) / b))
  }
  return Math.exp(power + Math.log(betaFraction(x, y, a, b) / a))
}

export function regularizedBeta(x: number, a: number, b: number): number {
  return betaCdf(x, 1 - x, a, b)
}

// Keep both coordinates so downstream odds can use a small complement at full precision.
function betaQuantile(p: number, a: number, b: number): [number, number] {
  if (p === 0 || p === 1 || (p === 0.5 && a === b) || (a === 1 && b === 1)) return [p, 1 - p]
  if (a === 1) {
    const logY = Math.log1p(-p) / b
    return [-Math.expm1(logY), Math.exp(logY)]
  }
  if (b === 1) {
    const logX = Math.log(p) / a
    return [p ** (1 / a), -Math.expm1(logX)]
  }
  if (p > 0.5) {
    const [y, x] = betaQuantile(1 - p, b, a)
    return [x, y]
  }

  const { logPower, logBeta } = betaKernel(a, b)
  const swap = p > betaCdf(0.5, 0.5, a, b, logPower)
  const shape = swap ? b : a
  const logP = swap ? Math.log1p(-p) : Math.log(p)
  const estimate = Math.exp((logP + Math.log(shape) + logBeta) / shape)
  let x = Math.max(Number.MIN_VALUE, Math.min(0.25, estimate))
  let lo = 0
  let hi = 0.5
  for (let i = 0; i < 1100; i++) {
    const y = 1 - x
    const [left, right] = swap ? [y, x] : [x, y]
    const probability = betaCdf(left, right, a, b, logPower)
    const error = swap ? p - probability : probability - p
    if (error === 0) break
    if (error < 0) lo = x
    else hi = x
    const logDensity = logPower(left, right) - Math.log(x) - Math.log(y)
    const newton = Math.sign(error) * Math.exp(Math.log(Math.abs(error)) - logDensity)
    const curvature = (newton / x) * (shape - 1) - (newton / y) * ((swap ? a : b) - 1)
    const step = Math.abs(curvature) < 1 ? newton / (1 - curvature / 2) : newton
    if (Math.abs(step) <= 4 * Number.EPSILON * x) break
    const next = x - step
    const candidate = next > lo && next < hi ? next : lo + (hi - lo) / 2
    if (candidate === x) break
    x = candidate
  }
  return swap ? [1 - x, x] : [x, 1 - x]
}

export function inverseRegularizedBeta(p: number, a: number, b: number): number {
  return betaQuantile(p, a, b)[0]
}

function betaDist(x: number, a: number, b: number, lower = 0, upper = 1): number {
  const span = upper - lower
  return betaCdf((x - lower) / span, (upper - x) / span, a, b)
}

function betaDensity(x: number, a: number, b: number, lower = 0, upper = 1): number | undefined {
  const span = upper - lower
  const [u, v] = [(x - lower) / span, (upper - x) / span]
  if (u <= 0 || v <= 0) return undefined
  return Math.exp(betaKernel(a, b).logPower(u, v)) / (u * v) / span
}

function betaInv(p: number, a: number, b: number, lower = 0, upper = 1): number {
  const [x, y] = betaQuantile(p, a, b)
  const span = upper - lower
  return x <= y ? lower + span * x : upper - span * y
}

function fDist(x: number, d1: number, d2: number, rightTail = false): number {
  d1 = Math.floor(d1)
  d2 = Math.floor(d2)
  const odds = x < 1 ? (d1 / d2) * x : d2 / d1 / x
  const small = odds / (1 + odds)
  const large = 1 / (1 + odds)
  const [left, right] = x < 1 ? [small, large] : [large, small]
  return rightTail ? betaCdf(right, left, d2 / 2, d1 / 2) : betaCdf(left, right, d1 / 2, d2 / 2)
}

function fInv(p: number, d1: number, d2: number, rightTail = false): number {
  d1 = Math.floor(d1)
  d2 = Math.floor(d2)
  const [x, y] = rightTail ? betaQuantile(p, d2 / 2, d1 / 2) : betaQuantile(p, d1 / 2, d2 / 2)
  return (d2 / d1) * (rightTail ? y / x : x / y)
}

function tTwoTails(x: number, df: number): number {
  df = Math.floor(df)
  const square = x * x
  return betaCdf(df / (df + square), square / (df + square), df / 2, 0.5)
}

function tDist(x: number, df: number): number {
  const tail = tTwoTails(x, df) / 2
  return x < 0 ? tail : 1 - tail
}

function tInvTwoTails(p: number, df: number): number {
  df = Math.floor(df)
  const [x, y] = betaQuantile(p, df / 2, 0.5)
  return (Math.sqrt(df) * Math.sqrt(y)) / Math.sqrt(x)
}

function executor(
  list: unknown,
  name: string,
  precise: (
    x: number,
    a: number,
    b: number,
    c?: number,
    d?: number,
    e?: number,
  ) => number | undefined,
  { logical = -1, bounds = Infinity }: { logical?: number; bounds?: number } = {},
): BaseFunction {
  const Original = builtin(list, name)
  return new (class extends Original {
    override calculate(...args: BaseValueObject[]): BaseValueObject {
      return elementwise(args, (...values) => {
        const result = super.calculate(...values) as BaseValueObject
        if (
          !result.isNumber() ||
          values.some(
            (value, i) =>
              value &&
              !value.isNumber() &&
              !(i === logical && value.isBoolean()) &&
              !(i >= bounds && value.isNull()),
          )
        )
          return result
        const [x, a, b, c, d, e] = values.map((value) =>
          value && !value.isNull() ? +value.getValue() : undefined,
        )
        const corrected = precise(x!, a!, b!, c, d, e)
        return corrected !== undefined && Number.isFinite(corrected)
          ? NumberValueObject.create(corrected)
          : result
      })
    }
  })(name)
}

export function betaPrecisionExecutors(): BaseFunction[] {
  const stat = functionStatistical
  const compat = functionCompatibility
  const fRight = (x: number, d1: number, d2: number) => fDist(x, d1, d2, true)
  const fInvRight = (p: number, d1: number, d2: number) => fInv(p, d1, d2, true)
  return [
    executor(
      stat,
      'BETA.DIST',
      (x, a, b, c, lower, upper) =>
        c ? betaDist(x, a, b, lower, upper) : betaDensity(x, a, b, lower, upper),
      { logical: 3, bounds: 4 },
    ),
    executor(stat, 'BETA.INV', betaInv, { bounds: 3 }),
    executor(compat, 'BETADIST', betaDist, { bounds: 3 }),
    executor(compat, 'BETAINV', betaInv, { bounds: 3 }),
    executor(stat, 'F.DIST', (x, d1, d2, c) => (c ? fDist(x, d1, d2) : undefined), { logical: 3 }),
    executor(stat, 'F.DIST.RT', fRight),
    executor(compat, 'FDIST', fRight),
    executor(stat, 'F.INV', (p, d1, d2) => fInv(p, d1, d2)),
    executor(stat, 'F.INV.RT', fInvRight),
    executor(compat, 'FINV', fInvRight),
    executor(stat, 'T.DIST', (x, df, c) => (c ? tDist(x, df) : undefined), { logical: 2 }),
    executor(stat, 'T.DIST.RT', (x, df) => tDist(-x, df)),
    executor(stat, 'T.DIST.2T', tTwoTails),
    executor(compat, 'TDIST', (x, df, tails) => (Math.floor(tails) * tTwoTails(x, df)) / 2),
    executor(
      stat,
      'T.INV',
      (p, df) => Math.sign(p - 0.5) * tInvTwoTails(2 * Math.min(p, 1 - p), df),
    ),
    executor(stat, 'T.INV.2T', tInvTwoTails),
    executor(compat, 'TINV', tInvTwoTails),
    executor(stat, 'CONFIDENCE.T', (alpha, sd, n) => {
      n = Math.floor(n)
      return (tInvTwoTails(alpha, n - 1) * sd) / Math.sqrt(n)
    }),
  ]
}
