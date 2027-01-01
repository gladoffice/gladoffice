// SPDX-License-Identifier: Apache-2.0
// What every part of a chart film is drawn with (docs/spec/data-film.md, The film): the look,
// texts that fit, and keyframes on the scene's clock.
import { keyframesParam, type Keyframe } from '../animation/effects/keyframes'
import { easing } from '../animation/easing'
import { estimateMeasurer } from '../keep/fit'
import { keepsWords } from '../text/korean'
import type { CanvasElement, ElementAnimation, ShapeElement, TextElement } from '../types'
import { createShape, createText } from '../utils/factory'
import type { WriteValue } from './data-film-number'
import type { FilmTable } from './data-film-plan'

/** the Isotype style's colours (stylepick, from-style:isotype), the muted one darker for small text */
export const LOOK = {
  ground: '#F4F1E8',
  ink: '#1E1E1E',
  muted: '#625D5F',
  line: '#C9C6BF',
  primary: '#C8402E',
  font: 'Jost',
}
/** what tells names apart: the style's three colours, then tones that sit with them */
export const SERIES = [
  '#2B4C7E',
  '#C8402E',
  '#7A9A4A',
  '#D08A2E',
  '#3E8E8C',
  '#8A4F7D',
  '#8C6D46',
  '#5F7FB8',
  '#A3A03B',
  '#5B5F66',
]
export const colourOf = (i: number) => SERIES[i % SERIES.length]!

/** ms: the opening and the closing scene */
export const OPEN = 2400
export const CLOSE = 3200

/** the page and its margin */
export interface Frame {
  width: number
  height: number
  margin: number
  portrait: boolean
}

/** the chart scene's clock, ms: the marks grow until `grown`, then the periods run for `run` */
export interface Clock {
  grown: number
  run: number
}

/** what a chart draws */
export interface ChartInput {
  table: FilmTable
  frame: Frame
  /** the room the title leaves */
  area: { x: number; y: number; width: number; height: number }
  clock: Clock
  /** a value as the film writes it */
  write: WriteValue
  /** a part of 1 as a percentage */
  share: (v: number) => string
}

// Jost is narrower than the estimate: this still holds its text
const run = (text: string, size: number) => [
  { text, font: `${0.94 * size}px`, letterSpacing: 0, keepWords: keepsWords(text) },
]
export const widthOf = (text: string, size: number): number =>
  estimateMeasurer.width!(run(text, size))
export const linesOf = (text: string, size: number, width: number): number =>
  estimateMeasurer.lines(run(text, size), width)

/** the text cut to `width` px with an ellipsis */
export function fitted(text: string, size: number, width: number): string {
  if (widthOf(text, size) <= width) return text
  const letters = Array.from(text)
  while (letters.length > 1 && widthOf(`${letters.join('')}…`, size) > width) letters.pop()
  return `${letters.join('').trimEnd()}…`
}

/** the largest size of `sizes` at which the title takes `most` lines or fewer; cut at the last */
export function titleFit(title: string, sizes: readonly number[], width: number, most: number) {
  const size = sizes.find((s) => linesOf(title, s, width) <= most) ?? sizes.at(-1)!
  let text = title
  while (linesOf(text, size, width) > most)
    text = `${Array.from(text).slice(0, -2).join('').trimEnd()}…`
  return { text, size, lines: linesOf(text, size, width) }
}

export function label(
  text: string,
  box: { x: number; y: number; width: number; size: number; lines?: number },
  more: Partial<TextElement> = {},
): TextElement {
  const { size, lines = 1, ...place } = box
  return createText({
    ...place,
    text,
    height: Math.ceil(size * 1.2 * lines),
    fontFamily: LOOK.font,
    fontSize: size,
    fontWeight: 500,
    lineHeight: 1.2,
    color: LOOK.ink,
    autoHeight: false,
    ...(lines === 1 ? { wrap: false } : {}),
    ...more,
  })
}

export const block = (
  box: { x: number; y: number; width: number; height: number },
  fill: string,
  more: Partial<ShapeElement> = {},
): ShapeElement => createShape({ ...box, fill, ...more })

/** an automatic step that starts `at` ms on the scene's clock */
export const step = (
  effect: ElementAnimation['effect'],
  at: number,
  duration: number,
  more: Pick<ElementAnimation, 'easing' | 'params'> = {},
): ElementAnimation => ({
  effect,
  duration: Math.max(1, Math.round(duration)),
  delay: 0,
  trigger: 'auto',
  order: 0,
  at: Math.max(0, Math.round(at)),
  ...more,
})

export function play<T extends CanvasElement>(el: T, ...steps: ElementAnimation[]): T {
  const [first, ...rest] = steps
  if (first) el.animation = first
  if (rest.length) el.animations = rest
  return el
}

/** a moment of an element, ms on the scene's clock */
export type Key = Omit<Keyframe, 'offset'> & { at: number }

const MOVED = ['x', 'y', 'sx', 'sy', 'opacity'] as const
const isPlace = (p: (typeof MOVED)[number]) => p === 'x' || p === 'y'

/** keys on the straight line between their neighbours go: fewer to edit */
function thinned(keys: readonly Key[]): Key[] {
  const out: Key[] = []
  keys.forEach((k, i) => {
    const [a, b] = [out.at(-1), keys[i + 1]]
    if (a && b && !a.ease && !k.ease && b.at > a.at) {
      const q = (k.at - a.at) / (b.at - a.at)
      const near = (p: (typeof MOVED)[number]) =>
        k[p] === undefined ||
        Math.abs(k[p]! - (a[p]! + (b[p]! - a[p]!) * q)) < (isPlace(p) ? 0.3 : 0.001)
      if (MOVED.every(near)) return
    }
    out.push(k)
  })
  return out
}

/** at most `most` of the keys, those the way between them needs (Ramer-Douglas-Peucker) */
export function fewest(keys: readonly Key[], most: number): Key[] {
  const off = (a: Key, b: Key, k: Key) => {
    const q = (k.at - a.at) / (b.at - a.at)
    const way = (p: 'y' | 'opacity') => Math.abs(k[p]! - (a[p]! + (b[p]! - a[p]!) * q))
    return Math.max(way('y'), 100 * way('opacity'))
  }
  for (let near = 1; ; near *= 1.5) {
    const kept = new Set([0, keys.length - 1])
    const open: [number, number][] = [[0, keys.length - 1]]
    for (let part = open.pop(); part; part = open.pop()) {
      const [from, to] = part
      let [far, worst] = [near, -1]
      for (let i = from + 1; i < to; i++) {
        const d = off(keys[from]!, keys[to]!, keys[i]!)
        if (d > far) [far, worst] = [d, i]
      }
      if (worst < 0) continue
      kept.add(worst)
      open.push([from, worst], [worst, to])
    }
    if (kept.size <= most) return keys.filter((_, i) => kept.has(i))
  }
}

/** the step through `keys`, which all name the same properties; none when it moves nothing */
export function moves(keys: readonly Key[], origin?: string): ElementAnimation[] {
  const list = thinned(keys)
  const end = list.at(-1)!.at
  const still = list.every((k) =>
    MOVED.every((p) => k[p] === undefined || Math.abs(k[p]! - (isPlace(p) ? 0 : 1)) < 0.001),
  )
  if (still || end <= 0) return []
  const kf = keyframesParam(list.map(({ at, ...k }) => ({ ...k, offset: at / end })))
  return [step('keyframes', 0, end, { params: { kf, ...(origin ? { origin } : {}) } })]
}

/**
 * the texts `write` gives at even moments (0–1) of a run, ten a second; the element's own text
 * ends it (count-up's list). With `spans`, that many even parts of the run, each starts one.
 */
export function texts(
  at: number,
  run: number,
  write: (q: number) => string,
  spans = 1,
): ElementAnimation {
  const n = Math.max(2, spans * Math.max(1, Math.round(run / 100 / spans)))
  const list = Array.from({ length: n }, (_, i) => write(i / n))
  return step('count-up', at, run, { params: { kf: JSON.stringify(list) } })
}

/** ms a mark takes to grow */
export const GROW = 900
const settle = easing('settle')
/** a value counting up from nothing as its mark grows */
export const countIn = (at: number, v: number, write: (v: number) => string) =>
  texts(at, GROW, (q) => write(v * settle(q)))

/**
 * The moments a chart's keyframes stand at: every period and even parts between, 300 ms apart
 * or more, at most 61 (a step holds 64 keys).
 */
export function moments(periods: number, clock: Clock): { at: number; period: number }[] {
  const spans = periods - 1
  if (spans < 1) return [{ at: clock.grown, period: 0 }]
  const parts = Math.max(1, Math.min(Math.floor(60 / spans), Math.floor(clock.run / spans / 300)))
  return Array.from({ length: spans * parts + 1 }, (_, i) => ({
    at: clock.grown + (clock.run * i) / (spans * parts),
    period: i / parts,
  }))
}

type Row = readonly (number | null)[]

/** a row's value at a moment between two periods; null before its first and after its last */
export function valueAt(row: Row, period: number): number | null {
  const i = Math.floor(period + 1e-9)
  const a = row[i] ?? null
  const q = period - i
  if (a === null || q < 1e-6) return a
  const b = row[i + 1] ?? null
  return b === null ? null : a + (b - a) * q
}

/** the first and the last period with a value */
export const span = (row: Row): [number, number] => [
  row.findIndex((v) => v !== null),
  row.length - 1 - [...row].reverse().findIndex((v) => v !== null),
]

/** the value at a moment, its first or last where the row has none */
export function heldAt(row: Row, period: number): number {
  const [first, last] = span(row)
  return valueAt(row, Math.min(last, Math.max(first, period))) ?? 0
}
