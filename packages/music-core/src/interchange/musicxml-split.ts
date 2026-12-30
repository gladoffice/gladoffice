// SPDX-License-Identifier: Apache-2.0
// Measures longer than a bar can be (docs/spec/music/interchange.md, MusicXML).
import { onGrid, SLIP, typeBase } from './musicxml-notes'
import { child, number, value, type Xml } from './musicxml-xml'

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
  spans: Placed[]
  /** The source's own `<duration>`s decide the length before any cut, even one in silence. */
  end: number
  divisions: number
  /** its divisions change after its first note, so its pieces cannot count in one unit */
  mixed: boolean
}

function timeline(measure: Xml | undefined, divisions: number): Timeline {
  const nodes: Placed[] = []
  const spans: Placed[] = []
  let mixed = false
  let at = 0
  let last = 0
  let noteEnd = 0
  let forward = 0
  /** where the tuplet being read ends: one span of its unit from its first note */
  let tupletEnd = 0
  for (const node of measure?.children ?? []) {
    const ticks = (number(node, 'duration') * 48) / divisions
    if (node.name === 'backup' || node.name === 'forward') {
      if (node.name === 'backup') tupletEnd = 0
      else forward = Math.max(forward, at + ticks)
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
      const start = child(node, 'chord') && !child(node, 'grace') ? last : at
      const entry = { node, start, end: at }
      nodes.push(entry)
      if (start < at) spans.push(entry)
      continue
    }
    const ratio = child(node, 'time-modification')
    if (ratio && at > tupletEnd - SLIP) {
      const unit = typeBase(value(ratio, 'normal-type') || value(node, 'type')) ?? 4
      tupletEnd = at + (192 * number(ratio, 'normal-notes')) / unit
      spans.push({ node, start: at, end: tupletEnd })
    }
    const note = { node, start: at, end: at + ticks }
    nodes.push(note)
    spans.push(child(node, 'rest') ? { node, start: at, end: at } : note)
    last = at
    at += ticks
    noteEnd = Math.max(noteEnd, at)
  }
  return { nodes, spans, end: noteEnd || forward, divisions, mixed }
}

/** A mark on a note can change how it sounds if repeated on both sides of a tie. */
function plain({ node, start, end }: Placed) {
  return (
    onGrid(start) &&
    onGrid(end) &&
    node.children.every((c) =>
      /^(pitch|rest|duration|voice|type|dot|staff|stem|accidental|lyric)$/.test(c.name),
    )
  )
}

/** Prefer cuts between notes and outside tuplets, including within a long silence. */
function cutTimes(parts: Timeline[], length: number): number[] {
  // a tuplet's span may end far past the notes: a source can write a ratio longer than its bar
  if (length < LONGEST_BAR + SLIP || parts.some((part) => part.mixed)) return []
  const cuts: number[] = []
  let from = 0
  let place = 0
  let open = 0
  const fits = (to: number) => to - from < LONGEST_BAR + SLIP
  const reach = (to: number) => {
    if (!fits(to) && place > from) cuts.push((from = place))
    return fits(to)
  }
  /** on to `to`, from `open` on in silence */
  const rest = (to: number) => {
    reach(to)
    while (!fits(to) && open < from + LONGEST_BAR + SLIP) cuts.push((from += LONGEST_BAR))
  }
  const spans = parts.flatMap((part) => part.spans).sort((a, b) => a.start - b.start)
  for (const { start, end } of spans) {
    rest(start)
    if (start > open - SLIP) place = start
    if (!reach(end)) {
      const cut = spans.reduceRight(
        (at, span) =>
          span.start < at - SLIP && span.end > at + SLIP && !plain(span) ? span.start : at,
        from + LONGEST_BAR,
      )
      if (cut <= from || !onGrid(cut)) return []
      cuts.push((from = cut))
    }
    open = Math.max(open, end)
  }
  rest(length)
  return cuts
}

function pieces(measure: Xml, { nodes, divisions }: Timeline, cuts: number[]): Xml[] {
  return [0, ...cuts].map((from, k) => {
    const to = cuts[k] ?? Infinity
    const kids: Xml[] = []
    let at = from
    for (const { node, start, end } of nodes) {
      const closing = node.name === 'barline' && (node.attrs.location ?? 'right') === 'right'
      // the grace notes and marks at a cut lead into the next piece
      const own = closing ? to === Infinity : start < to - SLIP && (start > from - SLIP || !k)
      const overlaps = end > start && start < to - SLIP && end > from + SLIP
      if (!own && !overlaps) continue
      const begin = closing ? at : Math.max(start, from)
      const move = ((begin - at) * divisions) / 48
      if (Math.abs(move) > 1e-6) kids.push(timed(move < 0 ? 'backup' : 'forward', Math.abs(move)))
      at = begin
      if (overlaps && (start < from - SLIP || end > to + SLIP)) {
        at = Math.min(end, to)
        // a word is sung once, on the first piece
        const gone = ['duration', 'type', 'dot', ...(start < from - SLIP ? ['lyric'] : [])]
        const kept = node.children.filter((c) => !gone.includes(c.name))
        const { children } = timed('', ((at - begin) * divisions) / 48)
        if (end > to + SLIP && child(node, 'pitch'))
          children.push({ name: 'tie', attrs: { type: 'start' }, text: '', children: [] })
        kids.push({ ...node, children: [...kept, ...children] })
        continue
      }
      kids.push(node)
      if (end > start && !child(node, 'chord')) at = end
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
export function splitLongMeasures(parts: Xml[][], split: (index: number, count: number) => void) {
  const out = parts.map(() => ({ measures: [] as Xml[], ticks: [] as number[] }))
  let lines = parts.map((): Timeline => timeline(undefined, 1))
  for (let mi = 0; mi < Math.max(...parts.map((measures) => measures.length)); mi++) {
    lines = parts.map((measures, p) => timeline(measures[mi], lines[p]!.divisions))
    const end = Math.max(...lines.map((line) => line.end))
    const cuts = cutTimes(lines, end)
    const lengths = [...cuts, end].map((to, i) => to - (cuts[i - 1] ?? 0))
    if (cuts.length) split(mi, cuts.length + 1)
    for (const [p, measures] of parts.entries()) {
      const measure = measures[mi]
      if (!measure) continue
      const line = lines[p]!
      out[p]!.measures.push(...(cuts.length ? pieces(measure, line, cuts) : [measure]))
      out[p]!.ticks.push(...(cuts.length ? lengths : [line.end]))
    }
  }
  return out
}
