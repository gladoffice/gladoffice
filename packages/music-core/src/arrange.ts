// SPDX-License-Identifier: Apache-2.0
/**
 * The arranger (docs/spec/music.md, Arranger): the form expanded into a timeline and a
 * flat event list per track. Beats are quarter notes; `bar` is the bar's index in the
 * expanded form.
 */
import {
  DYNAMIC_LEVELS,
  TICKS_PER_QUARTER,
  barBeats,
  barEvents,
  durationTicks,
  eventPitches,
  sectionContexts,
  tiedPitches,
  timeVoice,
  voiceEvents,
  voicesIn,
  type AutoPattern,
  type Bar,
  type MusicDoc,
  type NoteEvent,
  type Section,
  type TimeSig,
  type Track,
} from './model'
import { lowestAtOrAbove, parseChord, type ChordInfo } from './theory'

export interface ArrangedEvent {
  start: number
  dur: number
  pitches: number[]
  vel: number
  bar: number
}
export interface TimelineBar {
  section: Section
  /** 1-based bar of the section */
  bar: number
  start: number
  /** the n-th time the form plays this section, from 0 */
  pass: number
  /** the bar's length in quarter-note beats */
  beats: number
  timeSig: TimeSig
  key: string
  /** the pass through the bar's repeat, from 1 (1 outside repeats) */
  repeatPass: number
}
export interface ChordSpan {
  start: number
  end: number
  chord: ChordInfo | null
}
/** From `beat` on, each beat lasts `spb` seconds; `seconds` is the time at `beat`. */
export interface TempoSegment {
  beat: number
  seconds: number
  spb: number
}
export interface Arrangement {
  /** the global time signature's bar length; a bar's own is `bars[i].beats` */
  barBeats: number
  /** at the global tempo; the tempo map is `tempo` */
  secondsPerBeat: number
  totalBeats: number
  bars: TimelineBar[]
  chords: ChordSpan[]
  tracks: { track: Track; events: ArrangedEvent[] }[]
  tempo: TempoSegment[]
}

/** a drum step: a 16th */
const STEP_BEATS = 0.25
const EPS = 1e-9

/**
 * The bars of a section in play order, repeats, voltas and D.C./D.S. written out
 * (docs/spec/music.md, Schema 2): the written index and the repeat pass, from 1.
 */
export function playOrder(bars: Bar[]): { index: number; pass: number }[] {
  const out: { index: number; pass: number }[] = []
  const lastEnding = Math.max(0, ...bars.flatMap((b) => b.ending ?? []))
  let start = 0
  let pass = 1
  let done = false
  let jumped = false
  /** after the D.C. or D.S.: repeats are not taken, voltas play their last ending */
  let navigated = false
  for (let i = 0; i < bars.length && out.length < 100_000;) {
    const bar = bars[i]!
    if (navigated) {
      if (bar.ending && !bar.ending.includes(lastEnding)) {
        i++
        continue
      }
      out.push({ index: i, pass: bar.ending ? lastEnding : 1 })
      if (bar.fine) break
      const coda = bar.toCoda ? bars.findIndex((b, k) => k > i && b.coda) : -1
      i = coda > i ? coda : i + 1
      continue
    }
    if (bar.repeatStart && !jumped) {
      start = i
      pass = 1
      done = false
    }
    jumped = false
    if (bar.ending && !bar.ending.includes(pass)) {
      i++
      continue
    }
    if (done && !bar.ending) {
      pass = 1
      done = false
    }
    out.push({ index: i, pass })
    if (bar.repeatEnd !== undefined) {
      if (pass < bar.repeatEnd) {
        pass++
        i = start
        jumped = true
        continue
      }
      done = true
      start = i + 1
    }
    if (bar.jump) {
      navigated = true
      i =
        bar.jump === 'dc'
          ? 0
          : Math.max(
              0,
              bars.findIndex((b) => b.segno),
            )
      continue
    }
    i++
  }
  return out
}

export function timeline(doc: MusicDoc): TimelineBar[] {
  const bars: TimelineBar[] = []
  const passes = new Map<string, number>()
  let start = 0
  for (const id of doc.form) {
    const section = doc.sections.find((s) => s.id === id)
    if (!section) continue
    const pass = passes.get(id) ?? 0
    passes.set(id, pass + 1)
    const contexts = sectionContexts(doc, section)
    for (const { index, pass: repeatPass } of playOrder(section.bars)) {
      const { timeSig, key, ticks } = contexts[index]!
      const beats = ticks / TICKS_PER_QUARTER
      bars.push({ section, bar: index + 1, start, pass, beats, timeSig, key, repeatPass })
      start += beats
    }
  }
  return bars
}

const barOf = (t: TimelineBar): Bar => t.section.bars[t.bar - 1]!

/** The index of the timeline bar that holds `beat` (the last bar for a beat past the end). */
export function barIndexAt(bars: TimelineBar[], beat: number): number {
  let lo = 0
  let hi = bars.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (bars[mid]!.start <= beat + EPS) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The chord timeline: a chord lasts until the next one; unknown symbols are "no chord". */
export function chordSpans(doc: MusicDoc, bars: TimelineBar[]): ChordSpan[] {
  const last = bars.at(-1)
  const end = last ? last.start + last.beats : 0
  const spans: ChordSpan[] = []
  for (const t of bars) {
    const beatUnit = 4 / t.timeSig[1]
    for (const slot of [...(barOf(t).chords ?? [])].sort((a, b) => a.beat - b.beat)) {
      const start = t.start + (slot.beat - 1) * beatUnit
      if (spans.length) spans[spans.length - 1]!.end = start
      spans.push({ start, end, chord: parseChord(slot.symbol) ?? null })
    }
  }
  return spans.filter((s) => s.end > s.start)
}

/** The pattern an auto track plays in a bar: bar over section over track; null is silent. */
export function effectivePattern(track: Track, t: TimelineBar): AutoPattern | null {
  const bar = barOf(t).patterns
  if (bar && track.id in bar) return bar[track.id] ?? null
  const section = t.section.patterns
  if (section && track.id in section) return section[track.id] ?? null
  return track.pattern ?? null
}

// ── notes tracks ──────────────────────────────────────────────────────

/** A note of a notes track before expression: its first event's marks. */
interface Played {
  start: number
  dur: number
  pitch: number
  vel: number
  bar: number
  event: NoteEvent
}
/** A mark at a time: an event's dynamic, hairpin, pedal or fermata. */
interface Mark {
  at: number
  dur: number
  event: NoteEvent
}

/** a 32nd, in beats: an acciaccatura's length */
const ACCIACCATURA = 0.125

/** The notes of one voice of one bar, one per pitch, grace notes placed, ties not yet joined. */
function voiceNotes(events: NoteEvent[], t: TimelineBar, index: number, marks: Mark[]) {
  const out: (Played & { tie: boolean })[] = []
  const play = (event: NoteEvent, start: number, dur: number) => {
    const tied = tiedPitches(event)
    for (const pitch of eventPitches(event))
      out.push({
        start,
        dur,
        pitch,
        vel: event.vel ?? 1,
        bar: index,
        event,
        tie: tied.includes(pitch),
      })
  }
  let graces: { event: NoteEvent; written: number }[] = []
  for (const { event, start, ticks } of timeVoice(events)) {
    const at = start / TICKS_PER_QUARTER
    if (at >= t.beats - EPS) break
    if (event.grace) {
      graces.push({ event, written: durationTicks(event.dur) / TICKS_PER_QUARTER })
      continue
    }
    let begin = t.start + at
    let dur = Math.min(ticks / TICKS_PER_QUARTER, t.beats - at)
    marks.push({ at: begin, dur, event })
    if (event.pitch === null) {
      graces = []
      continue
    }
    if (graces.length) {
      const wanted = graces.map((g) =>
        g.event.grace === 'acciaccatura' ? Math.min(ACCIACCATURA, g.written) : g.written,
      )
      const sum = wanted.reduce((a, b) => a + b, 0)
      const scale = Math.min(1, dur / 2 / sum)
      graces.forEach((g, k) => {
        const len = wanted[k]! * scale
        play(g.event, begin, len)
        marks.push({ at: begin, dur: len, event: g.event })
        begin += len
        dur -= len
      })
      graces = []
    }
    play(event, begin, dur)
  }
  return out
}

const LEVELS = Object.values(DYNAMIC_LEVELS).sort((a, b) => a - b)
const stepLevel = (level: number, kind: 'cresc' | 'dim') =>
  kind === 'cresc'
    ? (LEVELS.find((l) => l > level + EPS) ?? level)
    : ([...LEVELS].reverse().find((l) => l < level - EPS) ?? level)

/** The level from `at` on: `level`, ramping linearly to `to` at `until` when given. */
interface LevelEntry {
  at: number
  level: number
  until?: number
  to?: number
}

/** The track's dynamic level over time from its marks (docs/spec/music.md, Schema 2). */
function levels(marks: Mark[], end: number): LevelEntry[] {
  const out: LevelEntry[] = [{ at: -Infinity, level: 1 }]
  let level = 1
  let open: { at: number; from: number; kind: 'cresc' | 'dim' } | undefined
  const close = (hairpin: NonNullable<typeof open>, at: number, target: number | undefined) => {
    const to = target ?? stepLevel(hairpin.from, hairpin.kind)
    out.push({ at: hairpin.at, level: hairpin.from, until: at, to }, { at, level: to })
    level = to
  }
  for (const { at, event } of marks) {
    if (open && (event.dyn || event.hairpin)) {
      close(open, at, event.dyn && DYNAMIC_LEVELS[event.dyn])
      open = undefined
    }
    if (event.dyn) {
      level = DYNAMIC_LEVELS[event.dyn]
      out.push({ at, level })
    }
    if (event.hairpin === 'cresc' || event.hairpin === 'dim')
      open = { at, from: level, kind: event.hairpin }
  }
  if (open) close(open, end, undefined)
  return out
}

function levelAt(entries: LevelEntry[], at: number): number {
  let found = entries[0]!
  for (const entry of entries) if (entry.at <= at + EPS) found = entry
  if (found.until === undefined || found.to === undefined) return found.level
  const t = Math.min(1, (at - found.at) / Math.max(EPS, found.until - found.at))
  return found.level + (found.to - found.level) * t
}

/** The sustain pedal's down spans from its marks; one never lifted lifts at `end`. */
function pedalSpans(marks: Mark[], end: number): [number, number][] {
  const spans: [number, number][] = []
  let down: number | null = null
  for (const { at, event } of marks) {
    if (!event.pedal) continue
    if (down !== null && event.pedal !== 'down') {
      spans.push([down, at])
      down = null
    }
    if (event.pedal !== 'up' && down === null) down = at
  }
  if (down !== null) spans.push([down, end])
  return spans
}

function notesEvents(
  doc: MusicDoc,
  track: Track,
  bars: TimelineBar[],
  end: number,
  fermatas: [number, number][],
): ArrangedEvent[] {
  const notes: Played[] = []
  const marks: Mark[] = []
  /** tied notes by voice and pitch */
  const tied = new Map<string, Played>()
  bars.forEach((t, index) => {
    const events = barEvents(doc, barOf(t), track.id, t.beats * TICKS_PER_QUARTER)
    for (const voice of voicesIn(events)) {
      for (const note of voiceNotes(voiceEvents(events, voice), t, index, marks)) {
        const { tie, ...played } = note
        if (note.event.grace) {
          notes.push(played)
          continue
        }
        // a tie joins the voice's next note of the same pitch when it follows at once
        const key = `${voice}:${note.pitch}`
        const previous = tied.get(key)
        tied.delete(key)
        if (previous && Math.abs(previous.start + previous.dur - note.start) < EPS) {
          previous.dur += note.dur
          if (tie) tied.set(key, previous)
          continue
        }
        notes.push(played)
        if (tie) tied.set(key, played)
      }
    }
  })
  marks.sort((a, b) => a.at - b.at)
  for (const m of marks) if (m.event.art?.includes('fermata')) fermatas.push([m.at, m.at + m.dur])
  const dynamics = levels(marks, end)
  const pedal = pedalSpans(marks, end)
  return notes
    .map((n) => {
      let dur = n.event.art?.includes('staccato') ? n.dur / 2 : n.dur
      const stop = n.start + dur
      const held = pedal.find(([from, to]) => from < stop - EPS && stop < to - EPS)
      if (held) dur = held[1] - n.start
      const accent = n.event.art?.includes('accent') ? 1.3 : 1
      return {
        start: n.start,
        dur,
        pitches: [n.pitch],
        vel: n.vel * levelAt(dynamics, n.start) * accent,
        bar: n.bar,
      }
    })
    .sort((a, b) => a.start - b.start)
}

// ── the tempo map ─────────────────────────────────────────────────────

/** BPM at the start and end of each written bar of a section (linear between). */
function sectionTempo(doc: MusicDoc, section: Section): [number, number][] {
  const contexts = sectionContexts(doc, section)
  const beats = contexts.map((c) => c.ticks / TICKS_PER_QUARTER)
  let bpm = doc.global.bpm
  let ramp: { from: number; to: number; total: number; done: number } | null = null
  return section.bars.map((bar, b) => {
    if (bar.tempo !== undefined) {
      bpm = bar.tempo
      ramp = null
    }
    if (bar.ramp) {
      const total = beats.slice(b, b + bar.ramp.bars).reduce((a, x) => a + x, 0)
      ramp = { from: bpm, to: bar.ramp.bpm, total, done: 0 }
    }
    if (!ramp) return [bpm, bpm]
    const r: { from: number; to: number; total: number; done: number } = ramp
    const first = r.from + ((r.to - r.from) * r.done) / r.total
    r.done += beats[b]!
    const last = r.from + ((r.to - r.from) * Math.min(r.done, r.total)) / r.total
    if (r.done >= r.total - EPS) {
      bpm = r.to
      ramp = null
    }
    return [first, last]
  })
}

function tempoMap(
  doc: MusicDoc,
  bars: TimelineBar[],
  end: number,
  fermatas: [number, number][],
): TempoSegment[] {
  const bySection = new Map<Section, [number, number][]>()
  const base: { beat: number; spb: number }[] = []
  for (const t of bars) {
    let tempo = bySection.get(t.section)
    if (!tempo) bySection.set(t.section, (tempo = sectionTempo(doc, t.section)))
    const [from, to] = tempo[t.bar - 1]!
    if (Math.abs(from - to) < EPS) base.push({ beat: t.start, spb: 60 / from })
    else
      for (let k = 0; k * STEP_BEATS < t.beats - EPS; k++) {
        const mid = Math.min(t.beats, (k + 0.5) * STEP_BEATS)
        base.push({
          beat: t.start + k * STEP_BEATS,
          spb: 60 / (from + ((to - from) * mid) / t.beats),
        })
      }
  }
  if (!base.length) base.push({ beat: 0, spb: 60 / doc.global.bpm })
  const cuts = [
    ...new Set([...base.map((b) => b.beat), ...fermatas.flat().filter((x) => x < end)]),
  ].sort((a, b) => a - b)
  const out: TempoSegment[] = []
  let k = 0
  for (const [i, beat] of cuts.entries()) {
    const next = cuts[i + 1] ?? beat + 1
    while (k + 1 < base.length && base[k + 1]!.beat <= beat + EPS) k++
    const mid = (beat + next) / 2
    const spb = base[k]!.spb * (fermatas.some(([a, b]) => a <= mid && mid < b) ? 2 : 1)
    const last = out.at(-1)
    if (last && Math.abs(last.spb - spb) < 1e-12) continue
    out.push({
      beat,
      seconds: last ? last.seconds + (beat - last.beat) * last.spb : beat * spb,
      spb,
    })
  }
  return out
}

/** The index of the last segment whose `key` is at or before `value`. */
function segmentIndex(tempo: TempoSegment[], key: 'beat' | 'seconds', value: number): number {
  let lo = 0
  let hi = tempo.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tempo[mid]![key] <= value + EPS) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The time in seconds at a beat of the arrangement. */
export function secondsAt(arrangement: Pick<Arrangement, 'tempo'>, beat: number): number {
  const s = arrangement.tempo[segmentIndex(arrangement.tempo, 'beat', beat)]!
  return s.seconds + (beat - s.beat) * s.spb
}

/** Seconds that `beats` last from `start` (exactly `beats × spb` inside one segment). */
export function secondsFor(
  arrangement: Pick<Arrangement, 'tempo'>,
  start: number,
  beats: number,
): number {
  const i = segmentIndex(arrangement.tempo, 'beat', start)
  const next = arrangement.tempo[i + 1]
  if (!next || start + beats <= next.beat + EPS) return beats * arrangement.tempo[i]!.spb
  return secondsAt(arrangement, start + beats) - secondsAt(arrangement, start)
}

/** The beat at a time in seconds (the inverse of `secondsAt`). */
export function beatAt(arrangement: Pick<Arrangement, 'tempo'>, seconds: number): number {
  const s = arrangement.tempo[segmentIndex(arrangement.tempo, 'seconds', seconds)]!
  return s.beat + (seconds - s.seconds) / s.spb
}

// ── auto tracks ───────────────────────────────────────────────────────

const voicing = (chord: ChordInfo, low: number) =>
  chord.tones.map((pc) => lowestAtOrAbove(pc, low)).sort((a, b) => a - b)

/** The pieces of a span inside each bar, with that bar's pattern. */
function pieces(span: ChordSpan, bars: TimelineBar[], track: Track) {
  const out: { start: number; end: number; bar: number; pattern: AutoPattern }[] = []
  for (let i = barIndexAt(bars, span.start); i < bars.length; i++) {
    const t = bars[i]!
    if (t.start >= span.end - EPS) break
    const pattern = effectivePattern(track, t)
    if (!pattern) continue
    out.push({
      start: Math.max(span.start, t.start),
      end: Math.min(span.end, t.start + t.beats),
      bar: i,
      pattern,
    })
  }
  return out
}

function autoEvents(
  doc: MusicDoc,
  track: Track,
  bars: TimelineBar[],
  spans: ChordSpan[],
): ArrangedEvent[] {
  const out: ArrangedEvent[] = []
  if (track.role === 'drums') {
    bars.forEach((t, index) => {
      const pattern = effectivePattern(track, t)
      if (pattern?.role !== 'drums') return
      pattern.steps.forEach((vel, step) => {
        if (vel > 0 && step * STEP_BEATS < t.beats - EPS)
          out.push({
            start: t.start + step * STEP_BEATS,
            dur: STEP_BEATS,
            pitches: [pattern.pitch ?? 60],
            vel,
            bar: index,
          })
      })
    })
    return out
  }
  for (const span of spans) {
    if (!span.chord) continue
    const chord = span.chord
    const parts = pieces(span, bars, track)
    if (track.role === 'pad') {
      // one event per run of bars with the same pad, so a held chord is not struck again
      let run: { start: number; end: number; bar: number; key: string; low: number } | null = null
      const flush = () => {
        if (run)
          out.push({
            start: run.start,
            dur: run.end - run.start,
            pitches: voicing(chord, run.low),
            vel: 1,
            bar: run.bar,
          })
        run = null
      }
      for (const part of parts) {
        if (part.pattern.role !== 'pad') continue
        const key = JSON.stringify(part.pattern)
        if (run && run.key === key && run.end === part.start) run.end = part.end
        else {
          flush()
          run = { start: part.start, end: part.end, bar: part.bar, key, low: part.pattern.low }
        }
      }
      flush()
    } else if (track.role === 'arp') {
      for (const part of parts) {
        const p = part.pattern
        if (p.role !== 'arp') continue
        const step = 4 / p.rate
        const tones = [lowestAtOrAbove(chord.root, p.rootLow), ...voicing(chord, p.low)]
        for (
          let k = Math.ceil((part.start - span.start) / step - 1e-9);
          span.start + k * step < part.end - 1e-9;
          k++
        ) {
          const order = p.order[k % p.order.length]!
          out.push({
            start: span.start + k * step,
            dur: step,
            pitches: [tones[order % tones.length]!],
            vel: p.velocities[k % p.velocities.length]!,
            bar: part.bar,
          })
        }
      }
    } else if (track.role === 'bass') {
      for (const part of parts) {
        const p = part.pattern
        if (p.role !== 'bass') continue
        const root = lowestAtOrAbove(chord.bass, p.low)
        const length = bars[part.bar]!.beats
        const lastHit = Math.max(0, ...p.hits.map((hit) => hit.beat))
        const firstRep = Math.max(0, Math.ceil((part.start - span.start - lastHit - 1e-9) / length))
        for (let rep = span.start + firstRep * length; rep < part.end; rep += length)
          for (const hit of p.hits) {
            const at = rep + hit.beat
            if (at >= part.start - 1e-9 && at < part.end - 1e-9 && at < span.end - 1e-9)
              out.push({
                start: at,
                dur: hit.dur,
                pitches: [root + hit.interval],
                vel: 1,
                bar: part.bar,
              })
          }
      }
    }
  }
  return out.sort((a, b) => a.start - b.start)
}

export function arrange(doc: MusicDoc): Arrangement {
  const bars = timeline(doc)
  const spans = chordSpans(doc, bars)
  const last = bars.at(-1)
  const totalBeats = last ? last.start + last.beats : 0
  const fermatas: [number, number][] = []
  const tracks = doc.tracks.map((track) => ({
    track,
    events:
      track.kind === 'notes'
        ? notesEvents(doc, track, bars, totalBeats, fermatas)
        : autoEvents(doc, track, bars, spans),
  }))
  return {
    barBeats: barBeats(doc.global.timeSig),
    secondsPerBeat: 60 / doc.global.bpm,
    totalBeats,
    bars,
    chords: spans,
    tracks,
    tempo: tempoMap(doc, bars, totalBeats, fermatas),
  }
}
