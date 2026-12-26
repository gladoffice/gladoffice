// SPDX-License-Identifier: Apache-2.0
// Measures longer than a bar can be (docs/spec/music/interchange.md, MusicXML).
import { SLIP, typeBase } from './musicxml-notes'
import { child, descendants, number, value, type Xml } from './musicxml-xml'

/** the longest bar the format holds: 16 whole notes, in ticks */
export const LONGEST_BAR = 16 * 192

/** a child of a measure at its time; `end` past `start` only for what lasts */
interface Placed {
  node: Xml
  start: number
  end: number
}
interface Timeline {
  nodes: Placed[]
  /** where a note or tuplet group starts and ends; a rest ends where it starts, for it may be cut */
  spans: [start: number, end: number, tuplet?: true][]
  divisions: number
  /** its divisions change after its first note, so its pieces cannot count in one unit */
  mixed: boolean
}

function timeline(measure: Xml | undefined, divisions: number): Timeline {
  const nodes: Placed[] = []
  const spans: Timeline['spans'] = []
  let mixed = false
  let at = 0
  let last = 0
  /** where the tuplet being read ends: one span of its unit from its first note */
  let tupletEnd = 0
  for (const node of measure?.children ?? []) {
    const ticks = (number(node, 'duration') * 48) / divisions
    if (node.name === 'backup' || node.name === 'forward') {
      if (node.name === 'backup') tupletEnd = 0
      at = Math.max(0, at + (node.name === 'backup' ? -ticks : ticks))
      continue
    }
    if (node.name === 'attributes') {
      const next = number(node, 'divisions', divisions)
      mixed ||= next !== divisions && spans.length > 0
      divisions = next
    }
    const lasts = node.name === 'note' && !child(node, 'grace') && !child(node, 'chord')
    if (!lasts) {
      nodes.push({
        node,
        start: child(node, 'chord') && !child(node, 'grace') ? last : at,
        end: at,
      })
      continue
    }
    const ratio = child(node, 'time-modification')
    if (ratio && at > tupletEnd - SLIP) {
      const unit = typeBase(value(ratio, 'normal-type') || value(node, 'type')) ?? 4
      tupletEnd = at + (192 * number(ratio, 'normal-notes')) / unit
      spans.push([at, tupletEnd, true])
    }
    nodes.push({ node, start: at, end: at + ticks })
    spans.push([at, child(node, 'rest') ? at : at + ticks])
    last = at
    at += ticks
  }
  return { nodes, spans, divisions, mixed }
}

/** Where to cut a measure of every part: where no note sounds, else at the longest bar with the held
 * notes tied, but never in a tuplet; none when it fits or no place is left. */
function cutTimes(parts: Timeline[]): number[] {
  if (parts.some((part) => part.mixed)) return []
  const cuts: number[] = []
  let from = 0
  let place = 0
  let open = 0
  let groupStart = 0
  let groupEnd = 0
  const fits = (to: number) => to - from < LONGEST_BAR + SLIP
  const spans = parts.flatMap((part) => part.spans).sort((a, b) => a[0] - b[0])
  const last = Math.max(0, ...parts.flatMap((part) => part.nodes.map((n) => n.end)))
  spans.push([last, last])
  for (const [start, end, tuplet] of spans) {
    while (!fits(start)) {
      // Prefer a break in all voices. Only a tuplet must stay whole.
      const cut = place > from ? place : fits(groupEnd) ? from + LONGEST_BAR : groupStart
      if (cut <= from) return []
      cuts.push((from = cut))
    }
    if (start > open - SLIP) place = start
    if (tuplet) {
      if (start > groupEnd - SLIP) groupStart = start
      groupEnd = Math.max(groupEnd, end)
    }
    open = Math.max(open, end)
  }
  return cuts
}

const HELD = ['pitch', 'unpitched', 'instrument', 'voice', 'staff', 'chord', 'rest', 'cue', 'tie']

function pieces(measure: Xml, { nodes, divisions }: Timeline, cuts: number[]): Xml[] {
  return [0, ...cuts].map((from, k) => {
    const to = cuts[k] ?? Infinity
    const kids: Xml[] = []
    let at = from
    for (const { node, start, end } of nodes) {
      const closing = node.name === 'barline' && (node.attrs.location ?? 'right') === 'right'
      // the grace notes and marks at a cut lead into the next piece
      const own = closing ? to === Infinity : start < to - SLIP && (start > from - SLIP || !k)
      const continued = start < from - SLIP && end > from + SLIP
      if (!own && !continued) continue
      const begin = closing ? at : Math.max(start, from)
      const move = ((begin - at) * divisions) / 48
      if (Math.abs(move) > 1e-6) kids.push(timed(move < 0 ? 'backup' : 'forward', Math.abs(move)))
      const finish = Math.min(end, to)
      at = closing || child(node, 'chord') ? begin : finish
      const continues = end > to + SLIP
      if (continued || continues) {
        const kept = node.children.filter(({ name }) =>
          continued ? HELD.includes(name) : !['duration', 'type', 'dot'].includes(name),
        )
        if (continued)
          for (const tied of descendants(node, 'tied')) kept.push({ ...tied, name: 'tie' })
        if (continues && !child(node, 'rest'))
          kept.push({ name: 'tie', attrs: { type: 'start' }, text: '', children: [] })
        const { children } = timed('', ((finish - begin) * divisions) / 48)
        kids.push({ ...node, children: [...kept, ...children] })
      } else kids.push(node)
    }
    // implicit: irregular by declaration, so its length is not reported again
    return { ...measure, attrs: { ...measure.attrs, implicit: 'yes' }, children: kids }
  })
}

const timed = (name: string, duration: number): Xml => ({
  name,
  attrs: {},
  text: '',
  children: [{ name: 'duration', attrs: {}, text: String(duration), children: [] }],
})

/**
 * The parts' measures, each one longer than a bar can be (chant is often one measure) split at
 * the same times in every part. One with no such time stays as it is.
 */
export function splitLongMeasures(
  parts: Xml[][],
  split: (index: number, count: number) => void,
): Xml[][] {
  const out = parts.map((): Xml[] => [])
  let lines = parts.map((): Timeline => timeline(undefined, 1))
  for (let mi = 0; mi < Math.max(...parts.map((measures) => measures.length)); mi++) {
    lines = parts.map((measures, p) => timeline(measures[mi], lines[p]!.divisions))
    const cuts = cutTimes(lines)
    if (cuts.length) split(mi, cuts.length + 1)
    for (const [p, measures] of parts.entries()) {
      const measure = measures[mi]
      if (measure) out[p]!.push(...(cuts.length ? pieces(measure, lines[p]!, cuts) : [measure]))
    }
  }
  return out
}
