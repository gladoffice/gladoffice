// SPDX-License-Identifier: Apache-2.0
/**
 * Hover and press in a style's numbers (docs/spec/stylepick.md 5.8.8, Interaction states;
 * docs/spec/editors/website-app.md, Hover and press in the style's numbers): the ranges the
 * reader keeps, the export's defaults, and the clamping that keeps a file from writing CSS of
 * its own.
 */
import type { InteractionStates, StateLook } from '../types'

type Num = 'tint' | 'lift' | 'shadow' | 'duration'
export const STATE_RANGES: Record<Num, readonly [number, number]> = {
  tint: [0, 0.4],
  lift: [-12, 24],
  shadow: [0, 48],
  duration: [0, 1000],
}

/** a number, and one in 0–1 (a cubic-bezier's x); each read in one pass, no backtracking */
const NUM = String.raw`-?(?:\d+(?:\.\d+)?|\.\d+)`
const UNIT = String.raw`(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)`
const STEPS = String.raw`steps\(\s*(?:[1-9]\d{0,2}(?:\s*,\s*(?:start|end|jump-start|jump-end|jump-both))?|(?:[2-9]|[1-9]\d{1,2})\s*,\s*jump-none)\s*\)`
/**
 * A CSS timing function: a keyword, `cubic-bezier()` with both x in 0–1, or `steps()` of 1–999
 * (at least 2 with `jump-none`); CSS refuses the rest. Test it with `isEasing` (length first).
 */
export const STATE_EASING = new RegExp(
  String.raw`^(?:linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|cubic-bezier\(\s*${UNIT}\s*,\s*${NUM}\s*,\s*${UNIT}\s*,\s*${NUM}\s*\)|${STEPS})$`,
)
/** the longest easing kept */
export const EASING_MAX = 64
export const isEasing = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= EASING_MAX && STATE_EASING.test(v)

/** the export's numbers without a style: the `smooth` family */
export const DEFAULT_STATES: InteractionStates = {
  hover: { tint: 0.12, lift: 3, shadow: 0, duration: 200, easing: 'cubic-bezier(.2,.7,.3,1)' },
  press: { tint: 0.2, lift: 1, shadow: 0, duration: 100, easing: 'ease-out' },
}

const NUMS = Object.keys(STATE_RANGES) as Num[]

/** whether `v` is a state look the reader keeps: every number in range, a timing function */
function isLook(v: unknown): v is StateLook {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    NUMS.every((k) => {
      const n = o[k]
      const [lo, hi] = STATE_RANGES[k]
      return typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi
    }) && isEasing(o.easing)
  )
}

/** whether `v` is an `InteractionStates` the reader keeps */
export const isInteractionStates = (v: unknown): v is InteractionStates =>
  !!v &&
  typeof v === 'object' &&
  isLook((v as { hover?: unknown }).hover) &&
  isLook((v as { press?: unknown }).press)

const round = (n: number) => Math.round(n * 1000) / 1000

/** one look with every number clamped and rounded, and a bad easing replaced by `d`'s */
function cleanLook(s: Partial<StateLook> | undefined, d: StateLook): StateLook {
  const out = { ...d }
  for (const k of NUMS) {
    const n = s?.[k]
    if (typeof n !== 'number' || !Number.isFinite(n)) continue
    const [lo, hi] = STATE_RANGES[k]
    out[k] = round(Math.min(hi, Math.max(lo, n)))
  }
  const easing = s?.easing
  if (isEasing(easing)) out.easing = easing
  return out
}

/** `states` made safe to write as CSS, the defaults filling what it lacks */
export function cleanStates(
  states: Partial<{ hover: Partial<StateLook>; press: Partial<StateLook> }> | undefined,
  base: InteractionStates = DEFAULT_STATES,
): InteractionStates {
  return {
    hover: cleanLook(states?.hover, base.hover),
    press: cleanLook(states?.press, base.press),
  }
}
