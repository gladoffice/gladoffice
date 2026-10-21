// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { AnimationEffect, CanvasElement, ElementAnimation, Page } from '../types'
import { textParagraphs } from '../text/runs'
import { animationKind, effectsOf } from './effects'
import { countUpFrames } from './countup'

interface Step {
  id: string
  effect: AnimationEffect
  duration: number
  /** ms after the previous step of the same group starts (the first: after the group starts) */
  delay: number
  /** which of the element's effects (`effectsOf`) this is */
  index?: number
  /** a motion path's path data */
  path?: string
  /** a By Paragraph build: the paragraph this step plays (`data-para-index`) */
  paragraph?: number
  /** a By Paragraph build's second and later paragraphs */
  more?: true
  /** a count up: the number as written and the frames shown in its place (countup.ts) */
  count?: { number: string; frames: string[] }
}

/** what plays when a page appears (`auto`) and on each click / next key (`clicks`) */
export interface Timeline {
  auto: Step[]
  clicks: Step[][]
}

/** Collects the page's animations (groups and their children included; every effect of
 * an element) in play order: ascending `order`, ties kept in document order. Click elements that share an `order` are
 * revealed by the same click (a number and its label, a multi-selection). */
export function buildTimeline(page: Page): Timeline {
  const found: { id: string; a: ElementAnimation; n: number; index: number; el: CanvasElement }[] =
    []
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden) continue
      effectsOf(el).forEach((a, n) => found.push({ id: el.id, a, n, index: found.length, el }))
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  found.sort((x, y) => x.a.order - y.a.order || x.index - y.index)

  const timeline: Timeline = { auto: [], clicks: [] }
  /** By Paragraph builds wait for the end of the group their first paragraph plays in */
  let pending: Step[] = []
  const flushClicks = () => {
    for (const step of pending) timeline.clicks.push([step])
    pending = []
  }
  let lastClickOrder: number | null = null
  for (const { id, a, n, el } of found) {
    const step: Step = { id, effect: a.effect, duration: a.duration, delay: a.delay }
    if (n > 0) step.index = n
    if (a.effect === 'path' && a.path) step.path = a.path
    if (a.effect === 'count-up' && el.type === 'text') {
      const count = countUpFrames(el.text, a.duration)
      if (count) step.count = count
    }
    const rest = paragraphSteps(el, a, step)
    if (a.trigger !== 'click') {
      timeline.auto.push(step)
      for (const more of rest) timeline.auto.push(more)
      continue
    }
    if (a.order !== lastClickOrder) {
      flushClicks()
      timeline.clicks.push([step])
      lastClickOrder = a.order
    } else timeline.clicks[timeline.clicks.length - 1].push(step)
    pending.push(...rest)
  }
  flushClicks()
  timeline.auto = autoInTurn(timeline.auto)
  return timeline
}

/**
 * The paragraphs a By Paragraph build plays, in order: the non-empty ones of a text box
 * with more than one (none when the effect plays as one object).
 */
export function paragraphBuild(el: CanvasElement, a: ElementAnimation): number[] {
  if (!a.byParagraph || el.type !== 'text') return []
  const kind = animationKind(a.effect)
  if (kind === 'media' || kind === 'path') return []
  const lines = textParagraphs(el).flatMap((p, i) => (p.runs.some((r) => r.text.trim()) ? [i] : []))
  return lines.length > 1 ? lines : []
}

/** A By Paragraph build: `step` becomes its first paragraph and the others are returned. */
function paragraphSteps(el: CanvasElement, a: ElementAnimation, step: Step): Step[] {
  const [first, ...rest] = paragraphBuild(el, a)
  if (first === undefined) return []
  step.paragraph = first
  return rest.map((i) => ({ ...step, delay: 0, paragraph: i, more: true }))
}

/** auto steps with each later paragraph after everything before it has finished */
function autoInTurn(steps: Step[]): Step[] {
  const firsts = steps.filter((s) => !s.more)
  const mores = steps.filter((s) => s.more)
  let start = 0
  let end = 0
  for (const s of firsts) {
    start += s.delay
    end = Math.max(end, start + s.duration)
  }
  const out = [...firsts]
  for (const s of mores) {
    out.push({ ...s, delay: Math.max(0, end - start) })
    start = end
    end = start + s.duration
  }
  return out
}

/** The steps the Animations pane lists, in play order (a By Paragraph build once). */
export function listedSteps(page: Page): (Step & { click: boolean })[] {
  const timeline = buildTimeline(page)
  return [
    ...timeline.auto.map((s) => ({ ...s, click: false })),
    ...timeline.clicks.flat().map((s) => ({ ...s, click: true })),
  ].filter((s) => !s.more)
}

/**
 * Move the listed step `i` one place earlier (`-1`) or later (`1`) in the play order,
 * together with the steps it plays with (one click reveals the steps that share an
 * order), past the neighbouring group. Orders are renumbered, one per group.
 */
export function moveStep(page: Page, i: number, dir: -1 | 1): void {
  const effects = new Map<string, ElementAnimation[]>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      effects.set(el.id, effectsOf(el))
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  // effectsOf returns the element's own effect objects: setting `order` edits the page
  const groups: { effect: ElementAnimation; click: boolean }[][] = []
  for (const s of listedSteps(page)) {
    const effect = effects.get(s.id)?.[s.index ?? 0]
    if (!effect) continue
    const last = groups.at(-1)?.[0]
    if (last && last.click === s.click && last.effect.order === effect.order)
      groups.at(-1)!.push({ effect, click: s.click })
    else groups.push([{ effect, click: s.click }])
  }
  const moved = groups.flat()[i]
  const from = groups.findIndex((group) => group.some((step) => step === moved))
  const to = from + dir
  if (from < 0 || to < 0 || to >= groups.length) return
  ;[groups[from], groups[to]] = [groups[to]!, groups[from]!]
  groups.forEach((group, order) => {
    for (const { effect } of group) effect.order = order
  })
}
