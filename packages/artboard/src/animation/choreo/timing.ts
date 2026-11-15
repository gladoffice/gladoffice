// SPDX-License-Identifier: Apache-2.0
// The choreographer's timing (docs/spec/motion.md, 4.18 and 7.13): durations, reading
// times, time labels, budgets, and links between app pages.
import type { CanvasElement } from '../../types'
import { specId, type EffectSpec } from '../families'
import { zeroOf } from '../countup'
import { ROWS } from './effects'
import { type ChoreoInput, walkEls } from './existing'
import type { ChoreoPlan } from './types'

/** a pick's duration: its own, else the class's (material reveals at least their 900) */
export function durationOf(spec: EffectSpec, pool: string, ms: number): number {
  if (typeof spec !== 'string' && spec.ms) return spec.ms
  const row = ROWS[specId(spec)]
  if (pool === 'picture' || pool === 'card')
    return row?.material
      ? Math.max(ms, 900)
      : Math.min(1400, Math.max(ms, row ? Math.min(row.ms, ms * 1.4) : ms))
  if (specId(spec) === 'chalk-write') return Math.max(ms, 900)
  return ms
}
export const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/g

/** is the element an inlined or vector picture (an SVG asset) */
export const isSvg = (el: CanvasElement) => el.type === 'image' && /\.svg(\?|$)/i.test(el.src)

/** words to read (CJK: by character, 4.18) */
export function readingTime(text: string): number {
  const cjk = (text.match(CJK) ?? []).length
  const rest = text.replace(CJK, ' ')
  const words = rest.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
  return words * 250 + cjk * 120
}

/** a time range label on a page (4.18): seconds from and to, or null */
export function timeLabel(text: string): [number, number] | null {
  // digits of any script as ASCII; fullwidth colons and dashes, the minus sign, as ASCII
  const digits = text
    .replace(/\p{Nd}/gu, (d) => {
      const zero = zeroOf(d)
      return zero < 0 ? d : String((d.codePointAt(0) ?? 0) - zero)
    })
    .replace(/\uff1a/g, ':')
    .replace(/[\uff0d\u2212]/g, '-')
    .replace(/\uff5e/g, '~')
  const clock = /(\d{1,2}):(\d{2})\s*[-\u2013\u2014~\u301c]\s*(\d{1,2}):(\d{2})/.exec(digits)
  if (clock) {
    const [, m1, s1, m2, s2] = clock.map(Number) as number[]
    const a = m1! * 60 + s1!
    const b = m2! * 60 + s2!
    // a page's slot: a minute at most (longer is a time of day, not a video's time)
    return b > a && b - a <= 60 ? [a, b] : null
  }
  const unit =
    /(\d+(?:\.\d+)?)\s*[-\u2013\u2014~\u301c]\s*(\d+(?:\.\d+)?)\s*(\ucd08|\u79d2|(?:s|sec|secs|seconds|\u0441)(?![\p{L}\p{N}])|\u062b)/iu.exec(
      digits,
    )
  if (unit) {
    const a = Number(unit[1])
    const b = Number(unit[2])
    // years never match: "1990–2000s" is two decades
    return b > a && b - a <= 60 && b < 1000 ? [a, b] : null
  }
  return null
}

/** the end of a sequence of steps (delays from the previous start) */
export function endOf(
  steps: readonly { delay: number; duration: number; tail?: number }[],
): number {
  let t = 0
  let end = 0
  for (const s of steps) {
    t += s.delay
    end = Math.max(end, t + s.duration + (s.tail ?? 0))
  }
  return end
}

/**
 * A logo's budget (1.3): 2.4 s when its mark plays the family's signature `S` (a stamp, an
 * ink roll), else 1.5 s (a mark drawn on, a fade family).
 */
export function logoBudget(effects: readonly string[], S: string): number {
  return S !== 'fade' && effects.includes(S) ? 2400 : 1500
}

/** steps fitted to a budget: delays scaled (40 ms at least), then durations to 70 % */
export function fit<S extends { delay: number; duration: number; tail?: number }>(
  steps: S[],
  budget: number,
): S[] {
  if (endOf(steps) <= budget) return steps
  let out = steps
  for (let f = 0.9; f > 0.05; f *= 0.9) {
    out = steps.map((s) => ({ ...s, delay: s.delay ? Math.max(40, Math.round(s.delay * f)) : 0 }))
    if (endOf(out) <= budget) return out
  }
  for (let f = 0.95; f >= 0.7; f -= 0.05)
    if (endOf(out.map((s) => ({ ...s, duration: Math.round(s.duration * f) }))) <= budget)
      return out.map((s) => ({ ...s, duration: Math.round(s.duration * f) }))
  return out.map((s) => ({ ...s, duration: Math.round(s.duration * 0.7) }))
}

/** text compared for a link (7.13): lower case, spacing collapsed */
const linkText = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Links for an app's buttons, cards and rows that have none (7.13): the screen whose title
 * or first heading their text names; else a card's nearest later screen arriving by
 * container transform, a button's next screen. Links the template has stay.
 */
export function appLinks(t: ChoreoInput, plan: ChoreoPlan) {
  const pages = t.pages
  const names = pages.map((page) => {
    const texts: { role: string; text: string; y: number; x: number }[] = []
    walkEls(page.elements, (el) => {
      if (el.type === 'text' && !el.hidden && (el.role === 'title' || el.role === 'heading'))
        texts.push({ role: el.role, text: linkText(el.text), y: el.y, x: el.x })
    })
    texts.sort(
      (a, b) =>
        (a.role === 'title' ? 0 : 1) - (b.role === 'title' ? 0 : 1) || a.y - b.y || a.x - b.x,
    )
    const name = texts[0]?.text ?? ''
    return name.length >= 3 ? name : ''
  })
  const textOf = (el: CanvasElement): string =>
    el.type === 'text' ? el.text : el.type === 'group' ? el.children.map(textOf).join(' ') : ''
  plan.pages.forEach((pg, i) => {
    const links = new Map<string, { page: string }>()
    walkEls(pages[i]!.elements, (el) => {
      if (el.hidden || el.link || (el.role !== 'cta' && el.role !== 'item')) return
      const own = linkText(textOf(el))
      // the nearest other screen the text names, later ones first at equal distance
      const named = pages
        .map((_, j) => j)
        .filter((j) => j !== i && names[j] && own.includes(names[j]!))
        .sort((a, b) => Math.abs(a - i) - Math.abs(b - i) || b - a)[0]
      let to = named
      if (to === undefined && el.role === 'item')
        to = plan.pages.findIndex((q, j) => j > i && q.transition?.effect === 'container-transform')
      if ((to === undefined || to < 0) && el.role === 'cta' && i + 1 < pages.length) to = i + 1
      if (to !== undefined && to >= 0) links.set(el.id, { page: pages[to]!.id })
    })
    if (links.size) pg.links = links
  })
}
