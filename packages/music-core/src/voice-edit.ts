// SPDX-License-Identifier: Apache-2.0
/**
 * Editing one voice of a bar in ticks (docs/spec/music.md, Bar integrity): its units,
 * cutting at the bar line, splitting an event at a tick and overwriting a span. Shared by
 * the op catalog, the clipboard and freezing an auto track.
 */
import {
  DURATION_BASES,
  TICKS_PER_WHOLE,
  barTicks,
  type TimeSig,
  durationFor,
  fillTicks,
  rests,
  timeVoice,
  tupletGroupAt,
  tupletTicks,
  durationTicks,
  voiceTicks,
  type Duration,
  type NoteEvent,
} from './model'

/** One beat group: a dotted quarter in compound meters (6/8, 9/8, 12/8), else one beat. */
export function beatGroup(timeSig: TimeSig): number {
  const [upper, lower] = timeSig
  const beat = TICKS_PER_WHOLE / lower
  return lower >= 8 && upper > 3 && upper % 3 === 0 ? beat * 3 : beat
}

/** Where a value may start: on its own multiple when it divides the bar, else on a group. */
export const alignment = (unit: number, timeSig: TimeSig) =>
  barTicks(timeSig) % unit === 0 ? unit : beatGroup(timeSig)

/**
 * The rests for a gap from `start` lasting `length` that show the meter: the largest
 * plain value (or the dotted beat group of a compound meter) that starts where its
 * value may start (a gap from beat 2 of 4/4 to the end: a quarter, then a half).
 */
export function meterRests(start: number, length: number, timeSig: TimeSig): Duration[] {
  const group = beatGroup(timeSig)
  const candidates = [
    ...DURATION_BASES.map((base) => ({ base })),
    ...(durationFor(group)?.dots ? [durationFor(group)!] : []),
  ].sort((a, b) => durationTicks(b) - durationTicks(a))
  const out: Duration[] = []
  let at = start
  const end = start + length
  while (at < end) {
    const fit = candidates.find((d) => {
      const ticks = durationTicks(d)
      return at + ticks <= end && at % alignment(ticks, timeSig) === 0
    })
    // an odd gap (inside a tuplet's grid) falls back to the largest rests
    const next = fit ? [fit] : fillTicks(end - at).slice(0, 1)
    if (!next.length) break
    out.push({ ...next[0]! })
    at += durationTicks(next[0]!)
  }
  return out
}

interface Unit {
  from: number
  to: number
  ticks: number
}

/**
 * A voice's units: a plain event or a whole tuplet group, each with the grace notes
 * before it (`from` to `to`, exclusive); trailing grace notes are a unit of no ticks.
 */
export function units(events: NoteEvent[]): Unit[] {
  const out: Unit[] = []
  let from = 0
  for (let i = 0; i < events.length;) {
    const event = events[i]!
    if (event.grace) {
      i++
      continue
    }
    const group = event.tuplet ? tupletGroupAt(events, i) : undefined
    const ticks = group ? tupletTicks(group.tuplet) : durationTicks(event.dur)
    i = group ? group.last + 1 : i + 1
    out.push({ from, to: i, ticks })
    from = i
  }
  if (from < events.length) out.push({ from, to: events.length, ticks: 0 })
  return out
}

/**
 * Cut a voice at the bar line: a crossing note keeps the part that fits, a crossing
 * tuplet group becomes rests; a short voice is padded with rests.
 */
export function cutToBar(events: NoteEvent[], barLength: number): NoteEvent[] {
  const out: NoteEvent[] = []
  let at = 0
  for (const unit of units(events)) {
    if (at >= barLength) break
    const part = events.slice(unit.from, unit.to)
    if (at + unit.ticks <= barLength) {
      out.push(...part)
      at += unit.ticks
      continue
    }
    const event = part.find((e) => !e.grace)!
    const [first, ...others] = fillTicks(barLength - at)
    if (event.tuplet) out.push(...rests(barLength - at))
    else {
      const { tie: _tie, ...rest } = event
      out.push(
        ...part.filter((e) => e.grace),
        { ...rest, dur: first! },
        ...others.map((d) => ({ pitch: null, dur: d })),
      )
    }
    at = barLength
  }
  if (at < barLength) out.push(...rests(barLength - at))
  return out
}

/** Marks that belong to a note's attack: the first piece of a split note keeps them. */
export const ATTACK_MARKS: (keyof NoteEvent)[] = [
  'art',
  'dyn',
  'soundLevel',
  'hairpin',
  'hairpinText',
  'pedal',
  'pedalAt',
  'orn',
  'tech',
  'ottava',
  'words',
  'rehearsal',
  'lyric',
  'arp',
  'trem',
  'extra',
]

/** Durations that write exactly `ticks`: one value when there is one, else the fill. */
export const durationsFor = (ticks: number): Duration[] =>
  durationFor(ticks) ? [durationFor(ticks)!] : fillTicks(ticks)

/**
 * Part of an event as written pieces, tied together when it is a note. `head` keeps the
 * attack's marks and a slur start on the first piece, `tail` a slur end on the last; the
 * last piece is tied to what follows (`out`), keeps the event's own tie (`keep`) or none.
 */
export function pieces(
  event: NoteEvent,
  ticks: number,
  { head, tail, tie }: { head: boolean; tail: boolean; tie: 'out' | 'keep' | 'none' },
): NoteEvent[] {
  const list = durationsFor(ticks)
  if (list.reduce((a, d) => a + durationTicks(d), 0) !== ticks)
    throw new Error(`${ticks} ticks cannot be written in 64ths`)
  return list.map((dur, i) => {
    const e: NoteEvent = { ...event, dur }
    delete e.tie
    delete e.tuplet
    if (!head || i > 0) for (const k of ATTACK_MARKS) delete e[k]
    const slur = {
      ...(head && i === 0 && event.slur?.start ? { start: event.slur.start } : {}),
      ...(tail && i === list.length - 1 && event.slur?.end ? { end: event.slur.end } : {}),
    }
    if (slur.start || slur.end) e.slur = slur
    else delete e.slur
    const last = i === list.length - 1
    if (event.pitch !== null && (!last || tie === 'out')) e.tie = true
    else if (event.pitch !== null && tie === 'keep' && event.tie) e.tie = event.tie
    if (event.pitch === null)
      for (const k of ['chord', 'chordVel', 'strings', 'blend', 'vel'] as const) delete e[k]
    return e
  })
}

/**
 * The first `room` ticks of a flow of events, and the rest. A plain event that crosses is
 * split into tied pieces; a crossing tuplet group becomes rests on both sides (`lost`
 * counts them). Grace notes go with the note after them.
 */
export function takeTicks(
  events: NoteEvent[],
  room: number,
): { chunk: NoteEvent[]; rest: NoteEvent[]; lost: number } {
  const chunk: NoteEvent[] = []
  let at = 0
  for (const unit of units(events)) {
    const part = events.slice(unit.from, unit.to)
    if (at >= room) return { chunk, rest: events.slice(unit.from), lost: 0 }
    if (at + unit.ticks <= room) {
      chunk.push(...part)
      at += unit.ticks
      continue
    }
    const head = room - at
    const event = part.find((e) => !e.grace)!
    const after = events.slice(unit.to)
    if (event.tuplet)
      return {
        chunk: [...chunk, ...rests(head)],
        rest: [...rests(unit.ticks - head), ...after],
        lost: 1,
      }
    return {
      chunk: [
        ...chunk,
        ...part.filter((e) => e.grace),
        ...pieces(event, head, { head: true, tail: false, tie: 'out' }),
      ],
      rest: [
        ...pieces(event, unit.ticks - head, { head: false, tail: true, tie: 'keep' }),
        ...after,
      ],
      lost: 0,
    }
  }
  return { chunk, rest: [], lost: 0 }
}

/**
 * Write `chunk` over a voice from tick `at` (docs/spec/music.md, Clipboard): what it
 * covers goes; a note it cuts into keeps the part before `at`; what remains of a unit
 * after the chunk becomes rests; a cut tuplet group becomes rests.
 */
export function overwrite(
  events: NoteEvent[],
  at: number,
  chunk: NoteEvent[],
  length: number,
): NoteEvent[] {
  const end = at + voiceTicks(chunk)
  if (end > length) throw new Error('the chunk runs past the bar line')
  const before: NoteEvent[] = []
  const after: NoteEvent[] = []
  let start = 0
  for (const unit of units(events)) {
    const part = events.slice(unit.from, unit.to)
    const stop = start + unit.ticks
    if (unit.ticks === 0) {
      // trailing grace notes stay with the bar's end
      if (start >= end) after.push(...part)
    } else if (stop <= at) before.push(...part)
    else if (start >= end) after.push(...part)
    else {
      const event = part.find((e) => !e.grace)!
      if (start < at) {
        if (event.tuplet) before.push(...rests(at - start))
        else
          before.push(
            ...part.filter((e) => e.grace),
            ...pieces(event, at - start, { head: true, tail: true, tie: 'none' }),
          )
      }
      if (stop > end) after.push(...rests(stop - end))
    }
    start = stop
  }
  const out = [...before, ...chunk, ...after]
  if (Math.abs(voiceTicks(out) - length) > 1e-6)
    throw new Error('the voice no longer fills its bar')
  return out
}

/** The tick at which event `index` of a voice starts. */
export const startOf = (events: NoteEvent[], index: number) => timeVoice(events)[index]?.start ?? 0
