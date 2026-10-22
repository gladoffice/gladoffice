// SPDX-License-Identifier: Apache-2.0
// Scroll reveal (docs/spec/motion.md, 6.1 and 9.7): how a website plays its entrances as
// they scroll into view. Each element plays its steps once; a section reveals as a unit.
import type { CanvasElement, Page } from '../types'
import type { Step, Timeline } from './timeline'

/** one element's entrance on a website: its steps, its place and its section's timing */
export interface RevealItem {
  /** its steps in order, the first with no delay of its own */
  steps: Step[]
  /** its box's top and bottom, page px */
  top: number
  bottom: number
  /** the section it reveals with (outside every section: the screen it is in, else its own) */
  section: number
  /** ms after the section's first revealed element */
  at: number
}

/** each delay in a section at most this (the v1 cap), the section within `SECTION_MS` */
const DELAY_CAP = 400
const SECTION_MS = 1200

/**
 * The page's auto and click steps (a website plays both as it scrolls) as one item per
 * element, in play order: delays relative to the section's first element, each at most
 * 400 ms, the section's reveal ending within 1.2 s. Given the page's `width`, elements outside
 * every section reveal with the others of their screen (a 16:9 band of the page), so a page
 * without sections still plays its hero in order; without it each is its own.
 */
export function revealPlan(
  page: Page,
  timeline: Pick<Timeline, 'auto' | 'clicks'>,
  width?: number,
): RevealItem[] {
  const screen = width ? width * 0.5625 : 0
  const boxes = new Map<string, { top: number; bottom: number; mid: number }>()
  const walk = (els: CanvasElement[], dy: number) => {
    for (const el of els) {
      boxes.set(el.id, {
        top: el.y + dy,
        bottom: el.y + dy + el.height,
        mid: el.y + dy + el.height / 2,
      })
      if (el.type === 'group') walk(el.children, el.y + dy)
    }
  }
  walk(page.elements, 0)
  const sections = page.elements
    .filter((el) => el.role === 'section' && !el.hidden)
    .sort((a, b) => a.height - b.height)
  const items: RevealItem[] = []
  const byId = new Map<string, RevealItem>()
  const last = new Map<number, { at: number }>()
  for (const s of [...timeline.auto, ...timeline.clicks.flat()]) {
    const item = byId.get(s.id)
    if (item) {
      item.steps.push(s)
      continue
    }
    const box = boxes.get(s.id) ?? { top: 0, bottom: 0, mid: 0 }
    const band = sections.findIndex((sec) => sec.y <= box.mid && sec.y + sec.height >= box.mid)
    const section =
      band >= 0
        ? band
        : sections.length + (screen ? Math.floor(Math.max(0, box.top) / screen) : items.length)
    const prev = last.get(section)
    const at = Math.min(
      Math.max(0, SECTION_MS - Math.min(SECTION_MS, s.duration)),
      prev ? prev.at + Math.min(DELAY_CAP, s.delay) : 0,
    )
    const next: RevealItem = {
      steps: [{ ...s, delay: 0 }],
      top: box.top,
      bottom: box.bottom,
      section,
      at,
    }
    last.set(section, next)
    byId.set(s.id, next)
    items.push(next)
  }
  return items
}
