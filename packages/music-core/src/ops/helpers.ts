// SPDX-License-Identifier: Apache-2.0
// Shared helpers of the music ops (../ops.ts): finding targets, voice lists, durations, chords, paste.
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import { barMisfit, MAX_BARS, MAX_TEMPO_AT } from '../file'
import {
  DRUM_PRESETS,
  TICKS_PER_WHOLE,
  VOICE_NUMBERS,
  barEvents,
  barSteps,
  clone,
  durationTicks,
  loosePair,
  rests,
  sectionContexts,
  timeVoice,
  tupletGroupAt,
  tupletWritten,
  voiceEvents,
  voicesIn,
  notesTracks,
  type AutoPattern,
  type Bar,
  type BarContext,
  type Duration,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type Track,
  type VoiceNo,
} from '../model'
import { setBarClef } from '../clefs'
import { setStrings } from '../tab'
import { mapBarCurves } from '../curves'
import { units, cutToBar, overwrite, takeTicks, startOf } from '../voice-edit'
import type { BarsClip, NotesClip } from '../clipboard'
import { fitPastedLyrics } from '../lyric-versions'
import { WRITTEN_PITCH } from '../file-text'
import {
  diatonicStep,
  parseKey,
  parsePitchName,
  pitchName,
  spelledName,
  stepSpelled,
  type KeyInfo,
} from '../theory'
import type { MusicOpName, MusicOp } from './schemas'
import { usageOf, rejected } from './catalog'

export function findSection(doc: MusicDoc, id: string): Section {
  const section = doc.sections.find((s) => s.id === id)
  if (section) return section
  const ids = doc.sections.map((s) => s.id)
  const guess = didYouMean(id, ids)
  throw new OpError(`unknown section "${id}"`, 'target_not_found', {
    available: ids,
    ...(guess ? { did_you_mean: guess } : {}),
  })
}

export function findBar(section: Section, bar: number): Bar {
  if (bar > section.bars.length)
    throw new OpError(`bar ${bar} out of range (1-${section.bars.length})`, 'out_of_range', {
      valid_range: [1, section.bars.length],
    })
  return section.bars[bar - 1]!
}

export function findTrack(doc: MusicDoc, id: string | undefined, kind?: Track['kind']): Track {
  const track =
    id === undefined
      ? doc.tracks.find((t) => t.kind === 'notes')
      : doc.tracks.find((t) => t.id === id)
  if (!track) {
    const ids = doc.tracks.map((t) => t.id)
    const guess = id ? didYouMean(id, ids) : undefined
    throw new OpError(
      id ? `unknown track "${id}"` : 'the score has no notes track',
      'target_not_found',
      {
        available: ids,
        ...(guess ? { did_you_mean: guess } : {}),
      },
    )
  }
  if (kind && track.kind !== kind)
    throw new OpError(
      `"${track.id}" is ${track.kind === 'auto' ? 'an auto' : 'a notes'} track`,
      'op_rejected',
    )
  return track
}

/** The bar's context (key, time signature, length) in its section. */
export function contextOf(doc: MusicDoc, section: Section, bar: number): BarContext {
  return sectionContexts(doc, section)[bar - 1]!
}

/** One voice of a track's bar, materialized: edit `events`, then `save`. */
interface VoiceList {
  events: NoteEvent[]
  ticks: number
  context: BarContext
  save(events?: NoteEvent[]): void
}

export function voiceList(
  doc: MusicDoc,
  section: Section,
  barNo: number,
  track: Track,
  voice: VoiceNo = 1,
): VoiceList {
  const bar = findBar(section, barNo)
  const context = contextOf(doc, section, barNo)
  const all = barEvents(doc, bar, track.id, context.ticks).map((e) => clone(e))
  const byVoice = new Map(VOICE_NUMBERS.map((v) => [v, voiceEvents(all, v)]))
  if (!byVoice.get(voice)!.length) byVoice.set(voice, rests(context.ticks))
  const list: VoiceList = {
    events: byVoice.get(voice)!,
    ticks: context.ticks,
    context,
    save(events = list.events) {
      list.events = events
      byVoice.set(voice, events)
      bar.notes[track.id] = VOICE_NUMBERS.flatMap((v) =>
        byVoice.get(v)!.map((e) => {
          if (v === 1) delete e.voice
          else e.voice = v
          return e
        }),
      )
    },
  }
  return list
}

export function checkNote(events: NoteEvent[], note: number): void {
  if (note > events.length)
    throw new OpError(`note ${note} out of range (1-${events.length})`, 'out_of_range', {
      valid_range: [1, events.length],
    })
}

/** Ticks from the voice's start to event `index` (tuplet groups count m × unit). */
const start = (events: NoteEvent[], index: number) => timeVoice(events)[index]?.start ?? 0

/**
 * The events of a tuplet group as a plain list in written ticks, edited by `edit`, then
 * put back with the group's marker on its first note (docs/spec/music.md, Bar integrity).
 */
function inGroup(
  events: NoteEvent[],
  index: number,
  withFirst: boolean,
  edit: (slice: NoteEvent[], at: number, length: number) => NoteEvent[],
): boolean {
  const group = tupletGroupAt(events, index)
  if (!group || (index === group.first && !withFirst)) return false
  const slice = events.slice(group.first, group.last + 1)
  delete slice[0]!.tuplet
  const next = edit(slice, index - group.first, tupletWritten(group.tuplet))
  next.find((e) => !e.grace)!.tuplet = { ...group.tuplet }
  events.splice(group.first, group.last - group.first + 1, ...next)
  return true
}

/** Give event `index` a new duration, keeping the bar full (docs/spec/music.md, Bar integrity). */
export function setDuration(
  events: NoteEvent[],
  index: number,
  next: Duration,
  barLength: number,
): void {
  const event = events[index]!
  if (event.grace) {
    event.dur = { ...next }
    return
  }
  if (
    inGroup(events, index, true, (slice, at, length) => {
      setDuration(slice, at, next, length)
      return slice
    })
  )
    return
  const before = durationTicks(event.dur)
  const after = durationTicks(next)
  const at = start(events, index)
  if (at + after > barLength)
    throw new OpError(
      `a ${describeDuration(next)} at this place crosses the bar line (${(barLength - at) / (TICKS_PER_WHOLE / 16)} sixteenths are left)`,
      'op_rejected',
    )
  event.dur = { ...next }
  if (after < before) {
    events.splice(index + 1, 0, ...rests(before - after))
    return
  }
  let need = after - before
  while (need > 0) {
    const unit = units(events).find((u) => u.from > index)
    if (!unit) break
    if (unit.ticks <= need) {
      events.splice(unit.from, unit.to - unit.from)
      need -= unit.ticks
    } else {
      events.splice(unit.from, unit.to - unit.from, ...rests(unit.ticks - need))
      need = 0
    }
  }
}

/** Insert an event before `index`, cutting at the bar (or the tuplet group's) end. */
export function insertEvent(events: NoteEvent[], index: number, event: NoteEvent, length: number) {
  if (
    inGroup(events, index, false, (slice, at, groupLength) => {
      slice.splice(at, 0, event)
      return cutToBar(slice, groupLength)
    })
  )
    return events
  events.splice(index, 0, event)
  return cutToBar(events, length)
}
export function parseDuration(value: Duration | string): Duration {
  if (typeof value !== 'string')
    return value.dots ? { base: value.base, dots: value.dots } : { base: value.base }
  const base = Number(value.replace(/\./g, '')) as Duration['base']
  const dots = value.length - value.replace(/\./g, '').length
  return dots ? { base, dots: dots as 1 | 2 } : { base }
}

export function resolvePitch(value: number | string, op: MusicOpName): number {
  if (typeof value === 'number') return value
  const midi = parsePitchName(value)
  if (midi === undefined) throw rejected(`"${value}" is not a note name such as "F#5"`, op)
  return midi
}

export const barKey = (context: BarContext): KeyInfo =>
  parseKey(context.key) ?? parseKey('C major')!

export function describeDuration(d: Duration): string {
  const names: Record<number, string> = {
    1: 'whole',
    2: 'half',
    4: 'quarter',
    8: 'eighth',
    16: '16th',
    32: '32nd',
    64: '64th',
  }
  return `${d.dots === 2 ? 'double-dotted ' : d.dots ? 'dotted ' : ''}${names[d.base]}`
}

export function checkMidi(value: number, op: MusicOpName): void {
  if (value < 0 || value > 127)
    throw new OpError(`pitch ${value} is outside MIDI 0-127`, 'out_of_range', {
      usage: usageOf(op),
    })
}

export function uniqueId(base: string, taken: string[], fallback = 'section'): string {
  const slug =
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || fallback
  let id = slug
  for (let n = 2; taken.includes(id); n++) id = `${slug}-${n}`
  return id
}

/** A note becomes a rest of the same length: what only a note can carry goes. */
export function toRest(event: NoteEvent): void {
  event.pitch = null
  for (const key of [
    'tie',
    'vel',
    'chord',
    'spelled',
    'chordVel',
    'strings',
    'blend',
    'lyric',
    'orn',
    'trem',
    'arp',
    'extra',
  ] as const)
    delete event[key]
}

/**
 * Every pitch of the event moved by `move`: its chord, ties, ornament auxiliaries and the
 * pitches its kept MusicXML elements stand on (score-model.md, Kept MusicXML elements). The
 * key spells them anew.
 */
export function movePitches(event: NoteEvent, move: (pitch: number) => number): void {
  if (event.pitch === null) return
  event.pitch = move(event.pitch)
  if (event.chord) event.chord = event.chord.map(move)
  if (Array.isArray(event.tie)) event.tie = event.tie.map(move)
  if (event.orn?.upper !== undefined) event.orn.upper = move(event.orn.upper)
  if (event.orn?.lower !== undefined) event.orn.lower = move(event.orn.lower)
  movePitchExtra(event, move)
  // last: `move` may go from the letter a note is written on
  delete event.spelled
}
/**
 * The names an event keeps because they are not the key's (format-ops.md, Event strings): of
 * those it has and those it is `given`, which stand first.
 */
export function nameEvent(
  event: NoteEvent,
  key: KeyInfo,
  given: (string | number | null | undefined)[],
): void {
  const written = [...given.filter((name) => typeof name === 'string'), ...(event.spelled ?? [])]
  const names = (event.pitch === null ? [] : [event.pitch, ...(event.chord ?? [])]).flatMap((p) => {
    const name = pitchName(p, key, written)
    return name !== pitchName(p, key) && WRITTEN_PITCH.test(name) ? [name] : []
  })
  if (names.length) event.spelled = names
  else delete event.spelled
}
/**
 * An event's names after a move by `steps`, of all its pitches or of `from`; none after another
 * move. A pitch the key names itself counts too: a step can pass through one (B♭ major's B♮).
 */
export const steppedNames = (event: NoteEvent, key: KeyInfo, steps?: number, from?: number) =>
  steps === undefined || event.pitch === null
    ? []
    : (from === undefined ? [event.pitch, ...(event.chord ?? [])] : [from]).map((pitch) =>
        spelledName(stepSpelled(pitch, steps, key, event.spelled)),
      )
/** Changes a key; the notes of the bars it holds in are spelled by it (format-ops.md, Event strings). */
export function changeKey(doc: MusicDoc, change: () => void): void {
  const keys = () => doc.sections.map((s) => sectionContexts(doc, s).map((c) => c.key))
  const before = keys()
  change()
  keys().forEach((section, s) =>
    section.forEach((key, b) => {
      if (key !== before[s]![b])
        for (const event of Object.values(doc.sections[s]!.bars[b]!.notes).flat())
          delete event.spelled
    }),
  )
}
/** The kept elements on one pitch, or on any pitch `move` moves, follow it. */
export function movePitchExtra(event: NoteEvent, move: (pitch: number) => number): void {
  if (event.extra)
    event.extra = event.extra.map((x) =>
      x.pitch === undefined ? x : { ...x, pitch: move(x.pitch) },
    )
}

export function setLyric(event: NoteEvent, lyric: NoteEvent['lyric']): void {
  if (lyric) event.lyric = lyric
  else delete event.lyric
}

/**
 * A pitch moved by diatonic steps in the key (the letter moves, the key signature's
 * accidental applies, a chromatic note keeps its offset) or by semitones
 * (docs/spec/music.md, Op catalog › moveNotes). Steps go from the letter the note is
 * `written` on, else from the key's.
 */
export function nudgePitch(
  pitch: number,
  by: { steps?: number; semitones?: number },
  key: KeyInfo,
  written?: string[],
): number {
  if (by.steps !== undefined) return diatonicStep(pitch, by.steps, key, written)
  return pitch + (by.semitones ?? 0)
}

/** One pitch of a written event with its own velocity and tie. */
interface ChordPart {
  pitch: number
  vel?: number
  tie: boolean
  /** its chosen tab string */
  string?: number
}
/** A note's pitches: `pitch` first, then its chord in order. */
export function chordParts(event: NoteEvent): ChordPart[] {
  if (event.pitch === null) return []
  const tied = (p: number) =>
    event.tie === true || (Array.isArray(event.tie) && event.tie.includes(p))
  return [
    { pitch: event.pitch, vel: event.vel, tie: tied(event.pitch), string: event.strings?.[0] },
    ...(event.chord ?? []).map((p, i) => ({
      pitch: p,
      vel: event.chordVel?.[i],
      tie: tied(p),
      string: event.strings?.[i + 1],
    })),
  ]
}
/** Write `main` and the other pitches back, the chord sorted, ties and velocities kept. */
export function setChordParts(event: NoteEvent, main: ChordPart, others: ChordPart[]): void {
  const sorted = [...others].sort((a, b) => a.pitch - b.pitch)
  const allTied = event.tie === true
  const hadChordVel = !!event.chordVel
  event.pitch = main.pitch
  if (main.vel === undefined) delete event.vel
  else event.vel = main.vel
  if (sorted.length) {
    event.chord = sorted.map((p) => p.pitch)
    if (hadChordVel) event.chordVel = sorted.map((p) => p.vel ?? 1)
  } else {
    for (const key of ['chord', 'chordVel', 'blend', 'arp'] as const) delete event[key]
  }
  const parts = [main, ...sorted]
  setStrings(
    event,
    parts.map((p) => p.string),
  )
  if (event.tie !== undefined) {
    if (allTied && parts.every((p) => p.tie)) event.tie = true
    else {
      const tied = parts.filter((p) => p.tie).map((p) => p.pitch)
      if (tied.length) event.tie = tied
      else delete event.tie
    }
  }
}

/**
 * One pitch of a note alone, with its own velocity and tie: what the editor copies for
 * a single selected chord note (docs/spec/music.md, Op catalog › deleteNote).
 */
export function chordNote(event: NoteEvent, pitch: number): NoteEvent {
  const part = chordParts(event).find((p) => p.pitch === pitch)
  const out: NoteEvent = structuredClone(event)
  if (!part) return out
  setChordParts(out, part, [])
  if (part.tie) out.tie = true
  else delete out.tie
  return out
}

/** `paste` (docs/spec/music.md, Clipboard). */
export function paste(doc: MusicDoc, op: Extract<MusicOp, { op: 'paste' }>): string {
  const section = findSection(doc, op.section)
  findBar(section, op.bar)
  if (op.clip.kind === 'notes') {
    const clip = op.clip as NotesClip
    const track = findTrack(doc, op.track, 'notes')
    const note = op.note ?? 1
    const events = clone(clip.events)
    fitPastedLyrics(events, doc)
    const target = voiceList(doc, section, op.bar, track, op.voice)
    checkNote(target.events, note)
    const group = tupletGroupAt(target.events, note - 1)
    if (group && group.first !== note - 1)
      throw rejected('paste at a note outside a tuplet group (or its first note)', op.op)
    if (op.mode === 'insert') {
      target.events.splice(note - 1, 0, ...events)
      target.save(cutToBar(target.events, target.ticks))
      return `${section.name} bar ${op.bar}: ${events.length} events inserted before note ${note}`
    }
    let rest = events
    let lost = 0
    let b = op.bar
    for (; rest.length && b <= section.bars.length; b++) {
      const list = b === op.bar ? target : voiceList(doc, section, b, track, op.voice)
      const at = b === op.bar ? startOf(list.events, note - 1) : 0
      const taken = takeTicks(rest, list.ticks - at)
      lost += taken.lost
      list.save(overwrite(list.events, at, taken.chunk, list.ticks))
      rest = taken.rest
    }
    const cut = rest.some((e) => !e.grace)
    return `${section.name} bars ${op.bar}-${b - 1}: ${events.length} events pasted${cut ? ", the rest cut at the section's end" : ''}${lost ? `, ${lost} tuplet groups across a bar line became rests` : ''}`
  }
  const clip = op.clip as BarsClip
  const notes = notesTracks(doc)
  const tracks = op.tracks
    ? op.tracks.map((id) => findTrack(doc, id, 'notes'))
    : notes.slice(op.track ? notes.indexOf(findTrack(doc, op.track, 'notes')) : 0)
  if (op.mode === 'insert') {
    if (section.bars.length + clip.bars.length > MAX_BARS)
      throw rejected(`a section keeps at most ${MAX_BARS} bars; delete bars first`, op.op)
    section.bars.splice(op.bar - 1, 0, ...clip.bars.map(emptyBar))
  }
  let written = 0
  clip.bars.forEach((source, k) => {
    const b = op.bar + k
    if (b > section.bars.length) return
    const bar = section.bars[b - 1]!
    const context = contextOf(doc, section, b)
    tracks.forEach((t, i) => {
      const events = source.notes[i]
      if (!events) return
      const filled = voicesIn(events).flatMap((v) =>
        cutToBar(clone(voiceEvents(events, v)), context.ticks).map((e) => {
          if (v === 1) delete e.voice
          else e.voice = v
          return e
        }),
      )
      fitPastedLyrics(filled, doc)
      // a bar of plain rests is an empty bar
      const empty = filled.every((e) => e.pitch === null && Object.keys(e).length === 2)
      if (empty) delete bar.notes[t.id]
      else bar.notes[t.id] = filled
      const clef = source.clefs?.[i]
      if (clef && !DRUM_PRESETS.includes(t.instrument.preset)) setBarClef(bar, t.id, clef)
    })
    if (source.chords) {
      const chords = source.chords.filter((c) => c.beat <= context.timeSig[0])
      if (chords.length) bar.chords = clone(chords).sort((x, y) => x.beat - y.beat)
      else delete bar.chords
    }
    written++
  })
  const left = clip.tracks.length - tracks.length
  return `${section.name} bar ${op.bar}: ${written} bars ${op.mode === 'insert' ? 'inserted' : 'pasted'}${left > 0 ? `, ${left} clip tracks left out (no notes track for them)` : ''}`
}

export function emptyBar(): Bar {
  return { notes: {} }
}

/** Drum rows cut or padded to a new global time signature. */
export function resizeDrums(doc: MusicDoc): void {
  const length = barSteps(doc.global.timeSig)
  const resize = (p: AutoPattern | null | undefined) => {
    if (p?.role === 'drums') p.steps = Array.from({ length }, (_, i) => p.steps[i] ?? 0)
  }
  for (const track of doc.tracks) resize(track.pattern)
  for (const section of doc.sections) {
    for (const p of Object.values(section.patterns ?? {})) resize(p)
    for (const bar of section.bars) for (const p of Object.values(bar.patterns ?? {})) resize(p)
  }
}

/** Where each two-note tremolo that has no second note is, by its first note. */
export function loosePairs(doc: MusicDoc): Map<NoteEvent, string> {
  const out = new Map<NoteEvent, string>()
  for (const section of doc.sections)
    section.bars.forEach((bar, b) => {
      for (const events of Object.values(bar.notes)) {
        if (!events.some((e) => e.trem?.pair)) continue
        for (const voice of voicesIn(events)) {
          const own = voiceEvents(events, voice)
          own.forEach((event, i) => {
            if (loosePair(own, i)) out.set(event, `${section.name} bar ${b + 1} note ${i + 1}`)
          })
        }
      }
    })
  return out
}

/** Every bar's length and time signature, by bar. */
export function barSigs(doc: MusicDoc): Map<Bar, BarContext> {
  const out = new Map<Bar, BarContext>()
  for (const section of doc.sections)
    sectionContexts(doc, section).forEach((c, b) => out.set(section.bars[b]!, c))
  return out
}

const beatTicks = (timeSig: BarContext['timeSig']) => TICKS_PER_WHOLE / timeSig[1]
const round = (n: number) => Math.round(n * 100) / 100
/** A tick of a bar as a person reads it: "beat 4", "beat 3.5" (in the bar's time signature). */
const beatName = (at: number, timeSig: BarContext['timeSig']) =>
  `beat ${round(at / beatTicks(timeSig) + 1)}`
/** A length in beats: "2 beats", "1 beat". */
const beatCount = (ticks: number, timeSig: BarContext['timeSig']) => {
  const n = round(ticks / beatTicks(timeSig))
  return `${n} beat${n === 1 ? '' : 's'}`
}

/**
 * Bars whose length an op changed are re-filled to their new length, voice by voice,
 * and lose chords past their beats (docs/spec/music.md, Bar integrity). A mid-bar tempo
 * the new length leaves at or past the bar's end refuses the op: moving it would change
 * where the music speeds up or slows down, and the file cannot hold it (format-ops.md).
 * Then every bar is checked as the reader checks it (`barMisfit`): an op never leaves a
 * score that does not open again.
 */
export function refillChanged(doc: MusicDoc, before: Map<Bar, BarContext>): void {
  for (const section of doc.sections)
    sectionContexts(doc, section).forEach((context, b) => {
      const bar = section.bars[b]!
      const old = before.get(bar)
      const where = `${section.name} bar ${b + 1}`
      if (old && (old.ticks !== context.ticks || old.timeSig[0] !== context.timeSig[0]))
        refill(where, bar, context)
      // a curve's points past a bar that got shorter go; the line to the next point stays
      mapBarCurves(bar, (points) => points.filter((p) => p.at < context.ticks))
      if ((bar.tempoAt?.length ?? 0) > MAX_TEMPO_AT)
        throw new OpError(
          `${where}: a bar keeps at most ${MAX_TEMPO_AT} tempo changes`,
          'op_rejected',
        )
      const misfit = barMisfit(bar, context.ticks, context.timeSig[0])
      if (!misfit) return
      if ('chord' in misfit)
        throw new OpError(
          `${where}: the chord on beat ${misfit.chord} lies past the bar's ${context.timeSig[0]} beats`,
          'op_rejected',
        )
      if ('ramp' in misfit)
        throw new OpError(
          `${where}: a ramp on ${beatName(misfit.ramp, context.timeSig)} lies past the bar's end (${beatCount(context.ticks, context.timeSig)})`,
          'op_rejected',
        )
      const at = bar.tempoAt![misfit.tempoAt]!.at
      throw new OpError(
        misfit.late
          ? `${where}: a tempo change on ${beatName(at, context.timeSig)} lies past the bar's end (${beatCount(context.ticks, context.timeSig)})`
          : `${where}: the tempo changes are not in order`,
        'op_rejected',
      )
    })
}

/** A bar whose length changed, re-filled to its new length (`refillChanged`). */
function refill(where: string, bar: Bar, context: BarContext): void {
  const late = bar.tempoAt?.find((t) => t.at >= context.ticks)
  if (late)
    throw new OpError(
      `${where}: the tempo change on ${beatName(late.at, context.timeSig)} would lie past the bar's new length of ${beatCount(context.ticks, context.timeSig)}; move or remove it first`,
      'op_rejected',
    )
  if ((bar.ramp?.at ?? 0) >= context.ticks)
    throw new OpError(
      `${where}: the ramp on ${beatName(bar.ramp!.at!, context.timeSig)} would lie past the bar's new length of ${beatCount(context.ticks, context.timeSig)}; move or remove it first`,
      'op_rejected',
    )
  for (const [trackId, events] of Object.entries(bar.notes))
    bar.notes[trackId] = voicesIn(events).flatMap((v) =>
      cutToBar(voiceEvents(events, v), context.ticks).map((e) => {
        if (v !== 1) e.voice = v
        return e
      }),
    )
  if (bar.chords) {
    bar.chords = bar.chords.filter((c) => c.beat <= context.timeSig[0])
    if (!bar.chords.length) delete bar.chords
  }
}
