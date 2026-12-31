// SPDX-License-Identifier: Apache-2.0
import {
  durationFor,
  durationTicks,
  eventPitches,
  sectionContexts,
  tiedPitches,
  timeVoice,
  type MusicDoc,
  type NoteEvent,
  type TimeSig,
  type TimedEvent,
  type VoiceNo,
} from '../model'
import { parsePitchName } from '../theory'
import { playedNotes, type PlayedNote } from '../played-notes'
import { ATTACK_MARKS, durationsFor, meterRests, pieces } from '../voice-edit'
import { rejected } from './catalog'
import {
  barKey,
  checkMidi,
  checkNote,
  chordParts,
  findBar,
  findSection,
  findTrack,
  movePitchExtra,
  nameEvent,
  resolvePitch,
  setChordParts,
  toRest,
  voiceList,
} from './helpers'
import type { MusicOp } from './schemas'

type Op = Extract<MusicOp, { op: 'addNotesAt' | 'reshapeNotes' }>
type Reshape = Extract<Op, { op: 'reshapeNotes' }>
type List = ReturnType<typeof voiceList>
interface Write {
  start: number
  end: number
  pitch: number
  vel?: number
  name?: string
  marks?: Partial<NoteEvent>
  extra?: NoteEvent['extra']
  graces?: NoteEvent[]
}
/** A sounding note taken out of its events and what is written for it. */
type Edit = [from: PlayedNote, to: Write]
/** One voice of the section on one line of ticks; its bars are read when first needed. */
interface Line {
  starts: number[]
  total: number
  bars: Map<number, List>
  bar(bar: number): List
}
const eps = 1e-6
const marked = (e: NoteEvent) => e.slur || ATTACK_MARKS.some((k) => e[k] !== undefined)

const partsOf = (e: NoteEvent) => chordParts(e).map((p) => ({ ...p, vel: p.vel ?? e.vel }))

function putParts(e: NoteEvent, parts: ReturnType<typeof chordParts>) {
  if (!parts.length) return toRest(e)
  const [main, ...others] = parts
  if (others.some((p) => (p.vel ?? 1) !== (main!.vel ?? 1))) {
    e.chordVel = []
    delete e.blend
  } else delete e.chordVel
  const { arp } = e
  setChordParts(e, main!, others)
  if (arp) e.arp = arp
}

function cut(events: NoteEvent[], at: number) {
  for (const { event, index, start, ticks } of timeVoice(events)) {
    if (at <= start + eps || at >= start + ticks - eps) continue
    const head = Math.round(at - start)
    events.splice(
      index,
      1,
      ...pieces(event, head, { head: true, tail: false, tie: 'out' }),
      ...pieces(event, ticks - head, { head: false, tail: true, tie: 'keep' }),
    )
    return
  }
}

// Inside a new note a run of rests needs only the note's values. Outside, show the meter.
function tidy(events: TimedEvent[], meter?: TimeSig) {
  const out: NoteEvent[] = []
  let rest = 0
  let previous: NoteEvent | undefined
  const flush = (end: number) => {
    if (!rest) return
    const values = meter ? meterRests(Math.round(end) - rest, rest, meter) : durationsFor(rest)
    for (const dur of values) out.push({ pitch: null, dur })
    rest = 0
  }
  for (const { event: e, start, ticks, group } of events) {
    const plain = group === undefined && !e.grace
    if (plain && e.pitch === null && !marked(e)) {
      rest += ticks
      previous = undefined
      continue
    }
    flush(start)
    if (meter && previous?.tie && plain && !marked(e)) {
      const dur = durationFor(durationTicks(previous.dur) + ticks)
      const tied = tiedPitches(previous)
      const pitches = eventPitches(e)
      if (
        dur &&
        dur.dots !== 2 &&
        tied.length === eventPitches(previous).length &&
        tied.length === pitches.length &&
        pitches.every((p) => tied.includes(p))
      ) {
        previous.dur = dur
        if (e.tie) previous.tie = e.tie
        else delete previous.tie
        continue
      }
    }
    out.push(e)
    previous = plain ? e : undefined
  }
  if (rest) flush(events.at(-1)!.start + events.at(-1)!.ticks)
  return out
}

function put(list: List, n: Write, offset: number, op: Op) {
  const { events } = list
  cut(events, n.start - offset)
  cut(events, n.end - offset)
  const timed = timeVoice(events)
  const span = timed.filter(
    (e) => e.ticks && offset + e.start >= n.start - eps && offset + e.start < n.end - eps,
  )
  const first = span[0]!,
    last = span.at(-1)!
  const chunk = tidy(timed.slice(first.index, last.index + 1))
  const head = Math.abs(offset + first.start - n.start) < eps
  const tail = offset + last.start + last.ticks >= n.end - eps
  for (const [i, e] of chunk.entries()) {
    if (e.grace) continue
    const parts = partsOf(e)
    parts.push({ pitch: n.pitch, vel: n.vel, tie: !tail || i < chunk.length - 1 })
    e.tie = true
    putParts(e, parts)
    nameEvent(e, barKey(list.context), [n.name])
  }
  const { slur, ...attack } = n.marks ?? {}
  if (head) {
    const firstEvent = chunk[0]!
    for (const key of Object.keys(attack))
      if (key in firstEvent) throw rejected(`the destination already has ${key}`, op.op)
    Object.assign(firstEvent, attack)
    if (n.extra) firstEvent.extra = [...(firstEvent.extra ?? []), ...n.extra]
    if (slur?.start)
      firstEvent.slur = {
        ...firstEvent.slur,
        start: [...(firstEvent.slur?.start ?? []), ...slur.start],
      }
  }
  if (tail && slur?.end) {
    const lastEvent = chunk.at(-1)!
    lastEvent.slur = { ...lastEvent.slur, end: [...(lastEvent.slur?.end ?? []), ...slur.end] }
  }
  events.splice(
    first.index,
    last.index - first.index + 1,
    ...(head ? (n.graces ?? []) : []),
    ...chunk,
  )
}

/** The sounding notes addressed, each once however many of its events are named. */
function choose(refs: Reshape['notes'], played: PlayedNote[], line: Line, op: Op) {
  const named = new Set<string>()
  for (const r of refs) {
    const { events } = line.bar(r.bar)
    checkNote(events, r.note)
    const e = events[r.note - 1]!
    if (e.grace || e.pitch === null)
      throw rejected('select a sounding note instead of a grace note or rest', op.op)
    for (const p of r.pitch === undefined ? eventPitches(e) : [resolvePitch(r.pitch, op.op)]) {
      if (!eventPitches(e).includes(p)) throw rejected(`note ${r.note} has no pitch ${p}`, op.op)
      named.add(`${r.bar}:${r.note}:${p}`)
    }
  }
  return played.filter((n) => n.events.some((e) => named.has(`${e.bar}:${e.note}:${n.pitch}`)))
}

// Every note is checked before any is written: a later one in the batch can shorten or erase it.
function check(w: Write, { starts, total, bar }: Line, op: Op) {
  checkMidi(w.pitch, op.op)
  if (w.start < -eps) throw rejected('the note would start before the section', op.op)
  if (w.end > total + eps) throw rejected('the note would end after the section', op.op)
  if (w.end - w.start < 3 - eps) throw rejected('a note needs at least 3 ticks', op.op)
  for (const at of [w.start, w.end]) {
    const b = starts.findIndex((s, i) => s < at - eps && (starts[i + 1] ?? total) > at + eps)
    if (b < 0) continue
    const local = at - starts[b]!
    const inside = timeVoice(bar(b + 1).events).find(
      (e) => e.start < local - eps && e.start + e.ticks > local + eps,
    )
    if (inside?.group !== undefined) throw rejected('a tuplet is in the way', op.op)
    if (inside && Math.abs(local - Math.round(local / 3) * 3) > eps)
      throw rejected('use the 64th grid (multiples of 3 ticks)', op.op)
  }
}

/** A new attack ends every note of its pitch still sounding: the others' cuts, the batch's own in place. */
function settle(writes: Write[], others: PlayedNote[]): Edit[] {
  const cuts = new Map<PlayedNote, Write>()
  for (const [i, w] of writes.entries()) {
    for (const n of others) {
      if (n.pitch !== w.pitch || n.start >= w.end - eps || n.start + n.ticks <= w.start + eps)
        continue
      const end = Math.min(w.start, cuts.get(n)?.end ?? Infinity)
      cuts.set(n, { start: n.start, end, pitch: n.pitch, vel: n.vel })
    }
    for (const other of writes.slice(0, i))
      if (other.pitch === w.pitch && other.start < w.end - eps && other.end > w.start + eps)
        other.end = w.start
  }
  return [...cuts]
}

/** A pitch or velocity change leaves the events, their ties and their marks where they are. */
function repitch(edits: Edit[], line: Line, op: Reshape) {
  for (const [n, w] of edits)
    for (const { bar, note } of n.events) {
      const { events, context } = line.bar(bar)
      const e = events[note - 1]!
      const parts = partsOf(e)
      const part = parts.find((p) => p.pitch === n.pitch)!
      part.pitch = w.pitch
      if (op.vel !== undefined) part.vel = op.vel
      movePitchExtra(e, (p) => (p === n.pitch ? w.pitch : p))
      putParts(e, parts)
      if (op.semitones) nameEvent(e, barKey(context), [])
    }
}

/** The marks of an event whose last note leaves go with that note. */
function takeMarks(e: NoteEvent, w: Write, op: Op) {
  const marks = (w.marks ??= {})
  for (const k of ATTACK_MARKS)
    if (e[k] !== undefined) {
      if (k in marks) throw rejected(`the tied notes have separate ${k} marks`, op.op)
      Object.assign(marks, { [k]: e[k] })
      delete e[k]
    }
  if (e.slur) marks.slur = { ...marks.slur, ...e.slur }
}

/** Takes the notes out of their events, with what is theirs alone; a chord keeps what it shares. */
function lift(edits: Edit[], line: Line, op: Op) {
  const graces = new Set<NoteEvent>()
  for (const [n, w] of edits)
    for (const ref of n.events) {
      const { events, context } = line.bar(ref.bar)
      const e = events[ref.note - 1]!
      const rest = partsOf(e).filter((p) => p.pitch !== n.pitch)
      if (n.pitch === w.pitch) w.name ??= e.spelled?.find((s) => parsePitchName(s) === n.pitch)
      const own = (e.extra ?? []).filter((x) => !rest.length || x.pitch === n.pitch)
      if (own.length) {
        w.extra = [
          ...(w.extra ?? []),
          ...own.map((x) => (x.pitch === undefined ? x : { ...x, pitch: w.pitch })),
        ]
        e.extra = e.extra!.filter((x) => !own.includes(x))
        if (!e.extra.length) delete e.extra
      }
      if (!rest.length) {
        if (w.end > w.start) takeMarks(e, w, op)
        delete e.slur
        for (let j = ref.note - 2; j >= 0 && events[j]!.grace; j--) {
          ;(w.graces ??= []).unshift(events[j]!)
          graces.add(events[j]!)
        }
      } else if (w.marks && e.slur?.end && ref === n.events.at(-1)) {
        // pieces puts the slur end on the tail, even if another note sounds there
        w.marks.slur = { ...w.marks.slur, end: e.slur.end }
        if (e.slur.start) delete e.slur.end
        else delete e.slur
      }
      putParts(e, rest)
      nameEvent(e, barKey(context), [])
    }
  for (const l of line.bars.values()) l.events = l.events.filter((e) => !graces.has(e))
}

function rewrite(edits: Edit[], writes: Write[], line: Line, op: Op) {
  const { starts, total, bars } = line
  lift(edits, line, op)
  for (const w of writes) {
    // removed, or covered by a later note of its pitch
    if (w.end <= w.start + eps) continue
    if (w.end - w.start < 3 - eps) throw rejected('a note needs at least 3 ticks', op.op)
    if (w.vel === 1) delete w.vel
    for (let b = 0; b < starts.length && starts[b]! < w.end - eps; b++)
      if ((starts[b + 1] ?? total) > w.start + eps) put(line.bar(b + 1), w, starts[b]!, op)
  }
  for (const l of bars.values()) l.events = tidy(timeVoice(l.events), l.context.timeSig)
}

function addNotes(op: Extract<Op, { op: 'addNotesAt' }>, played: PlayedNote[], line: Line) {
  const writes = op.notes.map(({ bar, at, ticks, pitch, vel }): Write => {
    const start = line.starts[bar - 1]! + at
    return {
      start,
      end: start + ticks,
      pitch: resolvePitch(pitch, op.op),
      vel,
      name: typeof pitch === 'string' ? pitch : undefined,
    }
  })
  for (const w of writes) check(w, line, op)
  const cuts = settle(writes, played)
  rewrite(cuts, [...writes, ...cuts.map(([, w]) => w)], line, op)
  return writes.length
}

function reshape(op: Reshape, refs: Reshape['notes'], played: PlayedNote[], line: Line) {
  const { moveTicks = 0, lengthen = 0, semitones = 0 } = op
  const chosen = choose(refs, played, line, op)
  const edits = chosen.map((n): Edit => {
    const start = n.start + moveTicks
    const end = op.remove ? start : start + n.ticks + lengthen
    return [n, { start, end, pitch: n.pitch + semitones, vel: op.vel ?? n.vel }]
  })
  const writes = edits.map(([, w]) => w)
  if (!op.remove) {
    for (const w of writes) check(w, line, op)
    const others = played.filter((n) => !chosen.includes(n))
    // a new velocity alone sounds no new note
    if (moveTicks || lengthen || semitones) edits.push(...settle(writes, others))
  }
  const all = edits.map(([, w]) => w)
  // On the way up the highest goes first, so another selected pitch can take its place.
  edits.sort(([a], [b]) => (b.pitch - a.pitch) * semitones)
  if (op.remove || moveTicks || lengthen || all.length > chosen.length)
    rewrite(edits, all, line, op)
  else repitch(edits, line, op)
  return chosen.length
}

export function applyPlayedOp(doc: MusicDoc, op: Op): string {
  const section = findSection(doc, op.section)
  const track = findTrack(doc, op.track, 'notes')
  if (op.op === 'reshapeNotes') {
    const changes = [op.moveTicks, op.lengthen, op.semitones, op.vel].some((x) => x !== undefined)
    if (op.remove && changes) throw rejected('use remove alone', op.op)
    if (!op.remove && !changes)
      throw rejected('give moveTicks, semitones, lengthen, vel or remove', op.op)
  }
  let total = 0
  const starts = sectionContexts(doc, section).map(({ ticks }) => (total += ticks) - ticks)
  const inVoice = (voice: VoiceNo, edit: (played: PlayedNote[], line: Line) => number) => {
    const bars = new Map<number, List>()
    const bar = (n: number) => {
      if (!bars.has(n)) bars.set(n, voiceList(doc, section, n, track, voice))
      return bars.get(n)!
    }
    const count = edit(playedNotes(doc, section, track.id, voice), { starts, total, bars, bar })
    for (const l of bars.values()) l.save()
    return count
  }
  if (op.op === 'addNotesAt') {
    for (const { bar } of op.notes) findBar(section, bar)
    return `${section.name}: ${inVoice(op.voice ?? 1, (played, line) => addNotes(op, played, line))} notes added`
  }
  let count = 0
  for (const voice of new Set(op.notes.map((r) => r.voice ?? 1))) {
    const refs = op.notes.filter((r) => (r.voice ?? 1) === voice)
    count += inVoice(voice, (played, line) => reshape(op, refs, played, line))
  }
  return `${section.name}: ${count} notes reshaped`
}
