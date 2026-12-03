// SPDX-License-Identifier: Apache-2.0
/**
 * `stretchRhythm`: double or halve every note value and re-bar the music, the time
 * signature and the tempo kept (docs/spec/music/format-ops.md, Song ops; Bar integrity).
 */
import { OpError } from '@gladoffice/platform/op-catalog'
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
  voicesIn,
  type Bar,
  type BarContext,
  type Duration,
  type DurationBase,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type VoiceNo,
} from '../model'
import { cutToBar, pieces, takeTicks } from '../voice-edit'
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

/** What a bar's start holds that moves to the new bar where it now starts. */
function startMarks(bar: Bar, factor: Factor): Partial<Bar> {
  const {
    notes: _notes,
    chords: _chords,
    tempo: _tempo,
    tempoAt: _tempoAt,
    partial: _partial,
    ending: _ending,
    patterns: _patterns,
    repeatEnd: _repeatEnd,
    jump: _jump,
    fine: _fine,
    toCoda: _toCoda,
    ramp,
    ...rest
  } = clone(bar)
  return {
    ...rest,
    ...(ramp
      ? { ramp: { bpm: ramp.bpm, bars: Math.min(512, Math.max(1, Math.ceil(ramp.bars * factor))) } }
      : {}),
  }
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
    !(a.ramp && b.tempo !== undefined) &&
    same(a.ending, b.ending) &&
    same(a.patterns, b.patterns)
  )
}

/** The new bars of a range, in groups of the old bars they come from. */
function plan(bars: Bar[], contexts: BarContext[], factor: Factor, atStart: boolean): Group[] {
  const groups: Group[] = []
  for (let k = 0; k < bars.length;) {
    const bar = bars[k]!
    const context = contexts[k]!
    if (factor === 2) {
      const ticks = doubled(bar, context, atStart && k === 0)
      const made = ticks.map((_, i) => ({
        notes: {},
        ...(i === 0 ? startMarks(bar, factor) : {}),
        ...spanMarks(bar),
        ...(i === ticks.length - 1 ? endMarks(bar) : {}),
      }))
      groups.push({ from: k, count: 1, bars: made, ticks })
      k++
      continue
    }
    const next = bars[k + 1]
    const count = next && pairs(bar, next, context, contexts[k + 1]!) ? 2 : 1
    const last = bars[k + count - 1]!
    if (bar.partial !== undefined && context.ticks % 2)
      throw new OpError(`a pickup of ${context.ticks} ticks cannot be halved`, 'op_rejected')
    const length = bar.partial !== undefined ? context.ticks / 2 : context.ticks
    groups.push({
      from: k,
      count,
      bars: [
        {
          notes: {},
          ...startMarks(bar, factor),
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
function doubledPieces(event: NoteEvent): NoteEvent[] {
  const ticks = durationTicks(event.dur) * 2
  if (durationFor(ticks)) return pieces(event, ticks, { head: true, tail: true, tie: 'keep' })
  const out: NoteEvent[] = []
  let left = ticks
  for (let head = true; left > TICKS_PER_WHOLE; head = false, left -= TICKS_PER_WHOLE)
    out.push(...pieces(event, TICKS_PER_WHOLE, { head, tail: false, tie: 'out' }))
  return [...out, ...pieces(event, left, { head: false, tail: true, tie: 'keep' })]
}

/** One voice of a group's old bars as one flow, every value scaled. */
function scaleVoice(events: NoteEvent[], factor: Factor, where: string): NoteEvent[] {
  const timed = timeVoice(events)
  return events.flatMap((source, i) => {
    const event = clone(source)
    if (event.pedalAt) event.pedalAt = event.pedalAt.map((p) => ({ ...p, at: p.at * factor }))
    const dur = scaledDuration(event.dur, factor)
    const fixed = event.grace || timed[i]!.group !== undefined || factor === 0.5
    if (!fixed) return doubledPieces(event)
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

/** Re-bar one track of a group: each voice's scaled flow cut into the new bars. */
function rebarTrack(
  trackId: string,
  olds: Bar[],
  lengths: number[],
  group: Group,
  factor: Factor,
  where: string,
): void {
  const voices = new Set<VoiceNo>(olds.flatMap((bar) => voicesIn(bar.notes[trackId] ?? [])))
  const perBar: NoteEvent[][] = group.bars.map(() => [])
  for (const voice of voices) {
    const flow = olds.flatMap((bar, k) => {
      const own = voiceEvents(bar.notes[trackId] ?? [], voice)
      return scaleVoice(own.length ? own : rests(lengths[k]!), factor, where)
    })
    let rest = flow
    const chunks = group.ticks.map((room) => {
      const taken = takeTicks(rest, room)
      if (taken.lost)
        throw new OpError(`a tuplet would cross a bar line in ${where}`, 'op_rejected')
      rest = taken.rest
      return taken.chunk
    })
    // trailing grace notes stay at the end
    chunks.at(-1)!.push(...rest)
    const filled = chunks.map((chunk, i) => cutToBar(chunk, group.ticks[i]!))
    carryPedals(filled.flat())
    filled.forEach((events, i) => {
      if (voice !== 1 && events.every(plainRest)) return
      for (const e of events) {
        if (voice === 1) delete e.voice
        else e.voice = voice
      }
      perBar[i]!.push(...events)
    })
  }
  group.bars.forEach((bar, i) => {
    const events = perBar[i]!
    if (events.length && !events.every(plainRest)) bar.notes[trackId] = events
  })
}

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

/** Chord symbols and tempo changes move with the music. */
function moveMarks(
  group: Group,
  olds: Bar[],
  contexts: BarContext[],
  factor: Factor,
  where: (bar: number) => string,
): void {
  let start = 0
  olds.forEach((old, k) => {
    const context = contexts[k]!
    const beat = TICKS_PER_WHOLE / context.timeSig[1]
    for (const chord of old.chords ?? []) {
      const place = locate(group, (start + (chord.beat - 1) * beat) * factor)
      const rel = place.rel
      let bar = place.bar
      let at = Math.ceil(rel / beat - 1e-9)
      // a chord past the bar's last beat goes to the next bar's first, or stays on the last
      if (at >= context.timeSig[0] || at * beat >= group.ticks[bar]!) {
        if (bar < group.bars.length - 1) {
          bar++
          at = 0
        } else at = Math.min(context.timeSig[0] - 1, Math.floor(rel / beat))
      }
      const target = group.bars[bar]!
      const chords = (target.chords ??= [])
      if (chords.some((c) => c.beat === at + 1))
        throw new OpError(
          `two chord symbols would land on beat ${at + 1} of ${where(bar)}`,
          'op_rejected',
        )
      chords.push({ ...chord, beat: at + 1 })
      chords.sort((a, b) => a.beat - b.beat)
    }
    const tempos = [
      ...(old.tempo !== undefined ? [{ at: 0, bpm: old.tempo }] : []),
      ...(old.tempoAt ?? []),
    ]
    for (const tempo of tempos) {
      const { bar, rel } = locate(group, (start + tempo.at) * factor)
      const target = group.bars[bar]!
      if (rel === 0) target.tempo = tempo.bpm
      else {
        target.tempoAt = (target.tempoAt ?? []).filter((t) => t.at !== rel)
        target.tempoAt.push({ at: rel, bpm: tempo.bpm })
        target.tempoAt.sort((a, b) => a.at - b.at)
      }
    }
    start += context.ticks
  })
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
  const groups = plan(olds, contexts, factor, from === 1)
  const made = groups.flatMap((g) => g.bars)
  if (section.bars.length - olds.length + made.length > MAX_BARS)
    throw new OpError(`a section keeps at most ${MAX_BARS} bars`, 'op_rejected')
  let first = from
  for (const group of groups) {
    const own = olds.slice(group.from, group.from + group.count)
    const ownContexts = contexts.slice(group.from, group.from + group.count)
    const lengths = ownContexts.map((c) => c.ticks)
    const where = `${section.name} bar ${from + group.from}`
    for (const track of notesTracks(doc)) rebarTrack(track.id, own, lengths, group, factor, where)
    const at = first
    moveMarks(group, own, ownContexts, factor, (bar) => `${section.name} bar ${at + bar}`)
    first += group.bars.length
  }
  section.bars.splice(from - 1, olds.length, ...made)
  return made.length
}

/** `stretchRhythm` (docs/spec/music/format-ops.md, Song ops). */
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
      after += stretchBars(doc, section, 1, section.bars.length, factor)
    return `note values ${verb}: ${before} bars became ${after}`
  }
  const section = findSection(doc, op.section)
  const from = op.bar ?? 1
  const to = op.toBar ?? (op.bar === undefined ? section.bars.length : from)
  findBar(section, from)
  findBar(section, to)
  if (to < from) throw rejected('toBar comes before bar', op.op)
  const count = stretchBars(doc, section, from, to, factor)
  return `${section.name} bars ${from}-${to}: note values ${verb}, now bars ${from}-${from + count - 1}`
}
