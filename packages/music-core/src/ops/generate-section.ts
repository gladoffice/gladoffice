// SPDX-License-Identifier: Apache-2.0
/**
 * The intro and the ending that `addSection` makes from the song's own chords
 * (docs/spec/music/editor.md, Accompaniment styles › Intro and ending). Only the band plays them.
 */
import { chordSpans, sectionTempo, timeline, type TimelineBar } from '../arrange'
import { tempoMap } from '../arrange-tempo'
import {
  barBeats,
  BPM_RANGE,
  clone,
  type AutoPattern,
  type Bar,
  type MusicDoc,
  type PatternOverrides,
  type Section,
} from '../model'
import { parseChord, parseKey } from '../theory'

export type GeneratedSection = 'intro' | 'ending'

const INTRO_BARS = 4
const TAG_BARS = 2
/** the ending slows to this share of the tempo */
const SLOWER = 0.8

/** The played bars' chords in new bars, with the key, meter and tempo they start in. */
function chordBars(doc: MusicDoc, all: TimelineBar[], from: number, to: number, bpm: number) {
  const spans = chordSpans(doc, all)
  let { key, timeSig } = doc.global
  return all.slice(from, to).map((t, i): Bar => {
    const { chords: written = [], partial } = t.section.bars[t.bar - 1]!
    const chords = clone(written)
    // the first bar may go on with a chord that began before it
    const held = spans.find((s) => s.start <= t.start && t.start < s.end)?.chord
    if (!i && held && !chords.some((c) => c.beat === 1))
      chords.unshift({ beat: 1, symbol: held.symbol })
    const bar: Bar = { notes: {}, ...(chords.length ? { chords } : {}) }
    if (t.key !== key) bar.key = key = t.key
    if (`${t.timeSig}` !== `${timeSig}`) bar.timeSig = timeSig = [...t.timeSig]
    if (partial !== undefined) bar.partial = partial
    if (!i && bpm !== doc.global.bpm) bar.tempo = bpm
    return bar
  })
}

/** The band on the last bar: one long chord and one stroke of the kick and the hi-hat. */
function lastStroke(doc: MusicDoc, own: PatternOverrides | undefined, beats: number) {
  const patterns: PatternOverrides = {}
  const held = doc.tracks.some(
    (t) => t.role === 'pad' && (own && t.id in own ? own[t.id] : t.pattern),
  )
  for (const track of doc.tracks) {
    const pattern = own && track.id in own ? own[track.id] : track.pattern
    if (!pattern || pattern.role === 'pad') continue
    let last: AutoPattern | null = null
    if (pattern.role === 'bass') last = { ...pattern, hits: [{ beat: 0, dur: beats, interval: 0 }] }
    else if (pattern.role === 'arp' && !held)
      last = { ...pattern, rate: 4, velocities: [1, ...Array<number>(Math.ceil(beats)).fill(0)] }
    else if (pattern.role === 'drums' && ['kick', 'hat'].includes(track.instrument.preset))
      last = { ...pattern, steps: pattern.steps.map((_, i) => (i ? 0 : 1)) }
    patterns[track.id] = clone(last)
  }
  return patterns
}

/** The section's bars and the band's patterns in it; null when the song has no chord there. */
export function generatedSection(
  doc: MusicDoc,
  kind: GeneratedSection,
): Pick<Section, 'bars' | 'patterns'> | null {
  const all = timeline(doc)
  const intro = kind === 'intro'
  const source = (intro ? all[0] : all.at(-1))!
  // the bars the form's first section plays, or all
  let end = intro ? all.findIndex((t) => t.section !== source.section || t.pass > 0) : all.length
  if (end < 0) end = all.length
  const from = Math.max(0, end - (intro ? INTRO_BARS : TAG_BARS))
  // the ending's is the one played last: a tempo in another volta is not heard there
  const bpm = Math.round(
    intro
      ? sectionTempo(doc, source.section)[0]![0]!.from
      : 60 / tempoMap(doc, all, Infinity, []).at(-1)!.spb,
  )
  const bars = chordBars(doc, all, from, end, bpm)
  if (!bars.some((bar) => bar.chords)) return null
  // a style of that section alone is the new one's too, a band silent there plays
  const own = source.section.patterns
  const patterns = own && Object.values(own).some(Boolean) ? clone(own) : undefined
  if (!intro) {
    const key = parseKey(source.key)
    const heard = chordSpans(doc, all).at(-1)?.chord?.symbol
    const tonic = key ? `${key.tonic}${key.mode === 'minor' ? 'm' : ''}` : heard!
    // the song's own colour of the home chord when it ends on it
    const home = heard && parseChord(heard)?.root === parseChord(tonic)?.root ? heard : tonic
    bars.at(-1)!.ramp = { bpm: Math.max(BPM_RANGE.min, Math.round(bpm * SLOWER)), bars: 1 }
    bars.push({
      notes: {},
      chords: [{ beat: 1, symbol: home }],
      patterns: lastStroke(doc, patterns, barBeats(source.timeSig)),
    })
  }
  return { bars, ...(patterns ? { patterns } : {}) }
}
