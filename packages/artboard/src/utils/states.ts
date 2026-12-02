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

/** a CSS timing keyword, or `cubic-bezier()` / `steps()` of plain numbers */
export const STATE_EASING =
  /^(linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|cubic-bezier\(\s*-?\d*\.?\d+\s*(,\s*-?\d*\.?\d+\s*){3}\)|steps\(\s*\d{1,3}\s*(,\s*(start|end|jump-start|jump-end|jump-none|jump-both)\s*)?\))$/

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
    }) &&
    typeof o.easing === 'string' &&
    STATE_EASING.test(o.easing)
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
  if (typeof s?.easing === 'string' && STATE_EASING.test(s.easing)) out.easing = s.easing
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
