// SPDX-License-Identifier: Apache-2.0
/**
 * The arranger (docs/spec/music.md, Arranger): the form expanded into a timeline and a
 * flat event list per track. Beats are quarter notes; `bar` is the bar's index in the
 * expanded form.
 */
import {
  BASIC_DYNAMICS,
  DYNAMIC_LEVELS,
  TICKS_PER_QUARTER,
  accentLevels,
  isAccentDynamic,
  barBeats,
  barEvents,
  durationTicks,
  eventPitches,
  sectionContexts,
  tiedPitches,
  timeVoice,
  voiceEvents,
  voicesIn,
  PRESETS,
  type ArpPattern,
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
  /** schema 3: the sound falls from `vel` to `vel × recover` (an accent dynamic) */
  recover?: number
  /** schema 3: played pizzicato */
  pizz?: true
  /** schema 3: slurred from this previous pitch */
  from?: number
  /**
   * the beats the sustain pedal adds to `dur` (`dur` includes them): MIDI export writes the
   * note at `dur - held` and the pedal as CC64 (docs/spec/music/interchange.md, MIDI)
   */
  held?: number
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

/** How many leading items of `list` pass `test`, which holds for a prefix of the list. */
function prefixLength<T>(list: readonly T[], test: (item: T) => boolean): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (test(list[mid]!)) lo = mid + 1
    else hi = mid
  }
  return lo
}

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
  voice: number
  /** sounding over written length (a tuplet's m / n) */
  ratio: number
  /** the highest pitch of its event: an ornament plays on it */
  top: boolean
  /** schema 4: a blended chord's pitches, played as one event */
  blended?: number[]
}
/** A mark at a time: an event's dynamic, hairpin, pedal or fermata. */
interface Mark {
  at: number
  dur: number
  event: NoteEvent
  voice: number
  /** the timeline bar */
  bar: number
}

/** a 32nd, in beats: an acciaccatura's length */
const ACCIACCATURA = 0.125

/** The notes of one voice of one bar, one per pitch, grace notes placed, ties not yet joined. */
function voiceNotes(
  events: NoteEvent[],
  t: TimelineBar,
  index: number,
  marks: Mark[],
  voice: number,
) {
  const out: (Played & { tie: boolean })[] = []
  const play = (event: NoteEvent, start: number, dur: number, ratio = 1) => {
    const tied = tiedPitches(event)
    const pitches = eventPitches(event)
    if (event.blend && pitches.length > 1) {
      // schema 4: one event of every pitch, tied when every pitch is
      out.push({
        start,
        dur,
        pitch: pitches[0]!,
        blended: pitches,
        vel: event.vel ?? 1,
        bar: index,
        event,
        voice,
        ratio,
        top: true,
        tie: tied.length === pitches.length,
      })
      return
    }
    const top = Math.max(...pitches)
    for (const [i, pitch] of pitches.entries())
      out.push({
        start,
        dur,
        pitch,
        // schema 4: each chord pitch may have its own velocity
        vel: (i ? event.chordVel?.[i - 1] : undefined) ?? event.vel ?? 1,
        bar: index,
        event,
        voice,
        ratio,
        top: pitch === top,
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
    const ratio = ticks / durationTicks(event.dur)
    marks.push({ at: begin, dur, event, voice, bar: index })
    // schema 4: pedal marks inside the event, at their own time
    for (const mark of event.pedalAt ?? [])
      marks.push({
        at: begin + mark.at / TICKS_PER_QUARTER,
        dur: 0,
        event: { pitch: null, dur: event.dur, pedal: mark.pedal },
        voice,
        bar: index,
      })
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
        marks.push({ at: begin, dur: len, event: g.event, voice, bar: index })
        begin += len
        dur -= len
      })
      graces = []
    }
    play(event, begin, dur, ratio)
  }
  return out
}

/** hairpins without a target step within pp–ff (docs/spec/music.md, Schema 3) */
const LEVELS = BASIC_DYNAMICS.map((d) => DYNAMIC_LEVELS[d]).sort((a, b) => a - b)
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

/**
 * Level entries indexed for lookup: `ats` sorted, `latest[i]` the highest entry index
 * among the first i + 1 of them (a hairpin's entry comes after a later one).
 */
interface Levels {
  entries: LevelEntry[]
  ats: number[]
  latest: number[]
}

/** The track's dynamic level over time from its marks (docs/spec/music.md, Schema 2). */
function levels(marks: Mark[], end: number): Levels {
  const out: LevelEntry[] = [{ at: -Infinity, level: 1 }]
  let level = 1
  let open: { at: number; from: number; kind: 'cresc' | 'dim' } | undefined
  const close = (hairpin: NonNullable<typeof open>, at: number, target: number | undefined) => {
    const to = target ?? stepLevel(hairpin.from, hairpin.kind)
    out.push({ at: hairpin.at, level: hairpin.from, until: at, to }, { at, level: to })
    level = to
  }
  for (const { at, event } of marks) {
    const accent = isAccentDynamic(event.dyn)
    if (open && (event.dyn || event.hairpin)) {
      close(open, at, event.dyn && !accent ? DYNAMIC_LEVELS[event.dyn as 'p'] : undefined)
      open = undefined
    }
    if (event.dyn) {
      const after = accent
        ? accentLevels(event.dyn as 'sf', level).after
        : DYNAMIC_LEVELS[event.dyn as 'p']
      if (after !== undefined) {
        level = after
        out.push({ at, level })
      }
    }
    if (event.hairpin === 'cresc' || event.hairpin === 'dim')
      open = { at, from: level, kind: event.hairpin }
  }
  if (open) close(open, end, undefined)
  const order = out.map((_, i) => i).sort((a, b) => out[a]!.at - out[b]!.at)
  let latest = 0
  return {
    entries: out,
    ats: order.map((i) => out[i]!.at),
    latest: order.map((i) => (latest = Math.max(latest, i))),
  }
}

/** The level of the last entry (in entry order) at or before `at`. */
function levelAt({ entries, ats, latest }: Levels, at: number): number {
  const count = prefixLength(ats, (a) => a <= at + EPS)
  const found = entries[count ? latest[count - 1]! : 0]!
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

/**
 * The first pedal span that holds `stop` inside it. Each span starts at or after the one
 * before ends, so only the first span ending after `stop` can hold it.
 */
function pedalLookup(spans: [number, number][]): (stop: number) => [number, number] | undefined {
  const ordered = spans.every(
    ([from, to], i) => from <= to && (i === 0 || from >= spans[i - 1]![1]),
  )
  return (stop) => {
    if (!ordered) return spans.find(([from, to]) => from < stop - EPS && stop < to - EPS)
    const span = spans[prefixLength(spans, ([, to]) => !(stop < to - EPS))]
    return span && span[0] < stop - EPS ? span : undefined
  }
}

/** Effects of expression words (docs/spec/music.md, Schema 3). */
const WORD_EFFECTS: { kind: 'boost' | 'marcato'; test: RegExp }[] = [
  { kind: 'boost', test: /espress|cantabile|\bsolo\b|en dehors/ },
  { kind: 'marcato', test: /^(?!.*\bnon\b).*\bmarcato\b/ },
]
const BOOST = 1.259
/** marcato's velocity factor (an accent: 1.3) */
const MARCATO = 1.5
/** the time between two pitches of a rolled chord */
const ARPEGGIO_SECONDS = 0.03
const WORD_BARS = 8
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Spans in which a word's effect holds: to the track's next dynamic or 8 bars on. */
function wordSpans(marks: Mark[], bars: TimelineBar[], end: number) {
  const spans: Record<'boost' | 'marcato', [number, number][]> = { boost: [], marcato: [] }
  const dynamics = marks.filter((m) => m.event.dyn).map((m) => m.at)
  for (const m of marks)
    for (const word of m.event.words ?? [])
      for (const effect of WORD_EFFECTS)
        if (effect.test.test(plain(word))) {
          const limit = bars[m.bar + WORD_BARS]?.start ?? end
          const dyn = dynamics.find((at) => at > m.at + EPS) ?? Infinity
          const list = spans[effect.kind]
          // a new word of the same kind restarts it
          const last = list.at(-1)
          if (last && last[1] > m.at) last[1] = m.at
          list.push([m.at, Math.min(limit, dyn)])
        }
  return spans
}
const inSpan = (spans: [number, number][], at: number) =>
  spans.some(([a, b]) => a <= at + EPS && at < b - EPS)

/** Slurs as [first onset, last onset] per voice, numbers paired in play order. */
function slurSpans(marks: Mark[]): { voice: number; from: number; to: number }[] {
  const open = new Map<number, Mark>()
  const out: { voice: number; from: number; to: number }[] = []
  for (const m of marks) {
    for (const k of m.event.slur?.end ?? []) {
      const start = open.get(k)
      open.delete(k)
      if (start && m.at > start.at + EPS) out.push({ voice: start.voice, from: start.at, to: m.at })
    }
    for (const k of m.event.slur?.start ?? []) open.set(k, m)
  }
  return out
}

/** A note before realisation: what tremolos and ornaments need. */
interface Pending extends ArrangedEvent {
  note: Played
}

function notesEvents(
  doc: MusicDoc,
  track: Track,
  bars: TimelineBar[],
  end: number,
  fermatas: [number, number][],
): Pending[] {
  const notes: Played[] = []
  const marks: Mark[] = []
  /** tied notes by voice and pitch */
  const tied = new Map<string, Played>()
  bars.forEach((t, index) => {
    const events = barEvents(doc, barOf(t), track.id, t.beats * TICKS_PER_QUARTER)
    for (const voice of voicesIn(events)) {
      for (const note of voiceNotes(voiceEvents(events, voice), t, index, marks, voice)) {
        const { tie, ...played } = note
        if (note.event.grace) {
          notes.push(played)
          continue
        }
        // a tie joins the voice's next note of the same pitch when it follows at once
        const key = `${voice}:${note.blended ? `blend:${note.blended.join('+')}` : note.pitch}`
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
  const words = wordSpans(marks, bars, end)
  const slurs = slurSpans(marks)
  /** accent dynamics by onset: they apply to every note of the track starting there */
  const accents = new Map<number, NoteEvent['dyn']>()
  for (const m of marks) if (isAccentDynamic(m.event.dyn)) accents.set(m.at, m.event.dyn)
  /** the onsets in ascending order, as the marks are sorted */
  const accentTimes = [...accents.keys()]
  const accentAt = (at: number) => {
    for (
      let i = prefixLength(accentTimes, (time) => time <= at - 2 * EPS);
      i < accentTimes.length;
      i++
    ) {
      const time = accentTimes[i]!
      if (time >= at + 2 * EPS) break
      if (Math.abs(time - at) < EPS) return accents.get(time)
    }
    return undefined
  }
  /** pizzicato spans: from a `tech` mark to the next one */
  const techs = marks.filter((m) => m.event.tech)
  const pizzAt = (at: number) => {
    const count = prefixLength(techs, (m) => m.at <= at + EPS)
    return count > 0 && techs[count - 1]!.event.tech === 'pizz'
  }
  /** the pedal span holding a note's end */
  const heldAt = pedalLookup(pedal)
  const out = notes
    .map((n): Pending => {
      const art = n.event.art
      let dur = art?.includes('staccatissimo')
        ? n.dur / 4
        : art?.includes('staccato')
          ? n.dur / 2
          : n.dur
      const stop = n.start + dur
      const span = heldAt(stop)
      const written = dur
      if (span) dur = span[1] - n.start
      const held = dur - written
      const marcato = inSpan(words.marcato, n.start)
      const accent = art?.includes('marcato')
        ? MARCATO
        : art?.includes('accent') || marcato
          ? 1.3
          : 1
      const boost = inSpan(words.boost, n.start) ? BOOST : 1
      const accentDyn = accentAt(n.start)
      let level = levelAt(dynamics, n.start)
      let recover: number | undefined
      if (accentDyn && isAccentDynamic(accentDyn)) {
        const before = levelAt(dynamics, n.start - 1e-6)
        const { peak } = accentLevels(accentDyn, before)
        recover = level / peak
        level = peak
      }
      return {
        start: n.start,
        dur,
        pitches: n.blended ? [...n.blended] : [n.pitch],
        vel: n.vel * level * accent * boost,
        bar: n.bar,
        ...(recover !== undefined ? { recover } : {}),
        ...(held > 0 ? { held } : {}),
        ...(pizzAt(n.start) ? { pizz: true as const } : {}),
        note: n,
      }
    })
    .sort((a, b) => a.start - b.start)
  // a slurred note passes its pitch to the next note of its voice
  /** each voice's top notes, in onset order */
  const tops = new Map<number, Pending[]>()
  for (const e of out)
    if (e.note.top) {
      const list = tops.get(e.note.voice)
      if (list) list.push(e)
      else tops.set(e.note.voice, [e])
    }
  for (const slur of slurs) {
    const list = tops.get(slur.voice) ?? []
    let before: Pending | undefined
    for (let i = prefixLength(list, (e) => !(e.start >= slur.from - EPS)); i < list.length; i++) {
      const here = list[i]!
      if (!(here.start <= slur.to + EPS)) break
      if (before && here.start > before.start + EPS) here.from = before.pitches[0]!
      before = here
    }
  }
  return out
}

/** The ornament step: the note value nearest 1/13 s at the note's tempo (beats). */
function ornamentStep(tempo: TempoSegment[], at: number, dur: number): number {
  const target = 1 / 13
  let best = 0.125
  let distance = Infinity
  for (const beats of [0.25, 0.125, 0.0625, 0.03125]) {
    const d = Math.abs(Math.log(secondsFor({ tempo }, at, beats) / target))
    if (d < distance - 1e-12) {
      distance = d
      best = beats
    }
  }
  return Math.min(best, dur / 4)
}

/** Pieces of a note: [offset, length, pitch] in beats. */
type Piece = [number, number, number]

function ornamentPieces(n: Pending, s: number): Piece[] | undefined {
  const orn = n.note.event.orn
  // a blended chord is not ornamented
  if (!orn || !n.note.top || n.note.blended) return undefined
  const main = n.note.pitch
  const up = orn.upper ?? main
  const low = orn.lower ?? main
  const d = n.dur
  const figure = (pitches: number[], step: number, at = 0): Piece[] =>
    pitches.map((p, i) => [at + i * step, step, p])
  switch (orn.type) {
    case 'trill': {
      let count = Math.max(2, Math.floor(d / s + 1e-9))
      if (count % 2) count--
      const step = Math.min(s, d / count)
      return Array.from({ length: count }, (_, i): Piece => [
        i * step,
        i === count - 1 ? d - i * step : step,
        i % 2 ? main : up,
      ])
    }
    case 'turn':
    case 'invertedTurn': {
      const u = Math.min(s, d / 4)
      const notes = orn.type === 'turn' ? [up, main, low] : [low, main, up]
      return [...figure(notes, u), [3 * u, d - 3 * u, main]]
    }
    case 'delayedTurn':
    case 'delayedInvertedTurn': {
      const u = Math.min(s, d / 8)
      const notes = orn.type === 'delayedTurn' ? [up, main, low, main] : [low, main, up, main]
      return [[0, d - 4 * u, main], ...figure(notes, u, d - 4 * u)]
    }
    case 'mordent':
    case 'invertedMordent': {
      const u = Math.min(s, d / 3)
      return [...figure([main, orn.type === 'mordent' ? low : up], u), [2 * u, d - 2 * u, main]]
    }
  }
}

/** The repeated note's value of a tremolo: max(base, 4) × 2^marks, 32nds unmeasured. */
function tremoloValue(event: NoteEvent): number {
  const trem = event.trem!
  if (trem.unmeasured) return 32
  const base = trem.pair ? event.dur.base / 2 : event.dur.base
  return Math.max(base, 4) * 2 ** trem.marks
}

/** Tremolos and ornaments become their notes (docs/spec/music.md, Schema 3). */
/** Rolled chords (schema 4): each pitch 30 ms after the one before, ending together. */
function roll(events: Pending[], tempo: TempoSegment[]): void {
  const chords = new Map<NoteEvent, Pending[]>()
  for (const n of events)
    if (n.note.event.arp && !n.note.event.grace) {
      const list = chords.get(n.note.event) ?? []
      list.push(n)
      chords.set(n.note.event, list)
    }
  for (const [event, list] of chords) {
    // the same event may play more than once (repeats): roll each onset on its own
    const onsets = new Map<number, Pending[]>()
    for (const n of list) {
      const key = Math.round(n.start * 1e6)
      onsets.set(key, [...(onsets.get(key) ?? []), n])
    }
    for (const chord of onsets.values()) {
      if (chord.length < 2) continue
      chord.sort((a, b) =>
        event.arp === 'down' ? b.note.pitch - a.note.pitch : a.note.pitch - b.note.pitch,
      )
      const first = chord[0]!
      const spb = secondsFor({ tempo }, first.start, 1)
      const step = Math.min(ARPEGGIO_SECONDS / spb, first.note.dur / 2 / (chord.length - 1))
      chord.forEach((n, k) => {
        n.start += k * step
        n.dur -= k * step
      })
    }
  }
}

/**
 * The notes a paired tremolo alternates with: the voice's other non-grace notes that
 * start where `n` ends, in event order.
 */
function tremoloPartners(events: Pending[]): (n: Pending) => Pending[] {
  /** each voice's non-grace notes by onset, with their index in `events` */
  let byVoice: Map<number, { e: Pending; i: number }[]> | undefined
  return (n) => {
    if (!byVoice) {
      byVoice = new Map()
      events.forEach((e, i) => {
        if (e.note.event.grace) return
        const list = byVoice!.get(e.note.voice)
        if (list) list.push({ e, i })
        else byVoice!.set(e.note.voice, [{ e, i }])
      })
      for (const list of byVoice.values()) list.sort((a, b) => a.e.start - b.e.start || a.i - b.i)
    }
    const at = n.start + n.note.dur
    const list = byVoice.get(n.note.voice) ?? []
    const found: { e: Pending; i: number }[] = []
    for (let k = prefixLength(list, ({ e }) => e.start <= at - 2 * EPS); k < list.length; k++) {
      const { e } = list[k]!
      if (e.start >= at + 2 * EPS) break
      if (e.note.event !== n.note.event && Math.abs(e.start - at) < EPS) found.push(list[k]!)
    }
    return found.sort((a, b) => a.i - b.i).map(({ e }) => e)
  }
}

function realise(events: Pending[], tempo: TempoSegment[]): ArrangedEvent[] {
  roll(events, tempo)
  const out: ArrangedEvent[] = []
  const consumed = new Set<Pending>()
  const piece = (n: Pending, [offset, length, pitch]: Piece, first: boolean): ArrangedEvent => {
    // a tremolo or ornament piece is played at its own length, never held
    const { note: _note, from, recover, held: _held, ...rest } = n
    return {
      ...rest,
      start: n.start + offset,
      dur: length,
      // a tremolo repeats a blended chord whole
      pitches: n.note.blended && pitch === n.note.pitch ? [...n.note.blended] : [pitch],
      ...(first && recover !== undefined ? { recover } : {}),
      ...(first && from !== undefined ? { from } : {}),
    }
  }
  const partnersOf = tremoloPartners(events)
  for (const n of events) {
    if (consumed.has(n)) continue
    const event = n.note.event
    if (event.trem && !event.grace) {
      const r = (4 / tremoloValue(event)) * n.note.ratio
      if (event.trem.pair) {
        const partners = partnersOf(n)
        if (partners.length) {
          partners.forEach((p) => consumed.add(p))
          const second = partners[0]!
          const span = n.note.dur + second.note.dur
          const count = Math.max(2, Math.round(span / r))
          const step = span / count
          for (let k = 0; k < count; k++)
            if (k % 2 === 0) out.push(piece(n, [k * step, step, n.note.pitch], k === 0))
            else
              for (const p of partners)
                out.push({ ...piece(p, [0, step, p.note.pitch], false), start: n.start + k * step })
          continue
        }
      }
      const count = Math.max(1, Math.round(n.dur / r))
      const step = n.dur / count
      for (let k = 0; k < count; k++) out.push(piece(n, [k * step, step, n.note.pitch], k === 0))
      continue
    }
    const pieces = ornamentPieces(n, ornamentStep(tempo, n.start, n.dur))
    if (pieces) {
      pieces.forEach((p, k) => out.push(piece(n, p, k === 0)))
      continue
    }
    const { note: _note, ...plain } = n
    out.push(plain)
  }
  return out.sort((a, b) => a.start - b.start)
}

// ── the tempo map ─────────────────────────────────────────────────────

/** BPM at the start and end of each written bar of a section (linear between), and its mid-bar changes. */
function sectionTempo(
  doc: MusicDoc,
  section: Section,
): [number, number, { beat: number; bpm: number }[]?][] {
  const contexts = sectionContexts(doc, section)
  const beats = contexts.map((c) => c.ticks / TICKS_PER_QUARTER)
  let bpm = doc.global.bpm
  let ramp: { from: number; to: number; total: number; done: number } | null = null
  return section.bars.map((bar, b) => {
    const span = barSpan(bar, b)
    if (bar.tempoAt?.length) {
      const last = bar.tempoAt.at(-1)!.bpm
      bpm = last
      ramp = null
      return [
        span[0],
        span[1],
        bar.tempoAt.map((t) => ({ beat: t.at / TICKS_PER_QUARTER, bpm: t.bpm })),
      ]
    }
    return span
  })
  function barSpan(bar: Bar, b: number): [number, number] {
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
  }
}

function tempoMap(
  doc: MusicDoc,
  bars: TimelineBar[],
  end: number,
  fermatas: [number, number][],
): TempoSegment[] {
  const bySection = new Map<Section, ReturnType<typeof sectionTempo>>()
  const base: { beat: number; spb: number }[] = []
  for (const t of bars) {
    let tempo = bySection.get(t.section)
    if (!tempo) bySection.set(t.section, (tempo = sectionTempo(doc, t.section)))
    const [from, to, mids] = tempo[t.bar - 1]!
    const own: { beat: number; spb: number }[] = []
    if (Math.abs(from - to) < EPS) own.push({ beat: t.start, spb: 60 / from })
    else
      for (let k = 0; k * STEP_BEATS < t.beats - EPS; k++) {
        const mid = Math.min(t.beats, (k + 0.5) * STEP_BEATS)
        own.push({
          beat: t.start + k * STEP_BEATS,
          spb: 60 / (from + ((to - from) * mid) / t.beats),
        })
      }
    const cut = mids?.[0] ? t.start + mids[0].beat : Infinity
    base.push(...own.filter((b) => b.beat < cut - EPS))
    for (const m of mids ?? [])
      if (m.beat < t.beats - EPS) base.push({ beat: t.start + m.beat, spb: 60 / m.bpm })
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

/**
 * An arpeggio's pool: the root at or above `rootLow`, then the chord voicing. A root on
 * a chord tone's pitch moves an octave down, or up when down leaves the instrument's
 * range, or is left out when both do, so the pool never holds a pitch twice.
 */
function arpTones(chord: ChordInfo, p: ArpPattern, track: Track): number[] {
  const voiced = voicing(chord, p.low)
  const root = lowestAtOrAbove(chord.root, p.rootLow)
  if (!voiced.includes(root)) return [root, ...voiced]
  const [lo, hi] = PRESETS[track.instrument.preset]?.range ?? [0, 127]
  if (root - 12 >= lo) return [root - 12, ...voiced]
  if (root + 12 <= hi) return [root + 12, ...voiced]
  return voiced
}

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
        const tones = arpTones(chord, p, track)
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
  const pending = doc.tracks.map((track) =>
    track.kind === 'notes' ? notesEvents(doc, track, bars, totalBeats, fermatas) : undefined,
  )
  const tempo = tempoMap(doc, bars, totalBeats, fermatas)
  const tracks = doc.tracks.map((track, i) => ({
    track,
    events: pending[i] ? realise(pending[i], tempo) : autoEvents(doc, track, bars, spans),
  }))
  return {
    barBeats: barBeats(doc.global.timeSig),
    secondsPerBeat: 60 / doc.global.bpm,
    totalBeats,
    bars,
    chords: spans,
    tracks,
    tempo,
  }
}
