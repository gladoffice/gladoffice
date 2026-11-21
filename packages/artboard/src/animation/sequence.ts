// SPDX-License-Identifier: Apache-2.0
// Steps in sequence on one element (docs/spec/motion/custom-motion-extras.md, 12.12): an
// emphasis that moves only fields an earlier-starting step of its element already moves waits
// at that step's frames, not at its own first frame (`Step.fwd`: the player fills it forwards
// only, the sampler leaves it out until it starts).
import type { Step } from './timeline-types'

const keyOf = (s: Step) => (s.paragraph == null ? s.id : `${s.id}#${s.paragraph}`)

/** the frame fields a step's keyframes name */
const fieldsOf = (s: Step) =>
  new Set((s.kf ?? []).flatMap((f) => Object.keys(f)).filter((k) => k !== 'o'))

/** marks `fwd` on the automatic steps that follow another step on all their fields */
export function sequenceSteps(auto: Step[]): void {
  let start = 0
  const runs = auto.map((s) => ({ s, at: (start += s.delay) }))
  const sorted = [...runs].sort((a, b) => a.at - b.at)
  const owned = new Map<string, { at: number; fields: Set<string> }[]>()
  for (const { s, at } of sorted) {
    const fields = fieldsOf(s)
    const key = keyOf(s)
    const before = (owned.get(key) ?? []).filter((o) => o.at < at)
    const plain = s.kind === 'emphasis' && !s.add && !s.parts && !s.seg && !s.pieces
    if (plain && fields.size && [...fields].every((f) => before.some((o) => o.fields.has(f))))
      s.fwd = true
    if (fields.size) owned.set(key, [...(owned.get(key) ?? []), { at, fields }])
  }
}

/**
 * The automatic steps of element `id` that move a field an earlier-starting step of it moves
 * while also moving one no earlier step moves: before they start they show their first frame
 * over the earlier step (fill-mode both). Each with the shared and the new fields.
 */
export function sequenceClashes(
  auto: Step[],
  id: string,
): { index: number; shared: string[]; fresh: string[] }[] {
  let start = 0
  const runs = auto.map((s) => ({ s, at: (start += s.delay) }))
  const mine = runs.filter((r) => r.s.id === id && r.s.paragraph == null)
  return mine.flatMap(({ s, at }, index) => {
    if (s.fwd || s.add || s.kind !== 'emphasis') return []
    const earlier = new Set(
      mine.filter((o) => o.at < at && !o.s.add).flatMap((o) => [...fieldsOf(o.s)]),
    )
    const fields = [...fieldsOf(s)]
    const shared = fields.filter((f) => earlier.has(f))
    const fresh = fields.filter((f) => !earlier.has(f))
    return shared.length && fresh.length ? [{ index, shared, fresh }] : []
  })
}
