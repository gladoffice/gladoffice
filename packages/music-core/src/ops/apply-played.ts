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
const eps = 1e-6
const marked = (e: NoteEvent) => e.slur || ATTACK_MARKS.some((k) => e[k] !== undefined)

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
    const parts = chordParts(e)
    for (const p of parts) p.vel ??= e.vel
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

export function applyPlayedOp(doc: MusicDoc, op: Op): string {
  const section = findSection(doc, op.section)
  const track = findTrack(doc, op.track, 'notes')
  let total = 0
  const starts = sectionContexts(doc, section).map(({ ticks }) => {
    const start = total
    total += ticks
    return start
  })
  const reshape = op.op === 'reshapeNotes' ? op : undefined
  if (reshape) {
    const { moveTicks, lengthen, semitones, vel } = reshape
    const action = [moveTicks, lengthen, semitones, vel].some((x) => x !== undefined)
    if (reshape.remove && action) throw rejected('use remove alone', op.op)
    if (!reshape.remove && !action)
      throw rejected('give moveTicks, semitones, lengthen, vel or remove', op.op)
  }
  let count = 0
  for (const voice of new Set(
    op.op === 'reshapeNotes' ? op.notes.map((r) => r.voice ?? 1) : [op.voice ?? 1],
  )) {
    const bars = new Map<number, List>()
    function list(bar: number) {
      if (!bars.has(bar)) bars.set(bar, voiceList(doc, section, bar, track, voice))
      return bars.get(bar)!
    }
    const original = playedNotes(doc, section, track.id, voice)
    const edits = new Map<PlayedNote, Write>()
    const writes: Write[] = []
    if (op.op === 'addNotesAt') {
      for (const { bar, at, ticks, pitch, vel } of op.notes) {
        findBar(section, bar)
        const start = starts[bar - 1]! + at
        writes.push({
          start,
          end: start + ticks,
          pitch: resolvePitch(pitch, op.op),
          vel,
          name: typeof pitch === 'string' ? pitch : undefined,
        })
      }
    } else {
      const refs = new Set<string>()
      for (const r of op.notes) {
        if ((r.voice ?? 1) !== voice) continue
        const { events } = list(r.bar)
        checkNote(events, r.note)
        const e = events[r.note - 1]!
        if (e.grace || e.pitch === null)
          throw rejected('select a sounding note instead of a grace note or rest', op.op)
        const pitches = r.pitch === undefined ? eventPitches(e) : [resolvePitch(r.pitch, op.op)]
        for (const p of pitches)
          if (!eventPitches(e).includes(p))
            throw rejected(`note ${r.note} has no pitch ${p}`, op.op)
        for (const p of pitches) refs.add(`${r.bar}:${r.note}:${p}`)
      }
      for (const n of original) {
        if (!n.events.some(({ bar, note }) => refs.has(`${bar}:${note}:${n.pitch}`))) continue
        const start = n.start + (op.moveTicks ?? 0)
        const w = {
          start,
          end: start + n.ticks + (op.lengthen ?? 0),
          pitch: n.pitch + (op.semitones ?? 0),
          vel: op.vel ?? n.vel,
        }
        edits.set(n, w)
        if (!op.remove) writes.push(w)
      }
    }
    count += reshape ? edits.size : writes.length
    const remaining = original.filter((n) => !edits.has(n))
    let rewrite = !reshape || !!(reshape.moveTicks || reshape.lengthen || reshape.remove)
    for (const [i, w] of writes.entries()) {
      checkMidi(w.pitch, op.op)
      if (w.start < -eps) throw rejected('the note would start before the section', op.op)
      if (w.end > total + eps) throw rejected('the note would end after the section', op.op)
      if (w.end - w.start < 3 - eps) throw rejected('a note needs at least 3 ticks', op.op)
      // Validate before a later attack in the batch can shorten or erase this span.
      if (rewrite)
        for (const at of [w.start, w.end]) {
          const b = starts.findIndex((s, i) => s < at - eps && (starts[i + 1] ?? total) > at + eps)
          if (b < 0) continue
          const local = at - starts[b]!
          const inside = timeVoice(list(b + 1).events).find(
            (e) => e.start < local - eps && e.start + e.ticks > local + eps,
          )
          if (inside?.group !== undefined) throw rejected('a tuplet is in the way', op.op)
          if (inside && Math.abs(local - Math.round(local / 3) * 3) > eps)
            throw rejected('use the 64th grid (multiples of 3 ticks)', op.op)
        }
      if (!rewrite && !reshape?.semitones) continue
      for (const n of remaining) {
        if (n.pitch !== w.pitch || n.start >= w.end - eps || n.start + n.ticks <= w.start + eps)
          continue
        rewrite = true
        edits.set(n, {
          start: n.start,
          end: Math.min(w.start, edits.get(n)?.end ?? Infinity),
          pitch: n.pitch,
          vel: n.vel,
        })
      }
      for (let j = 0; j < i; j++) {
        const other = writes[j]!
        if (other.pitch === w.pitch && other.start < w.end - eps && other.end > w.start + eps)
          other.end = w.start
      }
    }
    const removed = new Set<NoteEvent>()
    // Move the highest pitches first on the way up so another selected pitch can take their place.
    for (const [n, w] of [...edits].sort(
      ([a], [b]) => (b.pitch - a.pitch) * (reshape?.semitones ?? 0),
    )) {
      for (const ref of n.events) {
        const { bar, note } = ref
        const { events, context } = list(bar)
        const e = events[note - 1]!
        const parts = chordParts(e)
        for (const p of parts) p.vel ??= e.vel
        const index = parts.findIndex((p) => p.pitch === n.pitch)
        const move = (p: number) => (p === n.pitch ? w.pitch : p)
        if (!rewrite) {
          parts[index]!.pitch = w.pitch
          if (reshape?.vel !== undefined) parts[index]!.vel = reshape.vel
          movePitchExtra(e, move)
        } else {
          parts.splice(index, 1)
          if (n.pitch === w.pitch) w.name ??= e.spelled?.find((s) => parsePitchName(s) === n.pitch)
          if (e.extra) {
            e.extra = e.extra.filter((x) => {
              if (parts.length && x.pitch !== n.pitch) return true
              const extra = (w.extra ??= [])
              extra.push(x.pitch === undefined ? x : { ...x, pitch: move(x.pitch) })
              return false
            })
            if (!e.extra.length) delete e.extra
          }
          // pieces puts the slur end on the tail, even if another note sounds there.
          if (parts.length && w.marks && e.slur?.end && ref === n.events.at(-1)) {
            w.marks.slur = { ...w.marks.slur, end: e.slur.end }
            if (e.slur.start) delete e.slur.end
            else delete e.slur
          }
          if (!parts.length) {
            if (!reshape?.remove && w.end > w.start) {
              const marks = (w.marks ??= {})
              for (const k of ATTACK_MARKS)
                if (e[k] !== undefined) {
                  if (k in marks) throw rejected(`the tied notes have separate ${k} marks`, op.op)
                  Object.assign(marks, { [k]: e[k] })
                  delete e[k]
                }
              if (e.slur) marks.slur = { ...marks.slur, ...e.slur }
            }
            delete e.slur
            for (let j = note - 2; j >= 0 && events[j]!.grace; j--) {
              const graces = (w.graces ??= [])
              graces.unshift(events[j]!)
              removed.add(events[j]!)
            }
          }
        }
        putParts(e, parts)
        if (rewrite || reshape?.semitones) nameEvent(e, barKey(context), [])
      }
    }
    if (rewrite) {
      for (const l of bars.values()) l.events = l.events.filter((e) => !removed.has(e))
      const pending = reshape ? edits.values() : [...writes, ...edits.values()]
      if (!reshape?.remove)
        for (const w of pending) {
          if (w.end <= w.start + eps) continue
          if (w.end - w.start < 3 - eps) throw rejected('a note needs at least 3 ticks', op.op)
          if (w.vel === 1) delete w.vel
          for (let b = 0; b < starts.length && starts[b]! < w.end - eps; b++)
            if ((starts[b + 1] ?? total) > w.start + eps) put(list(b + 1), w, starts[b]!, op)
        }
    }
    for (const l of bars.values())
      l.save(rewrite ? tidy(timeVoice(l.events), l.context.timeSig) : l.events)
  }
  return `${section.name}: ${count} notes ${reshape ? 'reshaped' : 'added'}`
}
