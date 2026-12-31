// SPDX-License-Identifier: Apache-2.0
/**
 * Note entry and editing (docs/spec/music.md, Note entry and editing). Every edit is one
 * batch of existing ops, so it is one history step shared with the agent. Each op is
 * tried on a scratch copy first, so the next op addresses the events the previous one left.
 */
import {
  alignment,
  beatGroup,
  meterRests,
  applyMusicOps,
  barEvents,
  diatonicStep,
  durationFor,
  nudgePitch,
  durationTicks,
  fillTicks,
  clefChangeAt,
  parseKey,
  parsePitchName,
  PRESETS,
  rests,
  sectionContexts,
  staffPitch,
  timeVoice,
  trackClef,
  voiceEvents,
  writtenKey,
  type Bar,
  type Duration,
  type KeyInfo,
  type MusicDoc,
  type NoteEvent,
  type TimeSig,
  type TimedEvent,
  type VoiceNo,
} from '@gladoffice/music-core'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import { isComposing } from '@gladoffice/ui/composing'
import { letterKey } from '@gladoffice/ui/letter-key'
import type { Address } from './controller.svelte'
import { staffStepPitch } from './staff-events'

export const blackKey = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12)

type Op = Record<string, unknown>
/** A batch for one history step, the selection after it and the pitches to sound. */
export interface Edit {
  ops: Op[]
  select?: Address
  /** the selection's focus when a range stays selected */
  range?: Address
  /** the one chord note selected after the edit */
  chordNote?: number
  pitches?: number[]
}
export type EditResult = Edit | { failure: OpFailure } | null

/**
 * One voice of a track's bar. A voice not written in the bar yet is a full-bar rest,
 * as `setNote` makes it (docs/spec/music.md, Bar integrity).
 */
export function voiceOf(
  doc: MusicDoc,
  bar: Bar,
  track: string,
  ticks: number,
  voice: VoiceNo = 1,
): NoteEvent[] {
  const events = voiceEvents(barEvents(doc, bar, track, ticks), voice)
  return events.length ? events : rests(ticks)
}

interface VoiceView {
  events: NoteEvent[]
  timed: TimedEvent[]
  ticks: number
  timeSig: TimeSig
  key: KeyInfo
}

export function voiceView(
  doc: MusicDoc,
  track: string,
  section: string,
  bar: number,
  voice: VoiceNo = 1,
): VoiceView | undefined {
  const s = doc.sections.find((x) => x.id === section)
  const b = s?.bars[bar - 1]
  if (!s || !b) return undefined
  const context = sectionContexts(doc, s)[bar - 1]!
  const events = voiceOf(doc, b, track, context.ticks, voice)
  return {
    events,
    timed: timeVoice(events),
    ticks: context.ticks,
    timeSig: context.timeSig,
    key: parseKey(context.key) ?? parseKey('C major')!,
  }
}

/**
 * The values a rest from `start` lasting `length` splits into for the value `dur`,
 * following the meter's beat groups: values shorter than a group fill each group and
 * leave its remainder as meter rests; longer values start where they may (on their own
 * multiple when they divide the bar, else on a group).
 */
export function restChunks(
  start: number,
  length: number,
  dur: Duration,
  timeSig: TimeSig,
): Duration[] {
  const unit = durationTicks(dur)
  const group = beatGroup(timeSig)
  const end = start + length
  const out: Duration[] = []
  let at = start
  const fill = (to: number) => {
    out.push(...meterRests(at, to - at, timeSig))
    at = to
  }
  while (at < end) {
    if (unit >= group) {
      const align = alignment(unit, timeSig)
      if (at % align) fill(Math.min(end, (Math.floor(at / align) + 1) * align))
      else if (at + unit <= end) {
        out.push({ ...dur })
        at += unit
      } else fill(end)
      continue
    }
    const groupEnd = Math.min(end, (Math.floor(at / group) + 1) * group)
    while (at + unit <= groupEnd) {
      out.push({ ...dur })
      at += unit
    }
    if (at < groupEnd) fill(groupEnd)
  }
  return out
}

const sameDuration = (a: Duration, b: Duration) =>
  a.base === b.base && (a.dots ?? 0) === (b.dots ?? 0)

class Refused extends Error {
  constructor(readonly failure: OpFailure) {
    super(failure.error)
  }
}

interface Place {
  section: string
  bar: number
  tick: number
}
interface Content {
  pitch: number | null
  chord?: number[]
}
/** An event's pitches as an op gives them to another note: by the name it keeps, else by number. */
function namedPitches({ pitch, chord, spelled }: NoteEvent) {
  const named = (p: number) => spelled?.find((name) => parsePitchName(name) === p) ?? p
  return { pitch: pitch === null ? null : named(pitch), chord: chord?.map(named) }
}

/** Ops tried one by one on a scratch copy of the score. */
class Draft {
  ops: Op[] = []
  constructor(
    public doc: MusicDoc,
    readonly track: string,
    readonly voice: VoiceNo,
  ) {}

  run(op: Op): void {
    const result = applyMusicOps(this.doc, [op])
    if ('failure' in result) throw new Refused({ ...result.failure, index: this.ops.length })
    this.doc = result.doc
    this.ops.push(op)
  }

  view(section: string, bar: number): VoiceView {
    return voiceView(this.doc, this.track, section, bar, this.voice)!
  }

  /** setNote's address fields for event `index` (0-based) of the voice */
  at(section: string, bar: number, index: number): Op {
    return {
      section,
      bar,
      note: index + 1,
      track: this.track,
      ...(this.voice !== 1 ? { voice: this.voice } : {}),
    }
  }

  address(place: Place): Address {
    const index = indexAt(this.view(place.section, place.bar), place.tick)
    return {
      section: place.section,
      bar: place.bar,
      note: Math.max(0, index) + 1,
      ...(this.voice !== 1 ? { voice: this.voice } : {}),
    }
  }

  /** The bar after this one in score order; past the last bar a new bar is added. */
  nextBar(section: string, bar: number): { section: string; bar: number } {
    const next = nextBar(this.doc, section, bar)
    if (next) return next
    this.run({ op: 'addBar', section })
    return { section, bar: bar + 1 }
  }
}

/** The bar after a bar in score order (sections in order), or undefined after the last. */
function nextBar(
  doc: MusicDoc,
  section: string,
  bar: number,
): { section: string; bar: number } | undefined {
  const i = doc.sections.findIndex((s) => s.id === section)
  const s = doc.sections[i]
  if (!s) return undefined
  if (bar < s.bars.length) return { section, bar: bar + 1 }
  const next = doc.sections[i + 1]
  return next ? { section: next.id, bar: 1 } : undefined
}

/** The bar before a bar in score order, or undefined before the first. */
function previousBar(
  doc: MusicDoc,
  section: string,
  bar: number,
): { section: string; bar: number } | undefined {
  const i = doc.sections.findIndex((s) => s.id === section)
  if (bar > 1) return { section, bar: bar - 1 }
  const previous = doc.sections[i - 1]
  return previous ? { section: previous.id, bar: previous.bars.length } : undefined
}

/**
 * The voices the palette writes into. An imported staff's voices 5 to 8 are edited once a note
 * of theirs is picked.
 */
export const INPUT_VOICES = [1, 2, 3, 4] as const

/** V: the next voice of the palette, or the one before (`by` -1), round and round. */
export const nextVoice = (voice: VoiceNo, by: 1 | -1) =>
  (((Math.min(voice, 4) + by + 3) % 4) + 1) as VoiceNo

/** The event of another voice that sounds where `address` starts. */
export function inVoice(doc: MusicDoc, track: string, address: Address, voice: VoiceNo): Address {
  const { section, bar, note } = address
  const start = voiceView(doc, track, section, bar, address.voice)?.timed[note - 1]?.start ?? 0
  const to = voiceView(doc, track, section, bar, voice)
  return {
    section,
    bar,
    note: Math.max(0, to ? indexAt(to, start) : 0) + 1,
    ...(voice !== 1 ? { voice } : {}),
  }
}

/**
 * Delete on rests of voices 2 to 8: a voice that holds only plain rests in a bar leaves that
 * bar, else its rests would stay in the score for good. Voice 1 is every bar's own.
 */
export function emptyVoices(doc: MusicDoc, track: string, addresses: Address[]): Op[] {
  const places = new Map(
    addresses.flatMap(({ section, bar, voice = 1 }) =>
      voice === 1 ? [] : [[`${section}:${bar}`, { section, bar, track, voice }] as const],
    ),
  )
  const bare = (e: NoteEvent) =>
    e.pitch === null && Object.keys(e).every((k) => ['pitch', 'dur', 'voice', 'tuplet'].includes(k))
  return [...places.values()]
    .filter(({ section, bar, voice }) => {
      const notes = doc.sections.find((s) => s.id === section)?.bars[bar - 1]?.notes[track]
      const own = voiceEvents(notes ?? [], voice)
      return own.length > 0 && own.every(bare)
    })
    .map((place) => ({ op: 'deleteVoice', ...place }))
}

/** The voice's event (not a grace note) that starts at `tick`, else the one sounding then. */
function indexAt(view: VoiceView, tick: number): number {
  const exact = view.timed.find((t) => !t.event.grace && t.start === tick)
  if (exact) return exact.index
  let found = -1
  for (const t of view.timed) if (!t.event.grace && t.start <= tick) found = t.index
  return found
}

function attempt(build: () => Edit | null): EditResult {
  try {
    return build()
  } catch (error) {
    if (error instanceof Refused) return { failure: error.failure }
    throw error
  }
}

/**
 * Rests from `from` that a shortened event left, re-split: into the input value `dur`
 * (so auto-advance finds a rest of it), or without one into meter rests.
 */
function regroup(
  d: Draft,
  section: string,
  bar: number,
  from: number,
  length: number,
  dur: Duration | undefined,
) {
  const view = d.view(section, bar)
  const chunks = dur
    ? restChunks(from, length, dur, view.timeSig)
    : meterRests(from, length, view.timeSig)
  const plain = fillTicks(length)
  if (chunks.length === plain.length && chunks.every((c, i) => sameDuration(c, plain[i]!))) return
  let at = from
  for (const chunk of chunks) {
    const index = indexAt(d.view(section, bar), at)
    d.run({ op: 'setNote', ...d.at(section, bar, index), dur: chunk })
    at += durationTicks(chunk)
  }
}

/**
 * Write `total` ticks of a note (or a rest) from a place: the bar line splits it into
 * tied notes, a bar is added past the last one, and what a shortened event leaves is
 * rests in the meter's groups. Returns where it ends.
 */
function writeSpan(
  d: Draft,
  from: Place,
  total: number,
  content: Content | ReturnType<typeof namedPitches>,
  dur: Duration | undefined,
  lastTie = false,
): Place {
  let { section, bar, tick } = from
  let left = total
  while (left > 0) {
    let view = d.view(section, bar)
    if (tick >= view.ticks) {
      ;({ section, bar } = d.nextBar(section, bar))
      tick = 0
      continue
    }
    const take = Math.min(left, view.ticks - tick)
    const whole = take === left ? durationFor(take) : undefined
    for (const piece of whole ? [whole] : fillTicks(take)) {
      view = d.view(section, bar)
      const index = indexAt(view, tick)
      const target = view.timed[index]
      if (!target || target.start !== tick || target.group !== undefined)
        throw new Refused({
          index: d.ops.length,
          op: 'setNote',
          error: 'a tuplet is in the way',
          reason: 'op_rejected',
        })
      const end = target.start + target.ticks
      left -= durationTicks(piece)
      const tie = content.pitch !== null && (left > 0 || lastTie)
      d.run({
        op: 'setNote',
        ...d.at(section, bar, index),
        pitch: content.pitch,
        chord: content.pitch === null ? null : (content.chord ?? null),
        dur: piece,
        tie,
      })
      tick += durationTicks(piece)
      if (left === 0 && end > tick) regroup(d, section, bar, tick, end - tick, dur)
    }
  }
  return { section, bar, tick }
}

/** The place right after `end`: the next bar's start at a bar line (added past the last). */
function after(d: Draft, end: Place): Place {
  if (end.tick < d.view(end.section, end.bar).ticks) return end
  const next = d.nextBar(end.section, end.bar)
  return { ...next, tick: 0 }
}

const pitchesOf = (content: Content) =>
  content.pitch === null ? [] : [content.pitch, ...(content.chord ?? [])]

/**
 * Write a note (or a rest: pitch null) of `dur` at the event `address`: the rest splits
 * so the following rests have the same value, a longer value consumes what follows and
 * crosses bar lines tied, and the next event is selected (a bar is added past the last).
 */
export function writeNote(
  doc: MusicDoc,
  track: string,
  address: Address,
  content: Content,
  dur: Duration,
): EditResult {
  return attempt(() => {
    const d = new Draft(doc, track, address.voice ?? 1)
    const view = d.view(address.section, address.bar)
    const target = view.timed[address.note - 1]
    if (!target) return null
    let end: Place
    if (target.event.grace || target.group !== undefined) {
      if (target.event.grace && content.pitch === null) return null
      d.run({
        op: 'setNote',
        ...d.at(address.section, address.bar, target.index),
        pitch: content.pitch,
        chord: content.pitch === null ? null : (content.chord ?? null),
      })
      const following = view.timed.find((t) => t.index > target.index && !t.event.grace)
      end = {
        section: address.section,
        bar: address.bar,
        tick: following ? following.start : view.ticks,
      }
    } else
      end = writeSpan(
        d,
        { section: address.section, bar: address.bar, tick: target.start },
        durationTicks(dur),
        content,
        dur,
      )
    const next = after(d, end)
    return { ops: d.ops, select: d.address(next), pitches: pitchesOf(content) }
  })
}

/**
 * Pick a value for the selected event: a rest splits into rests of that value in the
 * meter's groups (a value as long as the rest leaves it); a note takes the value, a
 * shorter one leaving rests, a longer one consuming what follows, tied over bar lines.
 */
export function setValue(
  doc: MusicDoc,
  track: string,
  address: Address,
  dur: Duration,
): EditResult {
  return attempt(() => {
    const d = new Draft(doc, track, address.voice ?? 1)
    const view = d.view(address.section, address.bar)
    const target = view.timed[address.note - 1]
    if (!target) return null
    const at = d.at(address.section, address.bar, target.index)
    if (target.event.grace || target.group !== undefined) {
      if (sameDuration(target.event.dur, dur)) return null
      d.run({ op: 'setNote', ...at, dur })
      return { ops: d.ops, select: address }
    }
    if (target.event.pitch === null) {
      if (durationTicks(dur) >= target.ticks) return null
      const chunks = restChunks(target.start, target.ticks, dur, view.timeSig)
      if (chunks.length === 1 && sameDuration(chunks[0]!, target.event.dur)) return null
      let tick = target.start
      for (const chunk of chunks) {
        const index = indexAt(d.view(address.section, address.bar), tick)
        d.run({ op: 'setNote', ...d.at(address.section, address.bar, index), dur: chunk })
        tick += durationTicks(chunk)
      }
      return { ops: d.ops, select: address }
    }
    if (sameDuration(target.event.dur, dur)) return null
    writeSpan(
      d,
      { section: address.section, bar: address.bar, tick: target.start },
      durationTicks(dur),
      namedPitches(target.event),
      undefined,
      !!target.event.tie,
    )
    return { ops: d.ops, select: address }
  })
}

/**
 * A value for every selected event (owner, 2026-10-25): one event as `setValue`; a
 * range is written again from its first event's start, each event (note or rest) with
 * the new value, so a shorter value leaves rests where the range was and a longer one
 * consumes what follows, tied over bar lines. The range stays selected.
 */
export function setValues(
  doc: MusicDoc,
  track: string,
  addresses: Address[],
  dur: Duration,
): EditResult {
  if (addresses.length <= 1) return addresses[0] ? setValue(doc, track, addresses[0], dur) : null
  return attempt(() => {
    const d = new Draft(doc, track, addresses[0]!.voice ?? 1)
    const items = addresses.map((a) => {
      const view = d.view(a.section, a.bar)
      const timed = view.timed[a.note - 1]
      if (!timed)
        throw new Refused({
          index: 0,
          op: 'setNote',
          error: 'no such event',
          reason: 'op_rejected',
        })
      return { address: a, timed }
    })
    const written = items.filter((i) => !i.timed.event.grace)
    if (written.every((i) => sameDuration(i.timed.event.dur, dur))) return null
    // the range becomes rests, then each event is written again with the new value
    for (const { address, timed } of written)
      if (timed.event.pitch !== null)
        d.run({ op: 'deleteNote', ...d.at(address.section, address.bar, timed.index) })
    let place: Place = {
      section: written[0]!.address.section,
      bar: written[0]!.address.bar,
      tick: written[0]!.timed.start,
    }
    const first = place
    let last = place
    for (const { timed } of written) {
      place = after(d, place)
      last = place
      place = writeSpan(
        d,
        place,
        durationTicks(dur),
        namedPitches(timed.event),
        undefined,
        !!timed.event.tie,
      )
    }
    // what a shorter value vacated in the range's last bar becomes meter rests
    const tail = written.at(-1)!
    const end = tail.timed.start + tail.timed.ticks
    if (
      place.section === tail.address.section &&
      place.bar === tail.address.bar &&
      place.tick < end
    ) {
      const view = d.view(place.section, place.bar)
      const vacated = view.timed.filter((t) => t.start >= place.tick && t.start < end)
      if (vacated.every((t) => t.event.pitch === null && t.group === undefined && !t.event.grace)) {
        let tick = place.tick
        for (const value of meterRests(place.tick, end - place.tick, view.timeSig)) {
          const index = indexAt(d.view(place.section, place.bar), tick)
          d.run({ op: 'setNote', ...d.at(place.section, place.bar, index), dur: value })
          tick += durationTicks(value)
        }
      }
    }
    return {
      ops: d.ops,
      select: d.address(first),
      range: d.address(last),
    }
  })
}

/** Add a pitch to the note at `address` as a chord note; nothing for a rest or a pitch it has. */
export function addChordNote(
  doc: MusicDoc,
  track: string,
  address: Address,
  pitch: number,
): Edit | null {
  const view = voiceView(doc, track, address.section, address.bar, address.voice ?? 1)
  const event = view?.events[address.note - 1]
  if (!event || event.pitch === null || pitch < 0 || pitch > 127) return null
  if (event.pitch === pitch || event.chord?.includes(pitch)) return null
  return {
    ops: [
      {
        op: 'setNote',
        ...address,
        track,
        chord: [...(event.chord ?? []), pitch],
      },
    ],
    select: address,
    pitches: [pitch],
  }
}

/** A `moveNotes` op for one event, or one `pitch` of its chord. */
function moveOp(
  address: Address,
  track: string,
  by: { steps?: number; semitones?: number },
  pitch?: number,
): Op {
  return {
    op: 'moveNotes',
    section: address.section,
    notes: [
      {
        bar: address.bar,
        note: address.note,
        ...(address.voice && address.voice !== 1 ? { voice: address.voice } : {}),
        ...(pitch !== undefined ? { pitch } : {}),
      },
    ],
    track,
    ...by,
  }
}

/**
 * Move the note at `address` by diatonic steps in the key (a dragged note): `moveNotes`.
 * With `pitch`, only that note of the chord moves (a dragged chord notehead).
 */
export function movePitch(
  doc: MusicDoc,
  track: string,
  address: Address,
  steps: number,
  pitch?: number,
): EditResult {
  const view = voiceView(doc, track, address.section, address.bar, address.voice ?? 1)
  const event = view?.events[address.note - 1]
  if (!view || !event || event.pitch === null || !steps) return null
  const all = [event.pitch, ...(event.chord ?? [])]
  const one = pitch !== undefined && all.length > 1 && all.includes(pitch) ? pitch : undefined
  const moved = (one === undefined ? all : [one]).map((p) =>
    diatonicStep(p, steps, view.key, event.spelled),
  )
  if (moved.some((p) => p < 0 || p > 127)) return null
  return {
    ops: [moveOp(address, track, { steps }, one)],
    select: address,
    ...(one !== undefined ? { chordNote: moved[0]! } : {}),
    pitches: moved,
  }
}

/**
 * Move one note of a chord by keys (docs/spec/music/editor.md, Single notes in chords): by
 * steps or semitones, going on past the chord's other pitches instead of landing on them.
 */
export function chordMove(
  doc: MusicDoc,
  track: string,
  address: Address,
  pitch: number,
  by: { steps?: number; semitones?: number },
) {
  const view = voiceView(doc, track, address.section, address.bar, address.voice ?? 1)
  const event = view?.events[address.note - 1]
  if (!view || !event || event.pitch === null) return null
  const all = [event.pitch, ...(event.chord ?? [])]
  if (!all.includes(pitch)) return null
  const others = all.filter((p) => p !== pitch)
  let to: number
  let move: typeof by
  let times = 0
  do {
    times++
    move =
      by.steps !== undefined
        ? { steps: by.steps * times }
        : { semitones: (by.semitones ?? 0) * times }
    to = nudgePitch(pitch, move, view.key, event.spelled)
  } while (others.includes(to) && times < 128)
  return { to, move }
}

export function moveChordNote(
  doc: MusicDoc,
  track: string,
  address: Address,
  pitch: number,
  by: { steps?: number; semitones?: number },
): EditResult {
  const target = chordMove(doc, track, address, pitch, by)
  if (!target) return null
  const { to, move } = target
  if (to < 0 || to > 127 || to === pitch) return null
  return {
    ops: [moveOp(address, track, move, pitch)],
    select: address,
    chordNote: to,
    pitches: [to],
  }
}

/**
 * The next higher (`by` 1) or lower (-1) note of an event's chord from `pitch`; from the
 * whole chord (no pitch) its top or bottom note. Undefined for a single note or a rest.
 */
export function walkChord(
  event: NoteEvent,
  pitch: number | undefined,
  by: 1 | -1,
): number | undefined {
  if (event.pitch === null || !event.chord?.length) return undefined
  const sorted = [event.pitch, ...event.chord].sort((a, b) => a - b)
  if (pitch === undefined) return by > 0 ? sorted.at(-1) : sorted[0]
  const at = sorted.indexOf(pitch)
  if (at < 0) return undefined
  return sorted[Math.max(0, Math.min(sorted.length - 1, at + by))]
}

/** The event after `address` in its voice, across bar lines; undefined after the last. */
function following(doc: MusicDoc, track: string, address: Address): Address | undefined {
  const voice = address.voice ?? 1
  const view = voiceView(doc, track, address.section, address.bar, voice)
  if (!view) return undefined
  const extra = voice !== 1 ? { voice } : {}
  const later = view.timed.find((t) => t.index > address.note - 1 && !t.event.grace)
  if (later) return { section: address.section, bar: address.bar, note: later.index + 1, ...extra }
  const next = nextBar(doc, address.section, address.bar)
  if (!next) return undefined
  const first = voiceView(doc, track, next.section, next.bar, voice)!.timed.find(
    (t) => !t.event.grace,
  )
  return first ? { ...next, note: first.index + 1, ...extra } : undefined
}

/**
 * T: tie the note to the next one, or untie it. A rest after it takes the same pitch;
 * a different pitch after it is refused.
 */
export function toggleTie(doc: MusicDoc, track: string, address: Address): EditResult {
  const view = voiceView(doc, track, address.section, address.bar, address.voice ?? 1)
  const event = view?.events[address.note - 1]
  if (!view || !event || event.pitch === null || event.grace) return null
  const self = { op: 'setNote', ...address, track }
  if (event.tie) return { ops: [{ ...self, tie: false }], select: address }
  const next = following(doc, track, address)
  if (!next) return null
  const nextView = voiceView(doc, track, next.section, next.bar, next.voice ?? 1)!
  const nextEvent = nextView.events[next.note - 1]!
  if (nextEvent.pitch === null)
    return {
      ops: [
        { ...self, tie: true },
        { op: 'setNote', ...next, track, ...namedPitches(event) },
      ],
      select: next,
      pitches: [event.pitch, ...(event.chord ?? [])],
    }
  if (nextEvent.pitch !== event.pitch)
    return {
      failure: {
        index: 0,
        op: 'setNote',
        error: 'a tie joins two notes of the same pitch',
        reason: 'op_rejected',
      },
    }
  return { ops: [{ ...self, tie: true }], select: address }
}

/** R: a triplet from the event, or back to plain notes inside one. */
export function toggleTriplet(doc: MusicDoc, track: string, address: Address): EditResult {
  const view = voiceView(doc, track, address.section, address.bar, address.voice ?? 1)
  const timed = view?.timed[address.note - 1]
  if (!view || !timed || timed.event.grace) return null
  const op = timed.group !== undefined ? 'removeTuplet' : 'addTuplet'
  return {
    ops: [
      {
        op,
        section: address.section,
        bar: address.bar,
        note: address.note,
        track,
        ...(address.voice && address.voice !== 1 ? { voice: address.voice } : {}),
        ...(op === 'addTuplet' ? { n: 3 } : {}),
      },
    ],
    select: address,
  }
}

/** The pitch written before `address` in its voice, looking back across bars. */
export function previousPitch(doc: MusicDoc, track: string, address: Address): number | undefined {
  const voice = address.voice ?? 1
  let place: { section: string; bar: number } | undefined = address
  let limit = address.note - 1
  while (place) {
    const view = voiceView(doc, track, place.section, place.bar, voice)
    if (!view) return undefined
    for (let i = Math.min(limit, view.events.length) - 1; i >= 0; i--) {
      const p = view.events[i]!.pitch
      if (p !== null) return p
    }
    place = previousBar(doc, place.section, place.bar)
    limit = Infinity
  }
  return undefined
}

/**
 * Where a track's first letter lands: the middle line of the clef set for that bar, else the
 * middle of a low instrument's range (its centre below middle C: a cello, a bass) or of the
 * clef chosen for the track.
 */
export function firstPitch(doc: MusicDoc, id: string, at: Address, transpose = 0): number {
  const track = doc.tracks.find((t) => t.id === id)
  const range = track && PRESETS[track.instrument.preset]?.range
  const centre = range ? Math.round((range[0] + range[1]) / 2) : 71
  const set = clefChangeAt(doc, id, at) ?? track?.clef
  if (centre < 60 && !set) return centre
  return staffStepPitch(set ?? trackClef(doc, id), 4, parseKey('C major')!) + transpose
}

/**
 * The letter (0 = C … 6 = B) in the key, in the octave nearest `near`; on a staff that
 * sounds `transpose` semitones from where it is written, the letter its player reads.
 */
export function letterPitch(letter: number, near: number, key: KeyInfo, transpose = 0): number {
  let best = -1
  for (let octave = -1; octave <= 9; octave++) {
    const p = staffPitch(letter, octave, writtenKey(key, transpose)) + transpose
    if (p < 0 || p > 127) continue
    if (best < 0 || Math.abs(p - near) < Math.abs(best - near)) best = p
  }
  return best
}

// ── keys ───────────────────────────────────────────────────────────────

/** Number keys as in MuseScore (owner, 2026-10-23): 1 = 64th … 7 = whole. */
const DURATION_KEYS: Record<string, Duration['base']> = {
  '1': 64,
  '2': 32,
  '3': 16,
  '4': 8,
  '5': 4,
  '6': 2,
  '7': 1,
}
/** Note names to letters, C = 0. */
const LETTER_KEYS: Record<string, number> = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 }

type EntryAction =
  | { kind: 'letter'; letter: number; chord: boolean }
  | { kind: 'duration'; base: Duration['base'] }
  | { kind: 'dot' }
  | { kind: 'rest' }
  | { kind: 'tie' }
  | { kind: 'triplet' }
  | { kind: 'voice'; by: 1 | -1 }
  | { kind: 'chordSymbol' }
  | { kind: 'lyrics' }
  | { kind: 'accidental'; semitones: 1 | -1 }
  | { kind: 'pitch'; steps?: number; semitones?: number }
  | { kind: 'move'; by: -1 | 1; extend: boolean }
  | { kind: 'chordWalk'; by: -1 | 1 }

interface KeyLike {
  isComposing?: boolean
  keyCode?: number
  getModifierState?: KeyboardEvent['getModifierState']
  key: string
  code?: string
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
}

/** The note-entry action of a key press, or undefined (docs/spec/music.md, Note entry and editing). */
export function entryAction(event: KeyLike): EntryAction | undefined {
  if (isComposing(event) || event.getModifierState?.('AltGraph')) return undefined
  const mod = event.ctrlKey || event.metaKey
  const { key } = event
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const sign = key === 'ArrowUp' ? 1 : -1
    // Alt switches tracks (the editor's own key); Alt+Shift walks the selected chord
    if (event.altKey && !mod) return event.shiftKey ? { kind: 'chordWalk', by: sign } : undefined
    return mod
      ? { kind: 'pitch', semitones: 12 * sign }
      : event.shiftKey
        ? { kind: 'pitch', semitones: sign }
        : { kind: 'pitch', steps: sign }
  }
  // Ctrl/Cmd+3: a triplet, as in MuseScore (a browser may keep it for its tabs: R too)
  if (mod && !event.altKey && key === '3') return { kind: 'triplet' }
  if (mod || event.altKey) return undefined
  if (key === 'ArrowLeft' || key === 'ArrowRight')
    return { kind: 'move', by: key === 'ArrowLeft' ? -1 : 1, extend: !!event.shiftKey }
  const lower = letterKey(event)
  if (lower in LETTER_KEYS)
    return { kind: 'letter', letter: LETTER_KEYS[lower]!, chord: !!event.shiftKey }
  if (key in DURATION_KEYS) return { kind: 'duration', base: DURATION_KEYS[key]! }
  if (key === '.') return { kind: 'dot' }
  if (key === '0' || key === 'Delete' || key === 'Backspace') return { kind: 'rest' }
  if (key === '+' || key === '=' || key === '#') return { kind: 'accidental', semitones: 1 }
  if (key === '-' || key === '_') return { kind: 'accidental', semitones: -1 }
  if (lower === 't') return { kind: 'tie' }
  if (lower === 'r') return { kind: 'triplet' }
  if (lower === 'v') return { kind: 'voice', by: event.shiftKey ? -1 : 1 }
  if (lower === 'k') return { kind: 'chordSymbol' }
  if (lower === 'l' && !event.shiftKey) return { kind: 'lyrics' }
  return undefined
}

/** A click or tap at a rest of the edited track (docs/spec/music/editor.md, Click to write). */
interface RestClick {
  touch: boolean
  /** a single rest is selected (input mode) */
  restSelected: boolean
  /** ...and it is the rest clicked */
  sameRest: boolean
  /** the click is on another track's staff: it switches tracks */
  trackChanged: boolean
}

/**
 * Whether a click at a rest writes a note (owner decision #8, 2026-11-14): with the mouse
 * once a rest is selected; on touch only a second tap on the selected rest, so a stray
 * tap never writes. Otherwise the click selects the rest.
 */
export function restClickWrites(click: RestClick): boolean {
  if (click.trackChanged) return false
  return click.touch ? click.sameRest : click.restSelected
}
