// SPDX-License-Identifier: Apache-2.0
/** What an import or export had to drop or approximate (docs/spec/music.md, Interchange). */
import type { Deviation, MusicDoc } from '../model'
import type { MixNote } from './import-mix'

export type InterchangeNote = Deviation

export interface ImportResult {
  doc: MusicDoc
  report: InterchangeNote[]
  /** the default mix the import set, per track: information, not deviations */
  mix: MixNote[]
}

export interface ImportOptions {
  title?: string
  /** false keeps every track centred and dry (default true: Default import mix) */
  defaultMix?: boolean
}

/** The song metadata fields `format` cannot hold, as one note (interchange.md, Song metadata). */
export function lostMetadata(
  meta: MusicDoc['meta'],
  held: readonly string[],
  format: string,
): InterchangeNote[] {
  const lost = Object.keys(meta).filter((f) => f !== 'transcription' && !held.includes(f))
  return lost.length
    ? [{ kind: 'dropped', what: `song metadata not represented in ${format}: ${lost.join(', ')}` }]
    : []
}

/** Notes of one kind, part and text, with every measure they were reported in (in order). */
export interface GroupedNote {
  kind: InterchangeNote['kind']
  part?: string
  what: string
  measures: number[]
}

/**
 * The report as the Conversion report shows it: a note an exporter gives once per measure
 * (MIDI drops chord symbols bar by bar) becomes one line, in the order first reported.
 */
export function groupReport(report: readonly InterchangeNote[]): GroupedNote[] {
  const groups = new Map<string, GroupedNote>()
  for (const { kind, part, measure, what } of report) {
    // a note with no measure would vanish into a "measures …" line, so it keeps its own
    const key = JSON.stringify([kind, part ?? null, what, measure === undefined])
    let group = groups.get(key)
    if (!group)
      groups.set(
        key,
        (group = { kind, ...(part === undefined ? {} : { part }), what, measures: [] }),
      )
    if (measure !== undefined && !group.measures.includes(measure)) group.measures.push(measure)
  }
  return [...groups.values()]
}

/** Measures as runs: 1–4, 7, 9–10. */
export function measureRanges(measures: readonly number[]): string {
  const sorted = [...new Set(measures)].sort((a, b) => a - b)
  const runs: string[] = []
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i]!
    while (sorted[i + 1] === sorted[i]! + 1) i++
    runs.push(from === sorted[i] ? String(from) : `${from}–${sorted[i]}`)
  }
  return runs.join(', ')
}

/** The decision behind the harmless-deviation rule (docs/spec/music.md, Classical imports). */
export const HARMLESS_RULE = 'owner-delegated rule, 2026-10-24'

/** The decision that added the marks of the bulk classical import to the list. */
export const HARMLESS_MARKS_RULE = 'owner decision, 2026-12-11'
/** The decision that accepts exact notes whose playback marks are approximated. */
export const PLAYBACK_RULE = 'owner decision, 2026-12-11: notes exact, playback marks approximated'

/**
 * Deviation kinds that cannot change any sounding pitch, onset or duration, so they may
 * be marked explained automatically. Every entry needs a with/without source pair in
 * `tests/deviations.test.ts`, which checks that claim.
 */
export const HARMLESS: readonly {
  id: string
  kind: InterchangeNote['kind']
  what: RegExp
  reason: string
  /** the decision that listed it, when not the first rule's */
  rule?: string
}[] = [
  {
    id: 'velocity-clamped',
    kind: 'approximated',
    what: /^note velocity clamped to 0–1$/,
    reason: 'a velocity limited to its range',
  },
  {
    id: 'underfull-voice',
    kind: 'approximated',
    what: /^underfull voice padded with rests$/,
    reason: 'rests pad an underfull voice',
  },
  {
    id: 'voice-gap',
    kind: 'approximated',
    what: /^voice gap filled with rests$/,
    reason: 'rests fill a gap between notes',
  },
  {
    id: 'transposing',
    kind: 'approximated',
    what: /^transposing instrument converted to sounding MIDI pitches$/,
    reason: 'written pitches stored at the pitch they sound',
  },
  { id: 'fingering', kind: 'dropped', what: /^fingering$/, reason: 'fingering is not sound' },
  {
    id: 'midi-meta',
    kind: 'dropped',
    what: /^MIDI meta event 0x(?:[1-9a-f]|20|21|7f) is not represented$/,
    reason: 'a MIDI meta event with no sound',
  },
  {
    id: 'sound-dynamics',
    kind: 'dropped',
    what: /^sound dynamics [\d.]+ disagrees with [a-z]+$/,
    reason: 'a playback hint that differs from the written dynamic',
  },
  {
    id: 'direction-moved',
    kind: 'approximated',
    what: /^direction moved to nearest following voice event$/,
    reason: 'the placement of a dynamic, hairpin, words, rehearsal mark or octave line',
  },
  {
    id: 'bowing',
    kind: 'dropped',
    what: /^(?:up|down)-bow$/,
    reason: 'a bowing mark is not sound',
    rule: HARMLESS_MARKS_RULE,
  },
  {
    id: 'breath',
    kind: 'dropped',
    what: /^(?:breath-mark|caesura)$/,
    reason: 'a breath mark or caesura takes no written time',
    rule: HARMLESS_MARKS_RULE,
  },
  {
    id: 'string-fingering',
    kind: 'dropped',
    what: /^(?:string|fret|pluck)$/,
    reason: 'a string, fret or plucking-finger number is fingering, not sound',
    rule: HARMLESS_MARKS_RULE,
  },
  {
    id: 'figured-bass',
    kind: 'dropped',
    what: /^figured-bass$/,
    reason: 'figured bass is text over notes the score writes out',
    rule: HARMLESS_MARKS_RULE,
  },
  {
    id: 'bracket',
    kind: 'dropped',
    what: /^bracket$/,
    reason: 'a bracket line is not sound',
    rule: HARMLESS_MARKS_RULE,
  },
  {
    id: 'instrument-restored',
    kind: 'approximated',
    what: /^instrument restored to the original: [^→]+ → (?:harpsichord|piano|organ)$/,
    reason: 'a keyboard work plays on its keyboard again; its notes are as written',
    rule: HARMLESS_MARKS_RULE,
  },
  // playback marks approximated, every note exact (owner decision, 2026-12-11): they change how
  // loud or how fast a passage plays, never which note sounds, when in the bar or for how long
  {
    id: 'colliding-marks',
    kind: 'approximated',
    what: /^(?:colliding (?:dyn|hairpin|hairpinText); last mark used|simultaneous dyn marks; last used)$/,
    reason: 'two dynamics or hairpins at one note: the last plays',
    rule: PLAYBACK_RULE,
  },
  {
    id: 'level-and-accent',
    kind: 'approximated',
    what: /^level and accent dynamic at one event; level kept$/,
    reason: 'a level and an accent dynamic at one note: the level plays',
    rule: PLAYBACK_RULE,
  },
  {
    id: 'conflicting-tempo',
    kind: 'approximated',
    what: /^conflicting tempo; first part's value used$/,
    reason: "parts give different tempos at one place: the first part's plays",
    rule: PLAYBACK_RULE,
  },
  {
    id: 'second-ramp',
    kind: 'approximated',
    what: /^rit\.\/accel\. in a bar that already has one$/,
    reason: "a second rit. or accel. in one bar: the bar's first plays",
    rule: PLAYBACK_RULE,
  },
  {
    id: 'metronome-relation',
    kind: 'dropped',
    what: /^unsupported metronome relation$/,
    reason: 'a metric modulation mark plays at the tempo before it',
    rule: PLAYBACK_RULE,
  },
  {
    id: 'barline-fermata',
    kind: 'dropped',
    what: /^barline fermata$/,
    reason: 'a fermata on a barline does not hold the bar',
    rule: PLAYBACK_RULE,
  },
  {
    id: 'direction-after-end',
    kind: 'dropped',
    what: /^direction after final voice event$/,
    reason: 'a mark after the last note has nothing to play',
    rule: PLAYBACK_RULE,
  },
  {
    id: 'non-arpeggiate',
    kind: 'dropped',
    what: /^non-arpeggiate$/,
    reason: 'a non-arpeggiate bracket asks for the chord as written',
    rule: HARMLESS_MARKS_RULE,
  },
  {
    id: 'hairpin-closed',
    kind: 'approximated',
    what: /^hairpin with no end closed at the part's last event$/,
    reason: 'a hairpin with no end reaches its level at the last note, not at the end of the score',
    rule: PLAYBACK_RULE,
  },
  {
    id: 'cue-silent',
    kind: 'dropped',
    what: /^cue note \(silent in MusicXML\) left out$/,
    reason: 'MusicXML defines a cue note as silent',
  },
  {
    id: 'slur-no-stop',
    kind: 'dropped',
    what: /^slur start with no stop left out$/,
    reason: 'a slur with no end is neither drawn nor played',
  },
]

/**
 * The allowlist entry a deviation matches, if any (a `[measure …]` label aside); an entry
 * for a dropped element matches it kept too (interchange.md, MusicXML › Kept elements).
 */
export function harmlessEntry(note: InterchangeNote): (typeof HARMLESS)[number] | undefined {
  const what = note.what.replace(/^\[measure [^\]]*\] /, '')
  const kind = note.kind === 'kept' ? 'dropped' : note.kind
  return HARMLESS.find((h) => h.kind === kind && h.what.test(what))
}

/**
 * The report with every allowlisted deviation explained by rule; others are unchanged
 * and still need a person (docs/spec/music.md, Classical and public-domain imports).
 */
export function explainHarmless(report: InterchangeNote[]): InterchangeNote[] {
  return report.map((note) => {
    const entry = harmlessEntry(note)
    if (!entry || note.explained !== undefined) return note
    return {
      ...note,
      explained: `harmless by rule: ${entry.reason} (${entry.rule ?? HARMLESS_RULE})`,
    }
  })
}
