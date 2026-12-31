// SPDX-License-Identifier: Apache-2.0
/**
 * `stretchRhythm`: double or halve every note value and re-bar the music, the time
 * signature and the tempo kept (docs/spec/music/format-ops.md, Song ops; Bar integrity).
 */
import { OpError } from '@gladoffice/platform/op-catalog'
import { rampBars } from '../arrange-tempo'
import { MAX_BARS } from '../file'
import {
  DURATION_BASES,
  TICKS_PER_WHOLE,
  barTicks,
  clone,
  durationFor,
  durationTicks,
  notesTracks,
  rests,
  sectionContexts,
  timeVoice,
  validDuration,
  voiceEvents,
  voiceOf,
  voiceTicks,
  type Bar,
  type BarContext,
  type ChordSlot,
  type TimeSig,
  type Duration,
  type DurationBase,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type VoiceNo,
} from '../model'
import { mapBarCurves, setBarCurve } from '../curves'
import { pieces, takeTicks } from '../voice-edit'
import type { MusicOp } from './schemas'
import { describeDuration, findBar, findSection } from './helpers'
import { rejected } from './catalog'

type Factor = 2 | 0.5
/** A run of original bars and the new bars it becomes. */
interface Group {
  /** indexes into the range's bars */
  from: number
  count: number
  bars: Bar[]
  /** each new bar's length in ticks */
  ticks: number[]
}

const END_MARKS = ['repeatEnd', 'jump', 'fine', 'toCoda'] as const

/** What a bar's start holds that moves to the new bar where it now starts (a ramp's length is set later). */
function startMarks(bar: Bar): Partial<Bar> {
  const {
    notes: _notes,
    chords: _chords,
    tempo: _tempo,
    tempoAt: _tempoAt,
    partial: _partial,
    ending: _ending,
    patterns: _patterns,
    curves: _curves,
    repeatEnd: _repeatEnd,
    jump: _jump,
    fine: _fine,
    toCoda: _toCoda,
    // kept MusicXML elements stand at a tick of the old bar, which no new bar has: they go
    // (score-model.md, Kept MusicXML elements)
    extra: _extra,
    ...rest
  } = clone(bar)
  return rest
}
function endMarks(bar: Bar): Partial<Bar> {
  const out: Partial<Bar> = {}
  for (const key of END_MARKS) if (bar[key] !== undefined) Object.assign(out, { [key]: bar[key] })
  return out
}
/** Marks of every bar the old one covers: its ending and its pattern overrides. */
function spanMarks(bar: Bar): Partial<Bar> {
  return {
    ...(bar.ending ? { ending: [...bar.ending] } : {}),
    ...(bar.patterns ? { patterns: clone(bar.patterns) } : {}),
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A doubled bar: two bars of its length, or a pickup of twice its length (a full bar first or last). */
function doubled(bar: Bar, context: BarContext, first: boolean): Group['ticks'] {
  const full = barTicks(context.timeSig)
  const total = context.ticks * 2
  if (total <= full) return [total]
  const whole = Math.floor(total / full)
  const left = total - whole * full
  const fulls: number[] = Array(whole).fill(full)
  if (!left) return fulls
  return first && bar.partial !== undefined ? [left, ...fulls] : [...fulls, left]
}

/** Two bars that may merge into one when halving: nothing the second's start holds is lost. */
function pairs(a: Bar, b: Bar, ca: BarContext, cb: BarContext): boolean {
  return (
    a.partial === undefined &&
    b.partial === undefined &&
    ca.ticks === cb.ticks &&
    same(ca.timeSig, cb.timeSig) &&
    END_MARKS.every((key) => a[key] === undefined) &&
    !b.key &&
    !b.timeSig &&
    !b.ramp &&
    !b.repeatStart &&
    !b.segno &&
    !b.coda &&
    !b.clefs &&
    !(a.ramp && b.tempo !== undefined) &&
    same(a.ending, b.ending) &&
    same(a.patterns, b.patterns)
  )
}

/**
 * The new bars of a range, in groups of the old bars they come from. `rampEnds` holds the
 * range's bars a ramp ends in: halving never pairs one with the next, so the ramp still
 * ends at a bar line. `ramped`: every bar playback spreads a ramp over.
 */
function plan(
  bars: Bar[],
  contexts: BarContext[],
  factor: Factor,
  atStart: boolean,
  rampEnds: Set<number>,
  ramped: Set<number>,
): Group[] {
  const groups: Group[] = []
  for (let k = 0; k < bars.length;) {
    const bar = bars[k]!
    const context = contexts[k]!
    if (factor === 2) {
      const ticks = doubled(bar, context, atStart && k === 0)
      const made = ticks.map((_, i) => ({
        notes: {},
        ...(i === 0 ? startMarks(bar) : {}),
        ...spanMarks(bar),
        ...(i === ticks.length - 1 ? endMarks(bar) : {}),
      }))
      groups.push({ from: k, count: 1, bars: made, ticks })
      k++
      continue
    }
    const next = bars[k + 1]
    const count = next && !rampEnds.has(k) && pairs(bar, next, context, contexts[k + 1]!) ? 2 : 1
    const last = bars[k + count - 1]!
    // a pickup halves; so does a bar under a ramp, left alone: rests after its music would
    // lengthen the ramp
    const half = bar.partial !== undefined || (count === 1 && ramped.has(k))
    if (half && context.ticks % 2)
      throw new OpError(`a bar of ${context.ticks} ticks cannot be halved`, 'op_rejected')
    const length = half ? context.ticks / 2 : context.ticks
    groups.push({
      from: k,
      count,
      bars: [
        {
          notes: {},
          ...startMarks(bar),
          ...spanMarks(bar),
          ...endMarks(last),
          ...(bar.partial !== undefined ? { partial: length } : {}),
        },
      ],
      ticks: [length],
    })
    k += count
  }
  // a new bar whose length is not its time signature's is a pickup or an irregular bar
  for (const group of groups) {
    const full = barTicks(contexts[group.from]!.timeSig)
    group.bars.forEach((bar, i) => {
      if (group.ticks[i] !== full) bar.partial = group.ticks[i]!
      else delete bar.partial
    })
  }
  return groups
}

/** A written value doubled or halved; undefined when it cannot be written. */
function scaledDuration(dur: Duration, factor: Factor): Duration | undefined {
  const base = dur.base / factor
  if (!DURATION_BASES.includes(base as DurationBase)) return undefined
  const out: Duration = { base: base as DurationBase, ...(dur.dots ? { dots: dur.dots } : {}) }
  return validDuration(out) ? out : undefined
}

/**
 * A plain event at twice its length: one value when one is written so, else whole notes
 * tied to what is left, so the bar lines cut it at wholes (a whole doubled is two wholes).
 */
function doubledPieces(event: NoteEvent, where: string): NoteEvent[] {
  const ticks = durationTicks(event.dur) * 2
  const out: NoteEvent[] = []
  if (durationFor(ticks)) out.push(...pieces(event, ticks, { head: true, tail: true, tie: 'keep' }))
  else {
    let left = ticks
    for (let head = true; left > TICKS_PER_WHOLE; head = false, left -= TICKS_PER_WHOLE)
      out.push(...pieces(event, TICKS_PER_WHOLE, { head, tail: false, tie: 'out' }))
    out.push(...pieces(event, left, { head: false, tail: true, tie: 'keep' }))
  }
  // a two-note tremolo's first note must stay one note, next to its partner
  if (event.trem?.pair && out.length > 1) throw tremoloAcross(where)
  return out
}
const tremoloAcross = (where: string) =>
  new OpError(
    `a two-note tremolo in ${where} would be split across a bar line; change it first`,
    'op_rejected',
  )

/** One voice of a group's old bars as one flow, every value scaled. */
function scaleVoice(events: NoteEvent[], factor: Factor, where: string): NoteEvent[] {
  const timed = timeVoice(events)
  // the second note of a two-note tremolo: the voice's next note after a pair's first
  let partner = false
  return events.flatMap((source, i) => {
    const event = clone(source)
    const second = partner && !event.grace
    if (!event.grace) partner = !!event.trem?.pair
    if (event.pedalAt) event.pedalAt = event.pedalAt.map((p) => ({ ...p, at: p.at * factor }))
    const dur = scaledDuration(event.dur, factor)
    const fixed = event.grace || timed[i]!.group !== undefined || factor === 0.5
    if (!fixed) {
      const pieces = doubledPieces(event, where)
      if (second && pieces.length > 1) throw tremoloAcross(where)
      return pieces
    }
    if (!dur)
      throw new OpError(
        factor === 0.5
          ? `a ${describeDuration(event.dur)} in ${where} cannot be halved: the shortest value is a 64th`
          : `a whole note in a tuplet or a grace note in ${where} cannot be doubled: the longest value is a whole note`,
        'op_rejected',
      )
    event.dur = dur
    if (event.tuplet) {
      const unit = event.tuplet.unit / factor
      if (!DURATION_BASES.includes(unit as DurationBase))
        throw new OpError(
          `the tuplet in ${where} cannot be ${factor === 2 ? 'doubled' : 'halved'}`,
          'op_rejected',
        )
      event.tuplet = { ...event.tuplet, unit: unit as DurationBase }
    }
    return [event]
  })
}

/** Sustain pedal marks past the end of a piece go on to the next note, in the flow's own ticks. */
function carryPedals(flow: NoteEvent[]): void {
  const timed = timeVoice(flow)
  flow.forEach((event, i) => {
    const ticks = timed[i]!.ticks
    if (!event.pedalAt || event.grace || timed[i]!.group !== undefined) return
    const late = event.pedalAt.filter((p) => p.at >= ticks)
    if (!late.length) return
    const keep = event.pedalAt.filter((p) => p.at < ticks)
    if (keep.length) event.pedalAt = keep
    else delete event.pedalAt
    const next = flow.slice(i + 1).find((e) => !e.grace)
    if (!next) return
    for (const p of late) {
      if (p.at === ticks) next.pedal = p.pedal
      else (next.pedalAt ??= []).push({ ...p, at: p.at - ticks })
    }
    next.pedalAt?.sort((a, b) => a.at - b.at)
  })
}

/** a rest with nothing on it but its voice */
const plainRest = (e: NoteEvent) =>
  e.pitch === null && Object.keys(e).every((k) => k === 'pitch' || k === 'dur' || k === 'voice')

/** A voice's events, and the grace notes after its last note (they go with the next note). */
function splitTrailing(events: NoteEvent[]): [NoteEvent[], NoteEvent[]] {
  let end = events.length
  while (end > 0 && events[end - 1]!.grace) end--
  return [events.slice(0, end), events.slice(end)]
}
/** A voice filled with rests to `length`; trailing grace notes stay after the rests. */
function padTo(events: NoteEvent[], length: number): NoteEvent[] {
  const [body, trailing] = splitTrailing(events)
  const ticks = voiceTicks(body)
  return ticks < length ? [...body, ...rests(length - ticks), ...trailing] : events
}

/**
 * Re-bar one track of a group: each voice's scaled flow (every old bar filled to its
 * length first) is cut into the new bars. Nothing is cut away: grace notes after the last
 * note move on, an overfull old bar, a tie into padding rests and a two-note tremolo
 * across a bar line are refused.
 */
function rebarTrack(
  trackId: string,
  olds: Bar[],
  lengths: number[],
  group: Group,
  factor: Factor,
  where: (k: number) => string,
): void {
  // the voices the old bars write (voice 1 too only when written: a track of voices 2 to
  // 8 alone gets no padding voice that could pass the bar's event limit)
  const voices = new Set<VoiceNo>(olds.flatMap((bar) => (bar.notes[trackId] ?? []).map(voiceOf)))
  const perBar: NoteEvent[][] = group.bars.map(() => [])
  for (const voice of voices) {
    const flow = olds.flatMap((bar, k) => {
      const own = voiceEvents(bar.notes[trackId] ?? [], voice)
      const ticks = voiceTicks(own)
      if (ticks > lengths[k]!)
        throw new OpError(
          `${where(k)} is fuller than its time signature; fix the bar first`,
          'op_rejected',
        )
      const last = splitTrailing(own)[0].at(-1)
      if (ticks < lengths[k]! && last?.pitch != null && last.tie) throw tiedIntoRests(where(k))
      return padTo(scaleVoice(own, factor, where(k)), lengths[k]! * factor)
    })
    // both notes of a two-note tremolo stay in one new bar
    const timed = timeVoice(flow)
    const lines: number[] = []
    group.ticks.slice(0, -1).reduce((at, ticks) => (lines.push(at + ticks), at + ticks), 0)
    flow.forEach((event, i) => {
      if (event.grace || !event.trem?.pair) return
      const next = timed.slice(i + 1).find((t) => !t.event.grace)
      const end = next ? next.start + next.ticks : timed[i]!.start + timed[i]!.ticks
      // (a tuplet's ticks add up with rounding error: a hair's breadth is no crossing)
      const within = (line: number) => line > timed[i]!.start + 1e-6 && line < end - 1e-6
      if (lines.some(within)) throw tremoloAcross(where(0))
    })
    let rest = flow
    const chunks = group.ticks.map((room) => {
      const taken = takeTicks(rest, room)
      if (taken.lost)
        throw new OpError(`a tuplet would cross a bar line in ${where(0)}`, 'op_rejected')
      rest = taken.rest
      return taken.chunk
    })
    const filled = chunks.map((chunk, i) => {
      const [body] = splitTrailing(chunk)
      const last = body.at(-1)
      if (last?.trem?.pair) throw tremoloAcross(where(0))
      if (voiceTicks(body) < group.ticks[i]! && last?.pitch != null && last.tie)
        throw tiedIntoRests(where(group.count - 1))
      return padTo(chunk, group.ticks[i]!)
    })
    // what is left is grace notes after the last note: they stay at the end, as written
    filled.at(-1)!.push(...rest)
    carryPedals(filled.flat())
    // every voice an old bar had stays, its written rests too
    filled.forEach((events, i) => {
      for (const e of events) {
        if (voice === 1) delete e.voice
        else e.voice = voice
      }
      perBar[i]!.push(...events)
    })
  }
  // written rests stay written; a track no old bar had stays out
  const written = olds.some((bar) => bar.notes[trackId])
  group.bars.forEach((bar, i) => {
    const events = perBar[i]!
    if (events.length && (written || !events.every(plainRest))) bar.notes[trackId] = events
  })
}

const tiedIntoRests = (where: string) =>
  new OpError(
    `a note tied over the bar line in ${where} would be followed by rests; change the tie first`,
    'op_rejected',
  )

/** Where a tick of the group's flow lands: the new bar and the ticks into it. */
function locate(group: Group, at: number): { bar: number; rel: number } {
  let start = 0
  for (let i = 0; i < group.ticks.length; i++) {
    if (at < start + group.ticks[i]! || i === group.ticks.length - 1)
      return { bar: i, rel: at - start }
    start += group.ticks[i]!
  }
  return { bar: 0, rel: at }
}

/** The points of volume and pan curves move with the music; of two on one tick the later holds. */
function moveCurves(group: Group, olds: Bar[], contexts: BarContext[], factor: Factor): void {
  let start = 0
  olds.forEach((old, k) => {
    mapBarCurves(old, (points, track, name) => {
      for (const { at, value } of points) {
        const { bar, rel } = locate(group, Math.floor((start + at) * factor))
        const target = group.bars[bar]!
        const before = target.curves?.[track]?.[name] ?? []
        const rest = before.filter((p) => p.at !== rel)
        setBarCurve(target, track, name, [...rest, { at: rel, value }])
      }
      return points
    })
    start += contexts[k]!.ticks
  })
}

/**
 * Tempo changes move with the music. Halving can put one between two ticks; it moves to
 * the tick before (the file keeps whole ticks), and of two on one tick the later holds.
 */
function moveTempos(group: Group, olds: Bar[], contexts: BarContext[], factor: Factor): void {
  let start = 0
  olds.forEach((old, k) => {
    const tempos = [
      ...(old.tempo !== undefined ? [{ at: 0, bpm: old.tempo }] : []),
      ...(old.tempoAt ?? []),
    ]
    for (const tempo of tempos) {
      const place = locate(group, Math.floor((start + tempo.at) * factor))
      const target = group.bars[place.bar]!
      // a mid-bar tempo snapped onto a bar's start stays mid-bar, at its first tick: as a
      // bar tempo it would start a ramp of that bar the original change cut short
      const rel = place.rel === 0 && tempo.at > 0 && target.ramp ? 1 : place.rel
      if (rel === 0) target.tempo = tempo.bpm
      else {
        target.tempoAt = (target.tempoAt ?? []).filter((t) => t.at !== rel)
        target.tempoAt.push({ at: rel, bpm: tempo.bpm })
        target.tempoAt.sort((a, b) => a.at - b.at)
      }
    }
    start += contexts[k]!.ticks
  })
}

/** A chord symbol at its new place in the range's flow of ticks. */
interface ChordAt {
  at: number
  chord: ChordSlot
  /** on its old bar's last beat */
  last: boolean
}
/**
 * Chord symbols on the new bars of a range: on their beat, or the next beat (the next
 * bar's first past a bar's last); two on one beat are refused.
 */
function placeChords(
  made: Bar[],
  ticks: number[],
  sigs: TimeSig[],
  chords: ChordAt[],
  where: (bar: number) => string,
  /** the section's bar after the range: a chord past the range's last beat goes there */
  after?: Bar,
): void {
  if (!chords.length) return
  const targets = after ? [...made, after] : made
  const starts: number[] = []
  ticks.reduce((at, length) => (starts.push(at), at + length), 0)
  for (const { at, chord, last } of chords) {
    // the last bar starting at or before `at`, by halves
    let bar = 0
    for (let high = made.length - 1; bar < high;) {
      const mid = (bar + high + 1) >> 1
      if (starts[mid]! <= at) bar = mid
      else high = mid - 1
    }
    const rel = at - starts[bar]!
    let beat = Math.ceil(rel / (TICKS_PER_WHOLE / sigs[bar]![1]) - 1e-9)
    const past = (b: number, n: number) =>
      n >= sigs[b]![0] || (n * TICKS_PER_WHOLE) / sigs[b]![1] >= ticks[b]!
    if (past(bar, beat)) {
      if (bar < targets.length - 1) {
        bar++
        beat = 0
      } else if (last)
        // a turnaround on the old bar's last beat takes the new bar's last beat
        beat = Math.min(sigs[bar]![0] - 1, Math.floor(rel / (TICKS_PER_WHOLE / sigs[bar]![1])))
      // past the section's last beat there is no next beat to move it to
      else
        throw new OpError(
          `the chord symbol ${chord.symbol} would fall between beats at the end of ${where(bar)}; move it to a beat or halve a range that ends earlier`,
          'op_rejected',
        )
    }
    const list = (targets[bar]!.chords ??= [])
    if (list.some((c) => c.beat === beat + 1))
      throw new OpError(
        `two chord symbols would land on beat ${beat + 1} of ${where(bar)}`,
        'op_rejected',
      )
    list.push({ ...chord, beat: beat + 1 })
    list.sort((a, b) => a.beat - b.beat)
  }
}

/** Double or halve bars `from` to `to` (1-based) of a section; returns the new bar count. */
function stretchBars(
  doc: MusicDoc,
  section: Section,
  from: number,
  to: number,
  factor: Factor,
): number {
  const contexts = sectionContexts(doc, section).slice(from - 1, to)
  const olds = section.bars.slice(from - 1, to)
  const inside = olds.findIndex((bar) => bar.ramp?.at !== undefined)
  if (inside >= 0)
    throw new OpError(
      `${section.name} bar ${from + inside}: a ramp that starts inside a bar cannot be stretched; move it to the bar's start first`,
      'op_rejected',
    )
  // the bars of the range a ramp ends in at its bar line, the ramp started in the range or
  // before it: a later bar tempo or ramp ends it at the bar before; one cut inside a bar
  // (tempoAt) moves with the music and asks nothing
  const rampEnds = new Set<number>()
  const ramped = new Set<number>()
  section.bars.forEach((bar, i) => {
    if (!bar.ramp) return
    // playback spreads a ramp over all its written bars, cut or not: its written last bar
    // halves alone, so the rate before a cut stays the same
    const written = i + rampBars(section.bars, i) - 1
    rampEnds.add(written - (from - 1))
    for (let j = i; j <= written; j++) ramped.add(j - (from - 1))
    for (let j = i; j <= written; j++) {
      const at = section.bars[j]!
      if (at.tempoAt?.length) return
      if (j > i && (at.tempo !== undefined || at.ramp)) {
        rampEnds.add(j - 1 - (from - 1))
        return
      }
    }
  })
  const groups = plan(olds, contexts, factor, from === 1, rampEnds, ramped)
  const made = groups.flatMap((g) => g.bars)
  if (section.bars.length - olds.length + made.length > MAX_BARS)
    throw new OpError(`a section keeps at most ${MAX_BARS} bars`, 'op_rejected')
  const chords: ChordAt[] = []
  // each group's first new bar, as an index of `made`, and its first tick in the range
  let first = 0
  let start = 0
  const firsts = groups.map((group) => {
    const own = olds.slice(group.from, group.from + group.count)
    const ownContexts = contexts.slice(group.from, group.from + group.count)
    const lengths = ownContexts.map((c) => c.ticks)
    const where = (k: number) => `${section.name} bar ${from + group.from + k}`
    for (const track of notesTracks(doc)) rebarTrack(track.id, own, lengths, group, factor, where)
    moveTempos(group, own, ownContexts, factor)
    moveCurves(group, own, ownContexts, factor)
    let rel = 0
    own.forEach((old, k) => {
      const beat = TICKS_PER_WHOLE / ownContexts[k]!.timeSig[1]
      for (const chord of old.chords ?? [])
        chords.push({
          at: start + (rel + (chord.beat - 1) * beat) * factor,
          chord,
          last: chord.beat === ownContexts[k]!.timeSig[0],
        })
      rel += lengths[k]!
    })
    const at = first
    first += group.bars.length
    start += group.ticks.reduce((a, b) => a + b, 0)
    return at
  })
  placeChords(
    made,
    groups.flatMap((g) => g.ticks),
    groups.flatMap((g) => g.bars.map(() => contexts[g.from]!.timeSig)),
    chords,
    (bar) => `${section.name} bar ${from + bar}`,
    section.bars[to],
  )
  // where each old bar of the section is now: its first and last new bar
  const delta = made.length - olds.length
  const span = (i: number): [number, number] => {
    if (i < from - 1) return [i, i]
    if (i > to - 1) return [i + delta, i + delta]
    const g = groups.findIndex((x) => i - (from - 1) < x.from + x.count)
    return [from - 1 + firsts[g]!, from - 1 + firsts[g]! + groups[g]!.bars.length - 1]
  }
  const length = section.bars.length
  const ramps = section.bars.flatMap((bar, i) => (bar.ramp ? [{ i, ramp: bar.ramp }] : []))
  section.bars.splice(from - 1, olds.length, ...made)
  // a ramp over any part of the range lasts as many bars as the music it covers now
  for (const { i, ramp } of ramps) {
    const last = Math.min(i + ramp.bars - 1, length - 1)
    const bars = span(last)[1] - span(i)[0] + 1 + (i + ramp.bars - 1 - last)
    if (bars > 512)
      throw new OpError(
        `the ramp from ${section.name} bar ${span(i)[0] + 1} would last more than 512 bars`,
        'op_rejected',
      )
    section.bars[span(i)[0]]!.ramp = { ...ramp, bars: Math.max(1, bars) }
  }
  return made.length
}

/**
 * A failure of the re-barring itself (a bar length off the 64th grid that a split cannot
 * write) is the op's refusal, never an error out of the batch.
 */
function refused<T>(work: () => T): T {
  try {
    return work()
  } catch (err) {
    if (err instanceof OpError || !(err instanceof Error)) throw err
    throw new OpError(`the note values cannot be changed here (${err.message})`, 'op_rejected')
  }
}

/**
 * `stretchRhythm` (docs/spec/music/format-ops.md, Song ops).
 * @public ops.ts loads this module in a Promise.all, where knip cannot follow it
 */
export function stretchRhythm(
  doc: MusicDoc,
  op: Extract<MusicOp, { op: 'stretchRhythm' }>,
): string {
  const factor = op.factor as Factor
  const verb = factor === 2 ? 'doubled' : 'halved'
  if (op.section === undefined) {
    if (op.bar !== undefined || op.toBar !== undefined)
      throw rejected('give section with bar and toBar', op.op)
    const before = doc.sections.reduce((n, s) => n + s.bars.length, 0)
    let after = 0
    for (const section of doc.sections)
      after += refused(() => stretchBars(doc, section, 1, section.bars.length, factor))
    return `note values ${verb}: ${before} bars became ${after}`
  }
  const section = findSection(doc, op.section)
  const from = op.bar ?? 1
  const to = op.toBar ?? (op.bar === undefined ? section.bars.length : from)
  findBar(section, from)
  findBar(section, to)
  if (to < from) throw rejected('toBar comes before bar', op.op)
  const count = refused(() => stretchBars(doc, section, from, to, factor))
  return `${section.name} bars ${from}-${to}: note values ${verb}, now bars ${from}-${from + count - 1}`
}
