// SPDX-License-Identifier: Apache-2.0
// Linked values (docs/spec/motion/custom-motion-extras.md, 12.10): a Custom motion step's
// `params.link` (effects/keyframes-link.ts) makes one of its frame fields the source element's own sampled field times a
// ratio plus an offset (gears by their teeth, eyes that follow a card). Resolved when the
// timeline is built, into the step's own keyframes, so every renderer plays the same numbers.
import type { MotionFrame } from './frame'
import { LINK_REST, type Link } from './effects/keyframes-link'
import { sampleTimeline, stepRuns } from './sample'
import type { Step, Timeline } from './timeline-types'

/** keyframes a second a linked step without keyframes of its own is given */
const RATE = 60

/**
 * A group's steps of element `id` alone, as an automatic sequence with their starts kept
 * (`runs`: each step and its start)
 */
function alone(runs: { s: Step; at: number }[], id: string): Timeline {
  const own = runs.filter((r) => r.s.id === id).sort((a, b) => a.at - b.at)
  let prev = 0
  const auto = own.map(({ s, at }) => {
    const step = { ...s, delay: at - prev }
    prev = at
    return step
  })
  return { auto, clicks: [] }
}

/**
 * Each linked step's fields written from its source (12.10), in place: `links` gives a
 * step's links (its params). One level only: a source that is itself linked, the step's own
 * element or an element without steps leave the field as its keyframes say.
 */
export function resolveLinks(timeline: Timeline, links: (s: Step) => Link[]): void {
  const linked = new Map<Step, Link[]>()
  const clicks = [timeline, ...(timeline.triggers ?? [])].flatMap((t) => t.clicks)
  for (const s of [...timeline.auto, ...clicks.flat(), ...(timeline.loops ?? [])]) {
    const list = links(s)
    if (list.length) linked.set(s, list)
  }
  if (!linked.size) return
  const chained = new Set([...linked.keys()].map((s) => s.id))
  // the page's clock (automatic sequence, camera, loops), and each click group's own
  const groups: { runs: { s: Step; at: number }[] }[] = [{ runs: stepRuns(timeline) }]
  clicks.forEach((steps) => {
    let at = 0
    groups.push({
      runs: steps.map((s) => {
        at += s.delay
        return { s, at }
      }),
    })
  })
  const r3 = (n: number) => Math.round(n * 1000) / 1000
  for (const [step, list] of linked) {
    const group = groups.find((g) => g.runs.some((r) => r.s === step))
    const at = group?.runs.find((r) => r.s === step)?.at
    if (!group || at === undefined) continue
    const usable = list.filter((l) => l.id !== step.id && !chained.has(l.id))
    if (!usable.length) continue
    if (!step.kf?.length) {
      const n = Math.max(2, Math.ceil((step.duration / 1000) * RATE))
      step.kf = Array.from({ length: n + 1 }, (_, i) => ({ o: i / n }))
      step.ease = 'linear'
      delete step.curve
    }
    const sources = new Map<string, Timeline>()
    for (const l of usable) {
      let source = sources.get(l.id)
      if (!source) sources.set(l.id, (source = alone(group.runs, l.id)))
      if (!source.auto.length) continue
      step.kf = step.kf.map((f) => {
        const st = sampleTimeline(source, at + f.o * step.duration).get(l.id)
        const v = (st?.[l.from] as number | undefined) ?? LINK_REST[l.from]
        return { ...f, [l.field]: r3(v * l.ratio + l.offset) } as typeof f & MotionFrame
      })
    }
  }
}
