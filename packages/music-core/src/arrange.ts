// SPDX-License-Identifier: Apache-2.0
/**
 * The arranger (docs/spec/music.md, Arranger): the form expanded into a timeline and a
 * flat event list per track. Beats are quarter notes; `bar` is the bar's index in the
 * expanded form.
 */
import {
  barBeats,
  barEvents,
  durationTicks,
  type AutoPattern,
  type Bar,
  type MusicDoc,
  type Section,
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
}
export interface ChordSpan {
  start: number
  end: number
  chord: ChordInfo | null
}
export interface Arrangement {
  barBeats: number
  secondsPerBeat: number
  totalBeats: number
  bars: TimelineBar[]
  chords: ChordSpan[]
  tracks: { track: Track; events: ArrangedEvent[] }[]
}

const TICK_BEATS = 0.25

export function timeline(doc: MusicDoc): TimelineBar[] {
  const length = barBeats(doc.global.timeSig)
  const bars: TimelineBar[] = []
  const passes = new Map<string, number>()
  for (const id of doc.form) {
    const section = doc.sections.find((s) => s.id === id)
    if (!section) continue
    const pass = passes.get(id) ?? 0
    passes.set(id, pass + 1)
    section.bars.forEach((_, i) =>
      bars.push({ section, bar: i + 1, start: bars.length * length, pass }),
    )
  }
  return bars
}

const barOf = (t: TimelineBar): Bar => t.section.bars[t.bar - 1]!

/** The chord timeline: a chord lasts until the next one; unknown symbols are "no chord". */
export function chordSpans(doc: MusicDoc, bars: TimelineBar[]): ChordSpan[] {
  const beatUnit = 4 / doc.global.timeSig[1]
  const end = bars.length * barBeats(doc.global.timeSig)
  const spans: ChordSpan[] = []
  for (const t of bars)
    for (const slot of [...(barOf(t).chords ?? [])].sort((a, b) => a.beat - b.beat)) {
      const start = t.start + (slot.beat - 1) * beatUnit
      if (spans.length) spans[spans.length - 1]!.end = start
      spans.push({ start, end, chord: parseChord(slot.symbol) ?? null })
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

function notesEvents(doc: MusicDoc, track: Track, bars: TimelineBar[]): ArrangedEvent[] {
  const length = barBeats(doc.global.timeSig)
  const out: ArrangedEvent[] = []
  let tied: { event: ArrangedEvent; pitch: number } | null = null
  bars.forEach((t, index) => {
    let at = 0
    for (const note of barEvents(doc, barOf(t), track.id)) {
      if (at >= length) break
      const dur = Math.min(durationTicks(note.dur) * TICK_BEATS, length - at)
      if (tied && tied.event.start + tied.event.dur !== t.start + at) tied = null
      if (note.pitch !== null && tied && tied.pitch === note.pitch) {
        tied.event.dur += dur
      } else if (note.pitch !== null) {
        const event = {
          start: t.start + at,
          dur,
          pitches: [note.pitch],
          vel: note.vel ?? 1,
          bar: index,
        }
        out.push(event)
        tied = note.tie ? { event, pitch: note.pitch } : null
        at += dur
        continue
      }
      if (note.pitch === null || !note.tie) tied = null
      at += dur
    }
  })
  return out
}

const voicing = (chord: ChordInfo, low: number) =>
  chord.tones.map((pc) => lowestAtOrAbove(pc, low)).sort((a, b) => a - b)

/** The pieces of a span inside each bar, with that bar's pattern. */
function pieces(span: ChordSpan, bars: TimelineBar[], length: number, track: Track) {
  const out: { start: number; end: number; bar: number; pattern: AutoPattern }[] = []
  const first = Math.floor(span.start / length)
  const last = Math.min(bars.length - 1, Math.ceil(span.end / length) - 1)
  for (let i = first; i <= last; i++) {
    const t = bars[i]!
    const pattern = effectivePattern(track, t)
    if (!pattern) continue
    out.push({
      start: Math.max(span.start, t.start),
      end: Math.min(span.end, t.start + length),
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
  const length = barBeats(doc.global.timeSig)
  const out: ArrangedEvent[] = []
  if (track.role === 'drums') {
    bars.forEach((t, index) => {
      const pattern = effectivePattern(track, t)
      if (pattern?.role !== 'drums') return
      pattern.steps.forEach((vel, step) => {
        if (vel > 0 && step * TICK_BEATS < length)
          out.push({
            start: t.start + step * TICK_BEATS,
            dur: TICK_BEATS,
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
    const parts = pieces(span, bars, length, track)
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
  const length = barBeats(doc.global.timeSig)
  return {
    barBeats: length,
    secondsPerBeat: 60 / doc.global.bpm,
    totalBeats: bars.length * length,
    bars,
    chords: spans,
    tracks: doc.tracks.map((track) => ({
      track,
      events:
        track.kind === 'notes'
          ? notesEvents(doc, track, bars)
          : autoEvents(doc, track, bars, spans),
    })),
  }
}
