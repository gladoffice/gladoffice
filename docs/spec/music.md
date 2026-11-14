<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music (`.gladmusic`, phase 1)

A music editor with notation, an in-browser synthesizer and AI editing through the same
undoable operations as the user's own edits. Phase 1 shows whether the direction works:
open a score, see it on a staff, play it, edit notes, chords, instruments and every
synthesis parameter, hear the change right away, save it and export WAV. The owner's
decisions of 2026-10-23 are in the phase 1 brief; this spec refines them and records
the decisions taken while building.

## Packages

| Path                  | What                                                                                       | License |
| --------------------- | ------------------------------------------------------------------------------------------ | ------- |
| `packages/music-core` | DOM-free score model, file format and JSON Schema, op catalog, check, arranger, synth, WAV | Apache-2.0     |
| `apps/music`          | The Svelte 5 editor, mounted in the shell page like Code & Text                            | Apache-2.0     |

`music-core` runs in the browser, in a Worker and in Node (Vitest, and the phase 2 CLI). It
imports no DOM API and no Web Audio. Its only dependencies are `zod` (the op and file
schemas, as the text catalog does) and tonal's sub-packages (`@tonaljs/chord`,
`@tonaljs/key`, `@tonaljs/note`).

## Score model

```ts
interface MusicDoc {
  format: 'gladmusic'
  schema: 1 | 2 | 3 | 4 // the lowest that holds the score ("Schema 2" to "Schema 4" below)
  meta: { title: string; composer?: string; source?: ScoreSource } // source: schema 2
  global: { bpm: number; key: string; timeSig: [number, number] } // key: "D major", "B minor"
  seed: number // every random value of a render derives from it
  sections: Section[] // in the order the score shows them
  form: string[] // section ids in play order; a section may repeat
  tracks: Track[]
  master: Master
}
interface Section {
  id: string
  name: string
  bars: Bar[]
  patterns?: Record<string, AutoPattern | null> // per auto track: an override, null = silent
  mix?: Record<string, { gainDb?: number; mute?: true }> // schema 4: per track, this section only
}
interface Bar {
  chords?: { beat: number; symbol: string }[] // beat: 1-based, whole beats of the bar
  notes: Record<string, NoteEvent[]> // per notes track; a missing track is a full-bar rest
  patterns?: Record<string, AutoPattern | null> // per auto track, over the section's
  // schema 2: changes at the bar's start, held to the next change in the section
  key?: string
  timeSig?: [number, number]
  partial?: number // ticks this bar lasts instead: a pickup, or the bar completing one
  tempo?: number // BPM
  ramp?: { bpm: number; bars: number } // rit. or accel.: reach bpm over this many bars
  // schema 2: repeats
  repeatStart?: true
  repeatEnd?: number // how many times the passage plays (2: once repeated)
  ending?: number[] // volta: the passes that play this bar (1st ending: [1])
  // schema 2: navigation
  segno?: true
  jump?: 'dc' | 'ds' // D.C. or D.S. at this bar's end
  fine?: true // after the jump, stop after this bar
  toCoda?: true // after the jump, go on at the coda after this bar
  coda?: true
}
interface NoteEvent {
  pitch: number | null // MIDI 0-127; null is a rest
  chord?: number[] // schema 2: more pitches struck with it on one stem
  dur: { base: 1 | 2 | 4 | 8 | 16 | 32 | 64; dots?: 1 | 2 } // whole … 64th (32, 64, 2 dots: schema 2)
  tie?: true | number[] // tied to the voice's next event: every pitch, or the listed ones (list: schema 2)
  vel?: number // 0-1, linear amplitude; 1 when omitted
  // schema 2
  voice?: 2 | 3 | 4 // the track's voice; voice 1 when omitted
  tuplet?: { n: number; m: number; unit: 1 | 2 | 4 | 8 | 16 | 32 | 64 } // starts a group
  grace?: 'acciaccatura' | 'appoggiatura' // takes no bar time
  art?: ('staccato' | 'accent' | 'tenuto' | 'fermata')[]
  dyn?: 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff'
  hairpin?: 'cresc' | 'dim' | 'end' // starts or ends a hairpin at this event
  pedal?: 'down' | 'up' | 'change' // the sustain pedal at this event's start
}
interface Track {
  id: string
  name: string
  kind: 'notes' | 'auto'
  role?: 'pad' | 'arp' | 'bass' | 'drums' // auto tracks only
  pattern?: AutoPattern // auto tracks only: the default for every bar
  instrument: { preset: InstrumentPreset; params: Record<string, number> }
  mix: { gainDb: number; pan: number; reverbSend: number; mute: boolean; solo: boolean }
  clef?: 'treble' | 'bass' | 'alto' | 'tenor' // schema 4, notes tracks: none = chosen (Tracks › Clef)
}
interface Master {
  reverb: { decay: number; preDelayMs: number; damping: number; wet: number }
  driveDb: number
  gainDb: number
  limiter: boolean
  compression?: number // schema 4: the gentle bus compressor, 0 (off) to 2; 1 when omitted
}
```

Decisions taken while building (change them if you disagree):

- **Chords per beat.** A bar holds a list of chord symbols at beats, not one symbol: the
  sample's ending has G and A in one bar. A chord lasts until the next chord, across bar
  lines; a bar without a chord at beat 1 continues the previous chord. An unknown symbol
  is "no chord" for the accompaniment and an error in `check`.
  Chord entries may be stored in any order; the arranger orders them by beat, and the
  file gate rejects duplicate chord beats within a bar.
- **Pattern overrides.** An auto track's pattern can be overridden per section and per
  bar (bar over section over track); `null` silences the track there. This expresses the
  sample's intro without drums, its busier B section and its ending with one kick.
- **Section mix** (owner, 2026-11-14, #28; AI proposal 2: asked to mute the drums in the
  intro or raise the pad in one section, models changed the whole song). A section can lower
  or raise a track (`gainDb`, −24 to +12 dB, added to the track's own level) or mute it
  (`mute`), notes and auto tracks alike; nothing stored means the track's own mix. A note
  takes the level of the section its bar is in for its whole sound, so a note ringing into
  the next section is not cut or stepped. Solo stays song-wide: a soloed track muted in a
  section is silent there. Audio renders and playback follow it; MIDI, MusicXML and ABC
  exports do not carry it (they have no per-section mix). A score with a section mix is
  written as schema 4.
- **Drums are three tracks** (Kick, Snare, Hat), each an auto track with role `drums`, a
  drum preset and a row of 16th-note steps, so each has its own level, pan and reverb send.
- **Ticks.** A tick is 1/192 of a whole note (48 to the quarter): a 64th is 3 ticks, a 32nd 6,
  a triplet 32nd 4, a double-dotted 16th 21, so every written duration and every
  tuplet group is a whole number of ticks. (Phase 1 counted 16ths; schema 1 files have
  no shorter values, so nothing in a file changed.) Time signatures have 2, 4 or 8 as the
  lower number; a bar is `upper × 192 / lower` ticks. Drum rows still have one step per
  16th (`barSteps`).
- **Durations** go from the whole note to the 64th. One dot is allowed on whole to
  32nd, two dots on whole to 16th (the others are not a whole number of ticks).
  Rests that fill a gap use plain and single-dotted values only.
- **Reverb `damping`** replaces the brief's `size`: `decay` (RT60, seconds) already sets
  how large the room sounds; `damping` (0-1) darkens the tail.
- **`driveDb`** joins the master: the gain into the `tanh` soft clip (the reference drives
  it at 1.2, +1.6 dB). Nothing normalizes a render.
- **`seed`** is a top-level field so a file renders the same everywhere.

### Bar integrity

A bar of a notes track is always exactly full, as in MuseScore:

- lengthening an event consumes the events after it in the bar; what is left of a
  partly consumed event becomes rests;
- shortening an event leaves rests after it;
- deleting a note turns it into a rest of the same length;
- inserting an event pushes the later ones right, and what passes the bar line is cut
  (a cut note keeps the part that fits, the rest of the bar is rests);
- a note may not cross the bar line: lengthening past it is rejected.

Rests that fill a gap are the largest durations that fit, in order (a gap of seven
16ths is a dotted quarter then a 16th).

The rules hold **per voice**: voice 1 of a notes track is always full (a missing track
is a full-bar rest); voices 2 to 4 exist in a bar only when one of its events names
them, and are then full too. A bar's length is its time signature's, or its `partial`. A **tuplet group** counts as `m × unit` ticks; inside it the same
rules hold against the group's written length `n × unit` (lengthening consumes the
group's later events and stops at its end; an insert is cut at its end). A **grace
note** counts as nothing. A time-signature change re-fills the bars it governs as
`set_global` does (a tuplet group that no longer fits becomes rests).

### Schema 2: classical notation

Everything here is optional and additive; a score that uses none of it is still
schema 1 and is written as such.

- **Tuplets.** `tuplet: {n, m, unit}` on the first event of a group: n notes of `unit`
  in the time of m (a triplet of eighths is `{n: 3, m: 2, unit: 8}`). The group is that
  event and the following events of its voice (grace notes aside) whose written
  durations add up to exactly `n × unit`; each sounds for `written × m / n`. The group
  lasts `m × unit` ticks, always a whole number. Groups do not nest and stay in their
  bar; a group that does not close exactly is a parse error. `2 ≤ n ≤ 16`,
  `1 ≤ m ≤ 16`, `n ≠ m`.
- **Grace notes.** `grace` marks a note that takes no bar time (`dur` is how it is
  written). It belongs to the next non-grace note of its voice in the bar; a grace note
  with none after it is a check warning and is not played. An acciaccatura plays a 32nd
  (or half the main note when that is shorter) on the beat and delays the main note by
  as much; an appoggiatura takes its written length (at most half the main note) from
  the main note. Grace notes are never rests, tied or in a tuplet's count.
- **Chords on one stem.** `chord` lists more pitches struck with `pitch`, for the
  same length (piano chords). They sound as separate notes at full velocity; a tie joins
  each pitch to the same pitch of the voice's next event.
- **Voices.** `voice: 2` to `4` puts an event in another voice of the track (MusicXML
  piano parts use up to four per staff; schema 4 allows up to 8). Ops address a note by its voice (`voice`,
  default 1) and its 1-based index in that voice. Ties join within a voice. The
  serializer writes a bar's events voice by voice.
- **Pickup bars.** `partial` (ticks) makes a bar shorter than its time signature,
  without showing a new one: an anacrusis, or the last bar that completes it.
- **Key, time and tempo changes** at a bar's start: `key`, `timeSig`, `tempo` hold until
  the next change **in the same section**; every section starts from `global`, so each
  bar's key and length are known from its section alone and stay the same in every
  pass of the form. `ramp: {bpm, bars}` changes the tempo gradually from the bar's
  start (after its `tempo`, if any) to `bpm` over `bars` bars (cut at the section's
  end), linear in beats, and holds `bpm` after it. Chord beats count in the bar's own
  time signature.
- **Dynamics.** `dyn` sets the track's level from this event on, in play order across
  bars and sections; a track with no mark yet plays at full level. Levels scale the
  velocity: pp 0.25, p 0.4, mp 0.55, mf 0.7, f 0.85, ff 1. `hairpin: 'cresc' | 'dim'`
  starts a hairpin at the event; it runs to the track's next event (any voice) with
  `hairpin: 'end'`, a `dyn` or another hairpin, and the level moves linearly in time to
  that event's `dyn`, or else one level up (cresc) or down (dim). A hairpin with no end is
  a check warning and runs to the end.
- **Articulations** (`art`): staccato sounds half the written length; accent plays
  1.3 × the velocity; tenuto sounds the full length (as an unmarked note does here);
  fermata holds: every track's time runs at half speed for the length of the event, so
  the whole band waits (overlapping fermatas count once).
- **Sustain pedal** (`pedal`, at the event's start): `down` presses it, `up` lifts it,
  `change` lifts and presses at once. A note of the track whose sound ends while the
  pedal is down (strictly after it went down) sounds until the pedal lifts; a pedal
  never lifted lifts at the end.
- **Repeats** inside a section: `repeatStart` on a bar, `repeatEnd: times` on the bar
  that ends the passage (a repeat end with no start goes back to the section's first
  bar, or to the bar after the previous repeat end), and `ending: [passes]` on the bars
  of a volta (a bar is skipped on passes it does not list). The arranger writes them
  out: `|: 1 2 [3 e1 :|] [4 e2]` plays 1 2 3 1 2 4. Repeats do not nest. After the
  last pass of a repeat, the pass count stays until a bar with no `ending` is played.
- **D.C., D.S., Fine and Coda** inside a section: `jump: 'dc' | 'ds'` on a bar goes, at
  its end and once (after the bar's own repeat), back to the section's first bar or to
  the bar with `segno`. From there repeats are not taken and voltas play only their
  last ending; play stops after a bar with `fine`, or goes on at the next bar with
  `coda` after a bar with `toCoda`.

### Schema 3: performance marks

The marks classical sources write that change how notes are played or drawn
(owner, 2026-10-24: they were dropped by the first MusicXML importer). Like schema 2,
everything is optional and additive: a score that uses none of it is written exactly as
before (schema 1 or 2), and only a score that uses a mark below is written as schema 3.

```ts
interface NoteEvent {
  // … schema 1 and 2 …
  // schema 3
  dyn?: Dynamic // adds pppp ppp fff ffff and the accents sf sfz sffz fz rf rfz fp sfp sfpp fzp
  slur?: { start?: number[]; end?: number[] } // slur numbers 1-16
  hairpinText?: { text: string; dashes?: true } // the hairpin is written as words
  trem?: { marks: 1 | 2 | 3 | 4; pair?: true; unmeasured?: true }
  orn?: Ornament
  tech?: 'pizz' | 'arco'
  ottava?: '8va' | '8vb' | '15ma' | '15mb' | 'end'
  words?: string[] // expression text written at this event
  rehearsal?: string // a rehearsal mark
}
interface Ornament {
  type:
    | 'trill'
    | 'turn'
    | 'delayedTurn'
    | 'invertedTurn'
    | 'delayedInvertedTurn'
    | 'mordent'
    | 'invertedMordent'
  upper?: number // MIDI: the auxiliary above (trill, turns, inverted mordent)
  lower?: number // MIDI: the auxiliary below (turns, mordent)
  accUpper?: -2 | -1 | 0 | 1 | 2 // a written accidental above the sign (0: natural)
  accLower?: -2 | -1 | 0 | 1 | 2 // below it
  line?: true // a trill's wavy line, over the note and its tied continuation
}
interface Bar {
  // … schema 2 …
  tempoAt?: { at: number; bpm: number }[] // schema 3: tempo changes inside the bar, at ticks
}
interface ScoreSource {
  // … schema 2: url, edition?, license, deviations …
  // schema 3 (Classical and public-domain imports: a piece restored from several sources)
  others?: { url: string; edition?: string; license: 'CC0' | 'public-domain' }[]
  record?: string // the URL of the repair record
  // deviations[].kind adds 'repaired', 'differs' and 'corrected'
}
```

- **Extreme dynamics.** pppp 0.1, ppp 0.16, fff 1.15, ffff 1.3 continue the level
  table (a level above 1 is louder than ff; MIDI caps the velocity at 127). Hairpins
  without a target step within pp–ff as before; from outside it they step to the
  nearest level inside.
- **Accent dynamics** play a momentary level and recover: sf, sfz, fz, rf and rfz peak
  at `max(0.85, level × 1.3)`, sffz at `max(1, level × 1.3)`, and the track's level
  is unchanged after them; fp peaks at f (0.85), sfp, fzp and sfpp at the sf peak, and
  the level becomes p (sfpp: pp) from that event on. The peak is the velocity of every
  note of the track that starts with the marked event (all voices); the note's sound
  then falls to the level after the mark (`recover = after / peak`) as
  `recover + (1 − recover)·e^(−t / 0.12 s)`. A hairpin that ends at an accent ends one
  level up or down as an unmarked end does; the accent sits on top.
- **Slurs.** `slur.end` lists the slurs that end at this event, `slur.start` those
  that begin; ends are taken before starts, so one note can end a slur and begin the
  next with the same number. Numbers pair per track in written order, across voices,
  bars and systems; slurs nest and may overlap. A start with no end is a check warning
  (`slur-open`) and is drawn to the end of the score; an end with no start is ignored
  for playback. In playback, every note of the slur's voice from its first to its last
  note except the last is connected to the next one: instruments with a legato
  transition play it (no new bow or breath attack), and the last note is played as
  usual.
- **Text crescendos.** `hairpinText` writes the hairpin that starts at this event as
  words ("cresc.", "dim.", "molto cresc.", …) instead of a wedge, with a dashed line
  to its end when `dashes` is set. It plays exactly as a hairpin; it needs `hairpin`
  `cresc` or `dim` on the same event.
- **Tremolo.** `trem.marks` slashes split a note into repeated notes of value
  `max(base, 4) × 2^marks` (a quarter with one slash: eighths; a half with three:
  32nds), keeping the event's tuplet ratio and its tie chain; `unmeasured` plays 32nds
  whatever the slashes. `pair` makes a two-note tremolo with the voice's next event:
  both events keep their sounding length (each half of the span) and are drawn at
  twice their value; the span alternates the two at the same rate, starting with the
  first. Repeated notes keep the note's level, accent and technique.
- **Ornaments** are realised mechanically on the note and its tie chain. The step `s`
  is the note value among 16th, 32nd, 64th and 128th whose length at the note's tempo
  is closest to 1/13 s (on a log scale), never more than a quarter of the note.
  - trill: from the upper note, alternating with the main note in steps of `s`, an even
    number of notes, the last main note taking what is left (at least two notes);
  - turn: upper, main, lower in steps of `s`, then the main note for the rest;
    inverted turn: lower, main, upper, then main; a delayed turn (or delayed inverted
    turn) holds the main note first and plays its four-note figure in the last `4s`;
  - mordent: main, lower, then main for the rest; inverted mordent: main, upper, main.
    `upper` and `lower` are stored, so playback never guesses a pitch; `accUpper` and
    `accLower` only draw an accidental with the sign.
- **pizz. and arco.** `tech` changes the track's technique from this event on, in play
  order across bars and sections, until the next mark; a track starts arco. String
  voices (violin, viola, cello, double bass, fiddle, string section) play pizzicato as
  a pluck: the analysed arco spectrum, tilted to a plucked string's, with every partial
  decaying exponentially (faster for higher partials and higher notes) and damped
  80 ms after the written length. Other voices ignore it. No model data is added.
- **8va and 8vb** (`ottava`) are drawing only: notes keep their sounding pitches, and
  the staff shows them an octave (`15ma`/`15mb`: two) lower or higher under a bracket,
  from this event up to (not including) the track's next event marked `end`.
- **Mid-bar tempo changes** (`Bar.tempoAt`, `0 < at <` the bar's ticks, increasing)
  change the tempo at that tick for the rest of the bar and hold, like a bar's `tempo`,
  until the next change in the section; they end a running ramp.
- **Expression text** (owner, 2026-10-24): `words?: string[]` keeps the written words
  of a direction (dolce, espressivo, morendo, "II.", "Poco adagio", …; each at most
  120 characters) on the event at its position and track, and `rehearsal?: string`
  a rehearsal mark. The score draws words in italics above the staff and rehearsal
  marks in a box above the first staff of the part. Only a few words play:
  - espressivo, cantabile, solo and en dehors (any word containing one of them,
    ignoring case and accents: "molto espressivo", "espress.", "cantabile") raise the
    track by +2 dB (× 1.259) from the event;
  - marcato (not "non marcato") plays every note as if it carried an accent;
  - each lasts until the track's next dynamic mark (`dyn`) or 8 bars of the
    timeline, whichever comes first; a new word of the same kind restarts it.
    Every other word is display only. "pizz." and "arco" are `tech`, and "cresc.",
    "dim." and their variants are `hairpinText`, never `words`.

### Schema 4: import fidelity and master compression

Schema 4 holds the additions of 2026-10-24 and 2026-10-25, none released before it: the
fields the classical imports need (Import fidelity), the master's bus compressor (Master
compression), lyrics and blended chords (Lyrics and blended chords), and the section mix
(Score model, Section mix; 2026-11-14). A score that uses any of them is written as
schema 4.

#### Import fidelity

What the classical imports lost in their second review (2026-10-24): marks and timings
that sound, which schema 3 could not hold. As before, everything is optional and
additive, and only a score that uses something below is written as schema 4.

```ts
interface NoteEvent {
  // … schemas 1 to 3 …
  // schema 4
  voice?: 2 | 3 | 4 | 5 | 6 | 7 | 8 // voices 5 to 8
  art?: (Articulation | 'staccatissimo' | 'marcato')[]
  arp?: 'up' | 'down' // a rolled chord
  chordVel?: number[] // 0-1: the velocity of each `chord` pitch, in its order
  pedalAt?: { at: number; pedal: 'down' | 'up' | 'change' }[] // pedal marks inside the event
}
interface Bar {
  // … schemas 2 and 3 …
  partial?: number // schema 4: may be longer than the time signature's bar
}
```

- **Voices 5 to 8.** A staff of a MusicXML source can hold more than four voices in a
  measure (OMR output does, and so do some engravings); schema 4 keeps up to eight, so
  no note is lost. They behave as voices 2 to 4 do.
- **Staccatissimo** sounds a quarter of the written length (staccato: half);
  **marcato** (the strong accent `^`) plays 1.5 × the velocity (accent: 1.3). Both are
  drawn with their own signs, above or below the note as staccato and accent are.
- **Arpeggio** (`arp`): the event's pitches start one after another, from the lowest
  (`up`) or the highest (`down`), each 30 ms (at the note's tempo) after the one before,
  the whole spread at most half of the event's sounding length; each pitch still ends
  at the event's end. A chord of one pitch is not rolled. The score draws a wavy line
  before the chord (ending in a downward arrowhead at the bottom for `down`).
- **Chord velocities** (`chordVel`): the velocity of each pitch in `chord`, in the same
  order and of the same length; `vel` stays the velocity of `pitch`. A MIDI chord whose
  notes have different velocities keeps them here instead of the highest one.
- **Pedal inside an event** (`pedalAt`): a sustain pedal mark that falls inside an event
  (`0 < at <` the event's sounding length, in ticks from its start, increasing) instead
  of at an event's start, so a mark that no event starts with keeps its exact time. It
  plays as `pedal` does at that time and is drawn at that place under the staff.
- **Larger tuplets.** `n` and `m` go up to 32 (schema 2: 16), as Liszt's 17:12 runs.
- **Stepped tempo changes.** A bar may hold up to 64 `tempoAt` changes (schema 3: 16),
  so a MIDI rit. written as a tempo step every 16th keeps every step.
- **Long bars.** `partial` may exceed the time signature's bar (at most 16 whole notes):
  a measure that a source writes longer than its time signature, as MuseScore's
  irregular measures, keeps every note and lasts as long as its notes do.

A notes track whose preset is a drum voice (`drum` in the instrument table: the kit,
hand drums, taiko, gong) holds General MIDI percussion keys as pitches (35 bass drum,
38 snare, 42 hi-hat, 49 crash, 81 triangle, …), plays each with that one preset and is
drawn with the percussion clef, each note at its preset's place on the accompaniment's
kit staff (all of a track's notes on one line). No schema change is needed for it. A click on
such a staff writes the preset's own General MIDI key (`drumKeyForPreset`; kick 36, snare
38, hi-hat 42; 38 for a drum with no key), never a treble-clef pitch.

#### Master compression

Owner, 2026-10-24: the Canon's opening, a lone cello, sat about 11 dB below the body of
the piece and was inaudible on laptop speakers. The master gets a gentle bus
compressor, **on by default**, before the drive and the limiter.

```ts
interface Master {
  // … schema 1 …
  compression?: number // the compressor's amount, 0 (off) to 2; omitted: 1
}
```

- **Default on, file unchanged.** A score without `compression` plays at amount 1, so
  every existing file gets it without being rewritten. `compression` is stored only when
  it differs from 1 (`set_master` with 1 removes it), so a score that keeps the default
  is written exactly as before (schema 1, 2 or 3 unless it uses an import-fidelity
  field). A score that stores it (turned off, or another amount) is written as schema 4, which an app that reads up to schema 3
  refuses with its "unsupported schema version" message instead of a confusing unknown
  key; a file that says 1, 2 or 3 but has `master.compression` is refused with that
  path. Amounts outside 0-2 open, and `check` reports them.
- **The compressor** follows the approved reference chain,
  `ffmpeg acompressor threshold=-24dB ratio=3 attack=20 release=400 makeup=4dB` then
  `loudnorm`, at amount `a`:

  | Parameter | Value                                                                                                                                                                                                                       |
  | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | threshold | −24 dBFS                                                                                                                                                                                                                    |
  | ratio     | `1 + 2a` (3:1 at 1)                                                                                                                                                                                                         |
  | knee      | soft, 9 dB wide (ffmpeg's default knee 2.828, ±4.5 dB around the threshold)                                                                                                                                                 |
  | detector  | stereo-linked: the mean of \|L\| and \|R\|, squared and smoothed (RMS); one gain for both channels                                                                                                                          |
  | attack    | 20 ms, release 400 ms, with ffmpeg's coefficients: each sample moves the detector by `min(1, 4000 / (ms × rate))` of the way (time constants 5 and 100 ms)                                                                  |
  | makeup    | `12 × (1 − 1/ratio)` dB (8 dB at 3:1)                                                                                                                                                                                       |
  | ceiling   | the compressor never lifts a sample above −1 dBFS: a sample its gain would raise past that stays at the larger of −1 dBFS and its own level, so the compressor alone never makes a sample clip, with or without the limiter |

  The makeup is the reference's 4 dB plus 4 dB that stands in for its loudness stage:
  `loudnorm` measures a whole file first, which a live, partial or incremental render
  cannot, so a signal 12 dB above the threshold (about −12 dBFS) passes at the same level
  and quieter passages rise by up to 8 dB. Measured 2026-10-24 on 44 library pieces (every 25th), balanced with the old
  chain to −16.5 dBFS RMS: with the compressor their RMS is −20.1 to −13.8 dBFS (median
  −16.7, from −16.5) and their peaks moved by −4.0 to +2.3 dB; 3 of the 44 now miss the
  library's level gate (peaks −0.19 and −0.25 dBFS against −0.5, one RMS −20.07 against
  −20) until the library is balanced again with this chain (`renderAndBalance` uses it).
  Re-balanced 2026-10-25 ([music-library.md](music-library.md) → Re-balance for the
  compressed master): of the 1,100 pieces, 54 were outside the gate with the compressor and
  none after; RMS −20.1 to −12.0 dBFS (5–95 % spread 3.1 dB) became −19.4 to −14.9 (median
  −16.5, spread 0.8 dB); 80 transient-heavy pieces stay below −17 dBFS, held by the peak.
  The Canon (canon-restored) goes from 7.2 to 3.3 LU between its opening and its body
  (RMS 6.4 to 2.4 dB). There is no slower levelling stage: the compressor alone brings a
  quiet opening close enough (Acceptance: the Canon-like test, 10.8 to 3.9 dB).

- **Off** (`compression: 0`) skips the stage: the master is then bit-identical to the
  schema 3 chain.
- **Deterministic and exact in parts.** The detector starts at 0 at the piece's first
  sample and is rounded to a 32-bit float after every sample. A partial render with the
  compressor mixes and runs the detector from the piece's start, so it still equals the
  slice of a full render; the incremental renderer continues the detector from its state
  before the changed span and stops recomputing once that state equals the old one after
  the span (Incremental rendering).

#### Lyrics and blended chords

Owner, 2026-10-25 (pre-launch editing, part 1): sung text under the notes, and a notes
track that can play a chord the way an auto pad does, so an auto track can be frozen
into notes without changing its sound (Tracks › Freeze). Like the rest of schema 4,
both are optional and additive; a score that uses either is written as schema 4.

```ts
interface NoteEvent {
  // … schemas 1 to 4 …
  lyric?: Lyric[] // one syllable per verse, verses in increasing order, each once
  blend?: true // the event's pitches sound as one voice of the instrument
}
interface Lyric {
  text: string // 1-40 characters
  verse?: number // 1-8; 1 when omitted
  syllabic?: 'begin' | 'middle' | 'end' // where the syllable sits in its word; omitted: a whole word
  extend?: true // the syllable holds over the following notes (a melisma line)
}
```

- **Lyrics** belong to notes, not rests (a rest with a lyric is a parse error), and to
  one voice. A syllable with `begin` or `middle` is followed by a hyphen in the next
  syllable of its verse; `extend` draws the melisma line to the last note before the
  verse's next syllable. Lyrics never sound. `set_lyric` and `set_lyrics` write them
  (Op catalog); MusicXML keeps them both ways (Interchange › MusicXML). The notation
  layer is in `apps/music`; core keeps no layout data.
- **Lyrics on the score** (2026-10-28, MCP test pass): the score (editor, PDF, images)
  draws each verse as a line of serif words under its staff, below the staff's lowest
  note, and below its dynamics and hairpins (and pedal marks) when the staff has them.
  Each syllable is centred on its notehead; a hyphen sits between a `begin` or `middle`
  syllable and the next one of its verse (after the syllable at the end of a line); an
  `extend` syllable draws its melisma line to the last note before the verse's next
  syllable. Verses stack in increasing order.
- **Blended chords** (`blend`): a note with a `chord` whose pitches the arranger plays as
  one event of all its pitches (`pitch` first, then `chord`) at the event's velocity, as
  an auto pad's chord is: the synthesizer renders it as one voice, dividing the chord by
  its size, instead of one sound per pitch. A blended note ties to the voice's next
  event when every pitch is tied and the next event has the same pitches. Ornaments are
  not realised on a blended note, a tremolo repeats the whole chord, and `arp` does not
  roll it. `blend` on a rest, a grace note, a single pitch or with `chordVel` is a parse
  error. MusicXML and MIDI have no such sound setting: MusicXML export reports it as
  dropped; MIDI writes the pitches as notes.

## File format

`.gladmusic`, MIME `application/vnd.gladoffice.music+json`. UTF-8 JSON with
`"format": "gladmusic"` and `"schema": 1`, `2`, `3` or `4`. It is not a `.glad` kind: `.glad` belongs to
the artboard. It is in `textFormats` (`packages/platform/src/platform.ts`), so it is never
offered as plain text to rename.

- `serialize(doc)` writes keys in a fixed order, two-space indented, with every object or
  array that fits in 96 characters on one line (each note event on one line), and a final
  newline. `parseMusicFile` then `serialize` gives the same bytes.
- **Versions.** `serialize` writes the lowest schema that holds the score: 1 when it
  uses nothing of schema 2, so a phase 1 app still opens it; 2 otherwise, which a phase
  1 app refuses with its "unsupported schema version" message instead of a confusing
  unknown key; 3 when it uses a schema 3 mark, which an app that reads only 1 and 2
  refuses the same way; 4 when it uses a schema 4 field or value: `master.compression`,
  a track's `clef`, a voice above 4, staccatissimo, marcato, `arp`, `chordVel`, `pedalAt`, `lyric`, `blend`, a `partial`
  longer than the bar, more than 16 `tempoAt` changes in a bar or a tuplet above 16,
  which an app that reads up to 3 refuses the same way. The parser reads all four; a
  file that says a lower schema than a field or value it uses needs is refused with
  that field's path.
- `parseMusicFile(bytes | text)` is the strict gate: unknown keys, wrong types, an
  unknown `format`, a `schema` other than 1 to 4, unknown track ids in `notes` or `patterns`,
  notes for an auto track, duplicate ids, `form` naming an unknown section, a duration
  outside the allowed set, a tuplet group that does not close, a grace note that is a
  rest, tied or starts a tuplet, an ornament without the auxiliary its type needs,
  `hairpinText` without a starting hairpin, a two-note tremolo with no following
  event in its voice, `tempoAt` positions that are not increasing inside the bar, a
  `chordVel` whose length differs from `chord`'s, `pedalAt` positions that are not
  increasing inside their event, a lyric on a rest or two lyrics of one verse on a note,
  a `blend` on a rest, a grace note, a single pitch or with `chordVel`, a chord beat
  past its bar's time signature, a pattern
  that does not fit its role, or a parameter name the preset does not have, all throw `MusicFileError` with the JSON path. Values that are
  well-formed but questionable (a bar that is not full, a note out of an instrument's
  range, an unknown chord symbol, a parameter out of range) open, and `check` reports
  them.
- A score has at most 512 bars per section, 64 sections and 256 form entries;
  structural ops reject growth past these shared file limits atomically, including
  the form entry appended when a section is added or duplicated.
- The JSON Schema is generated from the same zod schema into
  `packages/music-core/schema/gladmusic-4.json` (`bun run --filter @gladoffice/music-core
schema`); a test fails when the committed file differs. `gladmusic-1.json` to
  `gladmusic-3.json` stay as published for schemas 1 to 3 and are no longer generated.

## Op catalog

`applyMusicOps(doc, ops) → { doc, summary } | { failure }` in `packages/music-core/src/ops.ts`
is the only way to change a score. The editor's UI, the in-app agent and the phase 2 CLI
and MCP server all call it. The batch is atomic: the first rejected op returns
`{ index, op, error, reason, usage? }` and the input is untouched. `musicOpCatalogBody()`
describes the ops for the agent's tool schema (`schemaOpsArray`) and the guide.

A chord symbol typed in lower case is kept with its root and its slash bass in upper
case (`normalizeChordSymbol`: "am" → "Am", "bbm7/f" → "Bbm7/F"; owner decision #38,
2026-11-14), so the score never shows "am" beside "Am". Test
(`packages/music-core/tests/ops.test.ts`): `set_chord writes the root and the bass in
upper case`.

Addresses: `section` is a section id, `bar` and `note` are 1-based. `track` defaults to the
first notes track; `voice` (1 or 2) to 1, and `note` counts the events of that voice
(rests and grace notes count). A pitch is a MIDI number or a note name (`"F#5"`); a
duration is `{base, dots?}` or the short form `"4"`, `"8."`, `"16"`, `"32"`, `"4.."`.

| Group      | Ops                                                                                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| notes      | `set_note`, `insert_note`, `delete_note`, `transpose`, `move_notes`, `add_tuplet`, `remove_tuplet`, `insert_grace`, `delete_voice`                                                |
| expression | `set_expression` (dynamic, hairpin, pedal, articulations of an event)                                                                                                             |
| lyrics     | `set_lyric`, `set_lyrics`                                                                                                                                                         |
| clipboard  | `paste`, `delete_notes`, `clear_bars`                                                                                                                                             |
| harmony    | `set_chord` (validated with tonal, root and slash bass written in upper case: "am" is stored as "Am"; `null` removes), `harmonize`                                                  |
| structure  | `set_bar` (key, time, tempo, ramp, repeats, ending), `add_bar`, `delete_bar`, `duplicate_bar`, `add_section`, `rename_section`, `delete_section`, `duplicate_section`, `set_form` |
| tracks     | `add_track`, `delete_track`, `duplicate_track`, `move_track`, `set_track_name`, `freeze_track`                                                                                    |
| sound      | `set_track_instrument`, `set_track_mix`, `set_section_mix`, `set_track_pattern`, `set_master`                                                                                     |
| song       | `set_global` (bpm, key, time signature), `set_meta`, `transpose_piece`                                                                                                            |

- `duplicate_bar {section, bar, toBar?}` copies the bar (or the run of bars up to
  `toBar`, as one block) right after itself (after `toBar`). Test
  (`packages/music-core/tests/ops.test.ts`): `duplicate_bar copies a run of bars as one block`.
- `transpose {section, bar?, note?, toBar?, toNote?, steps? | semitones?}` moves a range:
  `steps` moves diatonically in the key (the letter moves, the key signature's accidental
  applies, a chromatic note keeps its offset from the key), `semitones` chromatically.
- `set_global` with a new time signature re-fills every bar it governs (bars after a
  `timeSig` change in their section keep theirs): events past the new bar length are
  cut, a shorter bar is padded with rests, drum steps are cut or padded. A new key does
  not move notes; `transpose` does (in each bar's own key).
- `set_bar {section, bar, key?, timeSig?, partial?, tempo?, ramp?, repeatStart?,
repeatEnd?, ending?, segno?, jump?, fine?, toCoda?, coda?, tempoAt?}`: `null` (or `false`)
  removes a field. A change of a bar's length re-fills the bars it now governs, as
  `set_global` does.
- `add_tuplet {section, bar, note, n?, m?}` turns an event of length D into a group of n
  events of `D / m` (the first keeps the pitch, the others are rests); `n` defaults to 3,
  `m` to the largest power of two below `n` (3 for a duplet). `D / m` must be a plain duration. The event
  may not be a grace note or in a group already. `remove_tuplet` turns the group that
  holds `note` back into plain events of the group's length (the first keeps its pitch).
- Inside a tuplet group, `set_note`'s and `insert_note`'s durations are written values
  and keep the group full (Bar integrity).
- `insert_grace {section, bar, note, pitch, dur?, kind?}` puts a grace note (default an
  eighth acciaccatura) before `note`; `delete_note` on a grace note removes it.
- `delete_voice {section, bar, track?, voice?}` removes a voice (default 2) of the bar.
- `set_note`'s `chord` sets the other pitches of a chord (`null` or `[]` removes);
  `transpose` moves them with the note.
- `delete_note`'s `pitch` removes only that pitch of a chord (owner, 2026-10-25): the
  event keeps its other pitches, with their tie list and chord velocities (the lowest
  one left becomes `pitch` when `pitch` itself goes); a single pitch left becomes a rest
  as without `pitch`. A pitch the event does not have is refused. The pure
  `chordNote(event, pitch)` is the event with that pitch only (its tie and velocity
  kept), which the editor copies as a one-note clip.
- `set_expression {section, bar, note, dyn?, hairpin?, pedal?, art?, slur?, hairpinText?,
trem?, orn?, tech?, ottava?, words?, rehearsal?}`: `null` removes a mark; `art` and
  `words` replace the list (`[]` clears it). An `orn` without `upper`/`lower` takes the
  neighbouring notes of the bar's key (the letter above or below, with the key
  signature's accidental, or the written `accUpper`/`accLower`).
- `transpose` moves an ornament's auxiliaries with its note.
- `set_track_instrument` with a new preset starts from that preset's defaults; `params`
  must name the preset's parameters, within their ranges.
- `set_track_pattern {track, pattern, section?, bar?}`: without `section` it sets the
  track's default; with it an override; `pattern: null` silences, `"inherit"` removes the
  override.
- `set_section_mix {section, track, gainDb?, mute?}` sets a track's level and mute in one
  section (Score model, Section mix): `gainDb` −24 to +12 dB, added to the track's level,
  `0` removes it; `mute: false` removes the mute; at least one of the two is given. Deleting
  a track removes its section mix, duplicating copies it, freezing keeps it; duplicating a
  section copies its mix. Tests (`packages/music-core/tests/ops.test.ts`): `set_section_mix
  sets and clears a track's level and mute in one section`, `a section mix follows its track
  when it is deleted, duplicated or frozen`; (`packages/music-core/tests/synth.test.ts`):
  `a section mix mutes or lowers a track in that section only`;
  (`packages/music-core/tests/file.test.ts`): `a section mix is schema 4 and names known
  tracks`.
- `set_note`'s `blend` (`true` or `false`) makes a chord sound as one voice (Lyrics and
  blended chords); a note without a chord cannot blend.
- `move_notes {section, notes: [{bar, note, voice?}], track?, steps? | semitones?,
ticks?}` is the drag of selected notes: `steps` moves each note diatonically in its
  bar's key and `semitones` chromatically (with its chord, tie list and ornament
  auxiliaries, as `transpose` does); rests are left alone. Pitches are stored as MIDI
  numbers and spelled from the bar's key wherever they are shown, so a moved note is
  spelled as the key spells it (E up a semitone in C major is F, F up one is F♯, B♭
  major spells it G♭ instead). `ticks` moves the onset of one note (plain, outside a
  tuplet, not a grace note) inside its bar by that many ticks (192 a whole): its old
  place becomes rests and it is written over the new place as `paste` overwrites (what
  it covers goes, a note it cuts into keeps the part before it); the note must stay in
  the bar and on the 64th grid. The pure `nudgePitch(pitch, {steps | semitones}, key)`
  is what the editor previews while dragging. A ref's `pitch` moves only that pitch of
  the chord (owner, 2026-10-25): its tie entry and velocity go with it, the other
  pitches stay, and a move onto another pitch of the same chord is refused.
- `set_lyric {section, bar, note, track?, voice?, verse?, text, syllabic?, extend?}` sets
  one note's syllable of a verse (default 1; `text: null` removes it; `syllabic`
  `single` is stored as no `syllabic`). `set_lyrics {section, bar, note?, track?, voice?,
verse?, text}` writes a phrase from text over successive notes of the voice from
  `note` (default 1), across bars: spaces end words, hyphens split syllables
  (`Twin-kle`), and each `_` (alone or ending a syllable, `star__`) holds the syllable
  before it over one more note, setting its `extend`. Rests, grace notes and notes that
  continue a tie get no syllable; the syllables of the verse already on the written
  notes are replaced, others are kept. More syllables than notes left in the section is
  rejected. `splitLyrics(text)` is the pure split.
- `harmonize {section, bar?, toBar?, track?, voice?}` replaces the chord symbols of the
  bars (default the whole section) with the harmonizer's suggestions (Harmonizer).
- `transpose_piece {semitones}` (−24 to 24) transposes the whole piece chromatically: every
  note of every notes track (chord notes, tie pitches and ornament auxiliaries with it),
  except tracks whose preset is a drum voice (their notes are kit places); every chord
  symbol (its root and slash bass spelled in the bar's new key); the global key and every
  bar's key change. A new key takes the tonic with the fewest accidentals: C, D♭, D, E♭,
  E, F, F♯, G, A♭, A, B♭, B in major and C, C♯, D, E♭, E, F, F♯, G, G♯, A, B♭, B in minor.
  Auto tracks follow the chords. A note moved outside MIDI 0–127 rejects the batch.
- The track ops are in Tracks; `paste`, `delete_notes` and `clear_bars` in Clipboard.

## Tracks

| Op                | Fields                                                      | What                                                             |
| ----------------- | ----------------------------------------------------------- | ---------------------------------------------------------------- |
| `add_track`       | `kind?`, `role?`, `drum?`, `preset?`, `name?`, `id?`, `at?` | add a notes track (default) or an auto track                     |
| `delete_track`    | `track`                                                     | remove it with its notes and pattern overrides                   |
| `duplicate_track` | `track`, `name?`                                            | copy it right after itself: notes, overrides, instrument and mix |
| `move_track`      | `track`, `to`                                               | move it to 1-based place `to` in the track list                  |
| `set_track_name`  | `track`, `name`                                             | rename it; its id, notes and sound stay                          |
| `set_track_clef`  | `track`, `clef` (`null`: chosen again)                      | the clef its staff shows: treble, bass, alto or tenor            |
| `freeze_track`    | `track`                                                     | turn an auto track into a notes track that sounds the same       |

- **Defaults.** `role` is `melody` (notes tracks only, the default), `pad`, `arp`, `bass`
  or `drums`; `drum` picks a kit part, `kick` (default), `snare` or `hat`. A new track
  takes the instrument, mix and (auto) pattern of the new score's track of that role
  (Melody, Pad, Arpeggio, Bass, Kick, Snare, Hat in `defaultTracks()`), and its name
  unless `name` is given; a drum row is fitted to the global time signature. `preset`
  replaces the role's instrument (with its default parameters). A notes track with a
  bowed-string preset (violin, fiddle, string section, viola, cello, double bass) takes
  its stage seat from the default import mix instead: pan −0.5, +0.55, −0.2 or +0.2,
  0 dB, reverb send 0.3. Ids are made from the name, unique (`id` must be free). An auto
  track needs a role other than `melody`. A score keeps at most 64 tracks and at least
  one; `add_track` and `duplicate_track` past 64 and `delete_track` of the last track
  are rejected. `duplicate_track`'s copy keeps the name unless `name` is given.
- **Names** (`set_track_name`, owner, 2026-11-02). `name` is trimmed and then 1 to 80
  characters; a blank name is rejected. The track keeps its id, so ops that address it
  and pattern overrides are unaffected. The name is stored exactly as given: exports
  (MusicXML `part-name`, the MIDI track name, ABC `V:` names) use it, and the editor shows
  it as typed. Only the names new scores and the library give their tracks are shown
  translated (Tracks in the panel, Track names).
- **Clef** (owner decision #5, M-N2, 2026-11-14). A notes track's staff shows the
  treble, bass, alto or tenor clef its `clef` names. Without one the clef is chosen
  (`trackClef` in `packages/music-core/src/tracks.ts`): the bass clef when most of its
  notes lie below middle C, else the treble clef, and for a track with no note yet the
  clef its instrument's range sits in (a range centred below middle C takes the bass
  clef), so a new cello, double bass, bassoon, tuba or bass guitar track starts in the
  bass clef. A track whose preset is a drum voice always has the percussion staff, and
  `set_track_clef` on it, or on an auto track, is rejected. A clef moves no note: it
  changes where notes are drawn, where a click writes and where a first typed letter
  lands. Interchange:
  - **MusicXML** writes every part's (or staff's) clef, set or chosen, in its first
    measure (`<clef>` G 2, F 4, C 3, C 4) and reads the first clef of each part and staff
    back; a read clef the automatic choice would give anyway is not stored. Other clefs
    (G 1, F 3, C 1, C 2, C 5, octave clefs), clef changes inside the piece and TAB stay
    unread, as before: the track's clef is then chosen.
  - **ABC** reads `clef=` (and the bare words `treble`, `bass`, `alto`, `tenor`) on a
    `V:` field, or on `K:` for a tune of one voice, and writes `clef=bass`, `clef=alto` or
    `clef=tenor` on a voice's `V:` line (treble is ABC's default and is not written).
  - **MIDI** has no clef: an import leaves every clef to be chosen, an export writes none.
  - The score PDF and images draw the same clefs as the editor.

  Tests (`packages/music-core/tests/tracks.test.ts`): `set_track_clef sets, clears and
  rejects a clef`, `a track without a clef takes it from its notes or its instrument's
  range`; (`packages/music-core/tests/musicxml.test.ts`) `MusicXML writes and reads each
  track's clef`; (`packages/music-core/tests/abc.test.ts`) `ABC writes and reads a
  voice's clef`; (`apps/music/tests/layout.test.ts`) `alto and tenor staves draw notes
  and take clicks on their own lines`; (`apps/music/tests/ui2.test.ts`) `the track's
  Clef choice sets and clears its clef`.
- **Freeze** (`freeze_track`). The track becomes a notes track with the same id, name,
  instrument and mix, written from `arrange()`'s events for it: each event takes the
  lowest voice (1 to 8) that is free at its start, is cut at bar lines into notes tied
  across them, and gaps are rests; a pad's chord is one blended note (`blend`), every
  other event a single note; a velocity other than 1 is the note's `vel`. The track's
  pattern and its section and bar overrides are removed. The arranger then gives the
  frozen track exactly the events it gave the auto track, so a render is bit-identical
  (Acceptance). Rejected, with nothing changed: an event off the 64th grid (a bass hit
  at a beat such as 0.3), an event past the score's end, more than eight events
  sounding at once, and a written bar that plays differently in two passes (a chord
  continued from different sections, a different pattern per pass), since a notes bar
  plays the same in every pass. Bars the form never plays stay rests.

## Clipboard

Copying is pure (`copySelection(doc, selection) → MusicClip` in
`packages/music-core/src/clipboard.ts`); pasting and deleting are ops, so a paste is one
undo step and a cut is the copy plus the delete op in one batch (`deleteSelectionOp`).

A selection is a range of one voice, `{kind: 'notes', section, bar, note?, toBar?,
toNote?, track?, voice?}` (whole tuplet groups, with the grace notes before the first
note), or whole bars of chosen notes tracks, `{kind: 'bars', section, bar, toBar?,
tracks?, chords?}` (every notes track by default, chord symbols unless `chords: false`).

The payload is JSON (`application/vnd.gladoffice.music-clip+json` on the system
clipboard), checked by `clipSchema` on paste:

```ts
type MusicClip =
  | { format: 'gladmusic-clip'; version: 1; kind: 'notes'; events: NoteEvent[] }
  | {
      format: 'gladmusic-clip'
      version: 1
      kind: 'bars'
      tracks: { name: string; preset: InstrumentPreset }[]
      bars: {
        ticks: number // the bar's length where it was copied
        timeSig: [number, number]
        key: string
        chords?: ChordSlot[] // present when chords were copied ([] clears on paste)
        notes: NoteEvent[][] // per clip track, every voice (with `voice` fields)
      }[]
    }
```

A notes clip's events run across bar lines in written order without `voice` fields; its
last event is never tied. A version other than 1 is not a clip (`parseClip` returns
nothing), so a later app can change the payload without misreading.

- `paste {section, bar, note?, track?, voice?, tracks?, mode?, clip}`, `mode`
  `overwrite` (default) or `insert`:
  - a **notes clip** goes into one voice of one track at `note` (default 1). Overwrite
    writes it from that note's onset over what is there, across bar lines to the end
    of the section: a note that crosses a bar line is split into notes tied across it,
    a note the paste cuts into keeps the part before the paste, what is left of an
    event after it becomes rests, a tuplet group that would cross a bar line becomes
    rests, and what runs past the section's last bar is cut (the summary says so).
    Insert puts it before `note` in that bar: later events move right and what passes
    the bar line is cut (Bar integrity). The target note may not be inside a tuplet
    group (its first note is allowed).
  - a **bars clip** goes into whole bars from `bar`: its tracks map in order to
    `tracks` (default: the notes tracks from `track` on, in track order); clip tracks
    with no destination are left out (the summary says so). Overwrite replaces those
    tracks' bars, insert first adds as many empty bars before `bar` (the 4096-bar limit
    applies). Each voice is cut or padded to the destination bar's length as a time
    signature change does, and the clip's chords replace the bars' chords (those past
    the bar's beats are dropped). Bar changes (key, time, tempo, repeats) are not
    pasted. Overwrite stops at the section's end.
- `delete_notes {section, bar, note?, toBar?, toNote?, track?, voice?}` turns the notes
  of a range of one voice (as `transpose` addresses it) into rests and removes its grace
  notes; `clear_bars {section, bar, toBar?, tracks?, chords?}` empties whole bars of the
  notes tracks (default every one) and, with `chords: true`, their chord symbols.
- **Other applications.** `clipToMusicXml(clip, {key?, timeSig?, bpm?})` writes the clip
  as a MusicXML 4.0 document (a notes clip flows over bars of `timeSig` from the bar's
  start), which the editor puts on the system clipboard as
  `application/vnd.recordare.musicxml+xml` beside the JSON; `clipFromMusicXml(text)`
  reads MusicXML text another application put there into a bars clip (every part and
  staff a track, every measure a bar, harmony as chords). This uses the full MusicXML
  converter, so what it keeps and drops is as Interchange › MusicXML says. Whether an
  application offers or accepts MusicXML on its clipboard is up to it: MuseScore 4
  copies only its own format and pastes MusicXML only through import, so with it the
  route is a file; applications that put MusicXML on the clipboard paste here.

## Harmonizer

`suggestChords(doc, {section, bar?, toBar?, track?, voice?}) → SuggestedChord[]` in
`packages/music-core/src/harmonize.ts` proposes chords for a melody: rule-based and
deterministic, no AI, no randomness. `harmonize` applies its first choices as one op.

- **Melody.** The notes of one voice of a notes track (default the first notes track,
  voice 1), chord pitches included, per bar. Each note weighs its sounding length in
  beats times its place: 1.5 at the bar's start, 1.2 at its middle, 1 on another beat,
  0.6 between beats (the beat is the dotted quarter in 6/8, 9/8 and 12/8); the part of a
  note carried over into the second half weighs 1.
- **Candidates**, from each bar's own key: in major I, IV, V, vi, ii, iii, V7 and the
  secondary dominants V/V, V/vi and V/ii (II, III and VI major); in minor i, iv, V (major),
  VI, III, VII, V7 and V/iv (I7). A chord's fit in a slot is the share of the slot's
  weight on its tones, a seventh counting half (a melody note on it is a dissonance the
  chord tolerates, not one it explains).
- **Slots.** One chord per bar, or one per half bar when the bar's beats split in two
  (2/4, 4/4, 6/8, 12/8, not a pickup), both halves hold melody and the best chords of
  the halves cover the bar's weight more than 0.3 better than the best single chord.
  Two equal chords in a bar are one.
- **Choice.** The highest total over the range (Viterbi): per slot 2 × fit + 0.1 × the
  root's share of the melody + a prior (I, IV, V, i, iv: 0.1; vi, ii, VI, III: 0.05;
  secondary dominants −0.1 to −0.15), plus progression preferences between neighbours
  (V→I +0.3, V7→I +0.35, ii→V +0.25, IV→V +0.2, I→IV +0.15, vi→ii and vi→IV +0.15, a
  secondary dominant to its target +0.3, V→IV −0.15, the same chord again −0.05, and
  their minor counterparts), the tonic on the first slot +0.4, a cadence at the end (the
  tonic on the last slot +0.6, or V there +0.2 for a half cadence when the melody ends
  off the tonic; a dominant on the slot before +0.4, IV there +0.1) and, in ranges of 8
  bars or more, phrase ends: a dominant at the
  end of every 4th bar +0.2 and the tonic at the end of every 8th +0.3. Ties go to the
  earlier candidate in the list above.
- **Examples** (the tests): Twinkle, Twinkle in C gets C | F C | F C | G C; the Ode to
  Joy theme C | G7 | C | C G | C | G7 | C | G C; a tune in A minor Am | Dm | E | Am.
- **Result.** Per slot `{bar, beat, symbol, degree, score, alternatives}`: `score` is the
  chosen chord's fit (0 to 1), `alternatives` the next three by fit, so the editor can
  preview, swap and accept. Bars without melody get the progression's choice.

## Check

`checkScore(doc) → Issue[]` (`{ severity, code, message, section?, bar?, track?, voice?,
note?, beat?, value?, min?, max?, preset?, scope?, parameter? }`; `value`/`max` of a bar
length are in sixteenths), for the UI and phase 2's `music_check`: bars under- or over-full, per voice, in the bar's own
time signature (`bar-underfull`, `bar-overfull`), notes outside the instrument's range
(`out-of-range`), unknown chord symbols (`unknown-chord`), unknown keys, also of a bar's
key change (`unknown-key`), parameters out of range, also a bar's tempo or ramp
(`param-range`), a form that is empty, a grace note with no note after it
(`grace-dangling`, warning), a hairpin with no end (`hairpin-open`, warning) and a
slur with no end (`slur-open`, warning).

## Arranger

`arrange(doc)` expands the form, then each section's repeats and voltas, into a flat
timeline (beats are quarter notes; each timeline bar carries its own length, time
signature and key) and an event list per track: `{ start, dur, pitches, vel, bar }`
(`bar` is the bar's index in the expanded timeline). Notes tracks follow their bars per
voice, joining tied notes of the same pitch only when the previous note ends exactly at
the next onset (an underfull gap drops the pending tie), with tuplets, grace notes, articulations,
dynamics and the pedal applied as in Schema 2, and the marks of Schema 3: tremolos and
ornaments become their realised notes, accents set `vel` to their peak and
`recover`, pizzicato notes carry `pizz: true`, and a note slurred into the next one
gives that one `from` (the previous pitch). Times stay in beats; the arrangement's
`tempo` map (`{beat, seconds, spb}` segments from the tempo changes, ramps in 16th steps
and fermatas) turns them into seconds: `secondsAt(arrangement, beat)` and
`beatAt(arrangement, seconds)`. The renderer places every segment and note through it.
Auto tracks follow the chord timeline and their effective pattern in each bar:

- `pad {low}`: one event per chord span, every chord tone at its lowest MIDI pitch at or
  above `low` (the sample: A3 = 57); a span is cut where the pad is silenced.
- `arp {low, rootLow, order, rate, velocities}`: the tones are the root at or above
  `rootLow` and the chord tones at or above `low`. A root that lands on a chord tone's
  pitch moves an octave down, or an octave up when down leaves the track instrument's
  range, or is left out when both do; so the pool never holds the same pitch twice and
  every other index keeps its tone (default track, C – G – Am – F: C4 C5 E5 G5, G4 B4
  D5 G5, A3 A4 C5 E5, F4 A4 C5 F5; before, C and Am started on the same pitch twice).
  An `order` index past the pool wraps round it. One step per `rate` note value, the
  order restarting at each chord.
- `bass {low, hits: [{beat, dur, interval}]}`: per chord span the root at or above `low`
  plus `interval` semitones, at `beat` within each bar-long stretch of the span, for hits
  that fall inside the span; each bar skips repetitions whose hits cannot reach it,
  so a long sustained chord does not cause quadratic pattern traversal.
- `drums {steps, pitch?}`: one 16th-note step per entry (a velocity, 0 is off), relative
  to the bar; `steps` has one entry per 16th of the global time signature; steps past a
  shorter bar are not played.

The arranger runs in near-linear time in the number of notes: the per-note lookups
(dynamic level, accent, pizzicato, pedal, slurs, paired-tremolo partners) are binary
searches over sorted marks, not scans of the whole track, so a long orchestral piece
(Ode to Joy, about 48,000 events) arranges in a fraction of a second. Its output is
unchanged by this: `music arrange output of library pieces is unchanged` pins it.

## Synthesizer

Pure TypeScript into `Float32Array`s at 44,100 Hz, ported from the reference
(`try/music/compose.py`), with every constant a parameter:

| Preset       | Parameters (defaults from the reference)                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `epiano`     | FM: `index` 1.6, `indexDecay` 4, `decay` 1.4, `release` 0.35, `tine` 0.06                            |
| `pluck`      | `harmonics` 8, `baseDecay` 3, `decaySlope` 2.5, `release` 0.25                                       |
| `pad`        | `detune` 7 cents, `harmonics` 5, `rolloff` 1.6, `attack` 0.5, `release` 1                            |
| `bass`       | `second` 0.25, `decay` 1.2, `release` 0.08                                                           |
| `kick`       | `pitch` 48 Hz, `sweep` 110 Hz, `sweepDecay` 32, `decay` 8                                            |
| `snare`      | `tone` 185 Hz, `noise` 0.6, `body` 0.5, `noiseDecay` 20, `toneDecay` 25                              |
| `hat`        | `decay` 70, `level` 0.25                                                                             |
| `organ`      | nine drawbars (`d16` … `d1`, 0-8), `attack`, `release`                                               |
| `bell`       | inharmonic FM: `ratio` 3.5, `index` 4, `indexDecay` 2, `decay` 1.5, `release` 1                      |
| `squareLead` | band-limited (PolyBLEP) pulse: `width`, `cutoff`, `attack`, `release`, `vibratoDepth`, `vibratoRate` |
| `stringPad`  | detuned PolyBLEP saws: `voices`, `detune`, `cutoff`, `attack` (slow), `release`                      |

- Every preset records an author (the model that wrote it) and, for a voice fitted to
  recordings or built from published acoustics, its source: these eleven are by Claude
  Opus 5.5, which wrote the music editor; the families below name theirs. The editor does
  not show either (owner decision, 2026-10-25); the sources are acknowledged in `NOTICE`.
- Oscillators use rotation recurrences and envelopes multiply per sample, so the sample
  renders in well under the budget; drums use `pitch`-independent voices.
- Every random value (a pad layer's phase, snare and hat noise) comes from a PRNG
  (`mulberry32`) seeded from the document seed and the event's own content (and a drum
  hit's place in its bar), never from render order; equal events render once. A bar renders the same wherever it sits, so a
  render of part of the piece equals the same slice of a full render.
- Mixing: constant-power pan, `gainDb`, a reverb send per track. Mute and solo as in a
  desk: with any track soloed only soloed tracks play. A section mix (Score model) adds
  its `gainDb` to the track's in that section's bars, or mutes the track there.
- Reverb: a feedback delay network (eight lines, Householder mix, two input all-passes
  per channel, a lowpass per line for `damping`, `preDelayMs` before it), each line's
  feedback giving −60 dB at `decay` seconds, scaled so its impulse response has unit
  energy as the reference's noise impulse had. It is linear and deterministic; a partial
  render runs it from the start, so it equals the slice of a full render. (An FFT
  convolution with a seeded noise impulse was tried first and took 5 s for the sample.)
- Master: the compressor (Schema 4: master compression; skipped at amount 0), then
  `× driveDb`, then `tanh` when `limiter` is on, then `× gainDb`. No normalizing, so
  partial renders match full ones. Preview, playback, WAV/MP3/Ogg export and the
  library's preview Worker all render through this one chain (`renderScore` or
  `MusicRenderer`).
- A render lasts until the last event's release ends plus the impulse length.
- Schema 3 events: `pizz` renders the voice's pizzicato when it has one; `from` is
  passed to the voice as the previous pitch, so a spectral sustained voice (strings,
  winds, brass) enters at its sustain level with a 25 ms fade instead of its attack;
  `recover` multiplies the note by `recover + (1 − recover)·e^(−t / 0.12 s)`.
- `encodeWav(channels, sampleRate, bits: 16 | 24)`: RIFF/WAVE PCM, little-endian,
  clipped to ±1.

### Instrument families

The acoustic, world and synth instruments are voices in
`packages/music-core/src/synth/instruments/`, one file per family. Each file exports a
record of `Voice`s (`voice.ts`): `group` (the editor menu's family), `range`, `params`
(named, each with default, min, max, step and unit), `drum`, `seconds(params, hold)`
and `render(…)`, which returns one pitch at unit velocity scale; `renderVoice` scales by
velocity and divides a chord by its size, as for the presets above. `index.ts` merges
the families and `model.ts` adds them to `PRESETS`, so the strict parse of preset and
parameter names, `check`'s ranges and the JSON Schema follow the files with no other
change. Voices share the blocks in `voice.ts` (envelopes, one-pole and RBJ biquad
filters, a Karplus-Strong string tuned by a first-order allpass).

Every `PRESETS` entry explicitly declares `monophonic`, checked exhaustively when a
preset is added. This describes a single-line instrumental part, independently of the
synthesizer's ability to render multiple pitches. The library mapper enforces it for
chords and held-note overlap, plus family-specific speed/breath limits
([music-library.md](music-library.md), Re-orchestration).

| File            | Presets                                                                                     | Menu family |
| --------------- | ------------------------------------------------------------------------------------------- | ----------- |
| `keys.ts`       | `harpsichord`, `celesta`, `musicBox`, `vibraphone`, `marimba`, `xylophone`, `glockenspiel`  | keys        |
| `guitars.ts`    | `nylonGuitar`, `steelGuitar`, `cleanGuitar`, `distortionGuitar`, `fingerBass`, `slapBass`   | plucked     |
| `folk.ts`       | `harp`, `banjo`, `mandolin`, `ukulele`                                                      | plucked     |
| `world.ts`      | `oud`, `kora`, `charango`                                                                   | plucked     |
| `asia.ts`       | `sitar`, `koto`, `guzheng`, `pipa`                                                          | plucked     |
| `bowed.ts`      | `violin`, `cello`, `erhu`, `fiddle`                                                         | bowed       |
| `flutes.ts`     | `flute`, `dizi`, `shakuhachi`, `quena`, `ney`                                               | winds       |
| `winds.ts`      | `clarinet`, `saxophone`, `harmonica`                                                        | winds       |
| `brass.ts`      | `trumpet`, `brassSection`, `frenchHorn`                                                     | winds       |
| `reeds.ts`      | `accordion`, `bandoneon` (keys), `bagpipe` (winds)                                          | keys, winds |
| `synths.ts`     | `sawLead`, `supersaw`, `sub808`, `fmBass`, `choir`                                          | synth       |
| `kit.ts`        | `clap`, `shaker`, `tambourine`, `toms`, `crash`, `ride`, `cowbell`, `woodblock`, `triangle` | percussion  |
| `hand-drums.ts` | `congas`, `bongos`, `djembe`, `cajon`, `tabla`                                              | percussion  |
| `percussion.ts` | `taiko`, `timpani`, `gong`, `steelpan`                                                      | percussion  |

The acoustic guitars use commuted waveguide synthesis (`commuted.ts`) fitted to recordings;
the acoustic piano is resynthesized from analysed recordings (`spectral.ts`). The older presets sit in the menu as keys
(`epiano`, `organ`, `bell`), synth (`pluck`, `pad`, `bass`, `squareLead`, `stringPad`)
and percussion (`kick`, `snare`, `hat`).

Every instrument, its MIDI range (or drum), its model, its parameters with their
defaults, and its author (the model and effort that wrote it, as for templates) with the
recordings a data-driven voice was fitted to (units: s, Hz, cents; the rest are unitless). Drums whose strokes depend on the
pitch read the pitch class (`midi % 12`), as each file documents.

| Preset             | Range  | Model                                                                                            | Parameters (defaults)                                                                                                                                      | Author; source                                                                                                           |
| ------------------ | ------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `piano`            | 21-108 | spectral resynthesis of analysed notes                                                           | `brightness` 0.5, `decay` 1, `release` 0.3 s, `stretch` 0                                                                                                  | Claude Opus 5.5; University of Iowa MIS, Steinway & Sons model B                                                         |
| `harpsichord`      | 29-89  | quill-plucked string pair (8′, 4′ coupler), thin box                                             | `brightness` 0.8, `decay` 3 s, `release` 0.04 s, `pluckPosition` 0.1, `body` 0.25, `coupler` 0.2, `level` 0.85                                             | GPT 6 Astra xhigh                                                                                                        |
| `celesta`          | 60-108 | felt-struck plate modes                                                                          | `attack` 0.008 s, `decay` 3.2 s, `release` 0.18 s, `brightness` 0.12, `inharmonicity` 6.8, `damping` 1.4, `level` 0.62                                     | GPT 6 Astra xhigh                                                                                                        |
| `musicBox`         | 60-108 | comb tooth with inharmonic tines and a tick                                                      | `attack` 0.001 s, `decay` 4.5 s, `release` 0.22 s, `brightness` 0.3, `damping` 1.6, `noise` 0.025, `level` 0.62                                            | GPT 6 Astra xhigh                                                                                                        |
| `vibraphone`       | 53-89  | bar modes 1:4:10, motor tremolo                                                                  | `attack` 0.008 s, `decay` 6 s, `release` 0.18 s, `brightness` 0.22, `tremolo` 0.35, `tremoloRate` 5.5 Hz, `level` 0.65                                     | GPT 6 Astra xhigh                                                                                                        |
| `marimba`          | 45-96  | bar modes 1:4:10, tube resonance                                                                 | `attack` 0.006 s, `decay` 3.2 s, `release` 0.09 s, `brightness` 0.22, `damping` 1, `body` 0.75, `level` 0.65                                               | GPT 6 Astra xhigh                                                                                                        |
| `xylophone`        | 65-108 | bar modes 1:3, hard mallet                                                                       | `attack` 0.001 s, `decay` 1.25 s, `release` 0.035 s, `brightness` 0.65, `damping` 1, `noise` 0.06, `level` 0.62                                            | GPT 6 Astra xhigh                                                                                                        |
| `glockenspiel`     | 79-108 | inharmonic steel bar modes                                                                       | `attack` 0.001 s, `decay` 5.5 s, `release` 0.3 s, `brightness` 0.16, `damping` 1.4, `noise` 0.04, `level` 0.62                                             | GPT 6 Astra xhigh                                                                                                        |
| `cleanGuitar`      | 40-88  | tuned string, pick, magnetic pickup                                                              | `brightness` 0.6, `decay` 5 s, `release` 0.12 s, `pluckPosition` 0.17, `pickupPosition` 0.21, `cutoff` 3800 Hz, `resonance` 0.8                            | GPT 6.1 Sol xhigh                                                                                                        |
| `distortionGuitar` | 40-88  | clean string, 2× oversampled biased tanh, cabinet                                                | `brightness` 0.75, `decay` 5 s, `release` 0.15 s, `pluckPosition` 0.17, `pickupPosition` 0.21, `cutoff` 4500 Hz, `drive` 5                                 | GPT 6.1 Sol xhigh                                                                                                        |
| `fingerBass`       | 28-60  | tuned string, finger pluck, pickup                                                               | `brightness` 0.3, `decay` 5.5 s, `release` 0.12 s, `pluckPosition` 0.3, `pickupPosition` 0.25, `cutoff` 1800 Hz, `damping` 0.4                             | GPT 6.1 Sol xhigh                                                                                                        |
| `slapBass`         | 28-64  | tuned string, thumb-slap transient                                                               | `brightness` 0.9, `decay` 3.5 s, `release` 0.1 s, `pluckPosition` 0.12, `pickupPosition` 0.18, `cutoff` 6000 Hz, `buzz` 0.16                               | GPT 6.1 Sol xhigh                                                                                                        |
| `nylonGuitar`      | 40-88  | commuted waveguide: fitted loop loss, measured pluck-and-body excitation                         | `brightness` 0.5, `decay` 1, `release` 0.15 s, `pluckPosition` 0                                                                                           | Claude Opus 5.5; University of Iowa MIS, Guitar (Raimundo 118 classical guitar, nylon strings)                           |
| `steelGuitar`      | 40-88  | as nylonGuitar, longer, brighter strings                                                         | `brightness` 0.5, `decay` 1, `release` 0.15 s, `pluckPosition` 0                                                                                           | Claude Opus 5.5; University of Iowa MIS, Guitar (Raimundo 118 classical guitar), with steel strings: brighter and longer |
| `harp`             | 24-103 | tuned string, round pluck, soundboard                                                            | `brightness` 0.2, `decay` 5 s, `release` 0.22 s, `pluckPosition` 0.42, `body` 180 Hz, `resonance` 0.4, `level` 0.7                                         | GPT 6 Astra high                                                                                                         |
| `banjo`            | 48-84  | bright string, skin-head body                                                                    | `brightness` 0.85, `decay` 1.1 s, `release` 0.09 s, `pluckPosition` 0.08, `body` 400 Hz, `resonance` 1, `level` 0.85                                       | GPT 6 Astra high                                                                                                         |
| `mandolin`         | 55-91  | detuned pair, optional tremolo picking                                                           | `brightness` 0.75, `decay` 1.5 s, `release` 0.06 s, `detune` 4 cents, `tremolo` 0, `tremoloRate` 12 Hz, `body` 650 Hz                                      | GPT 6 Astra high                                                                                                         |
| `ukulele`          | 60-81  | nylon string, small body                                                                         | `brightness` 0.3, `decay` 1.8 s, `release` 0.1 s, `pluckPosition` 0.32, `body` 700 Hz, `resonance` 0.4, `level` 0.7                                        | GPT 6 Astra high                                                                                                         |
| `oud`              | 40-76  | paired dark courses, deep body                                                                   | `brightness` 0.45, `decay` 1.8 s, `release` 0.12 s, `detune` 3 cents, `tone` 125 Hz, `body` 0.5                                                            | GPT 6 Astra high                                                                                                         |
| `kora`             | 41-77  | nylon string with bridge buzz, calabash                                                          | `brightness` 0.78, `decay` 3.2 s, `release` 0.18 s, `buzz` 0.12, `tone` 350 Hz, `body` 0.35                                                                | GPT 6 Astra high                                                                                                         |
| `charango`         | 64-88  | unison pair and octave course, strum delay                                                       | `brightness` 0.94, `decay` 2.4 s, `release` 0.1 s, `detune` 5 cents, `stroke` 0.003 s, `tone` 900 Hz, `body` 0.25                                          | GPT 6 Astra high                                                                                                         |
| `sitar`            | 48-84  | jawari bloom, tarab resonators, chikari drone                                                    | `brightness` 0.7, `decay` 5.5 s, `release` 0.16 s, `pluckPosition` 0.12, `buzz` 0.65, `sympathetic` 0.3, `drone` 0                                         | GPT 6.1 Sol xhigh                                                                                                        |
| `koto`             | 43-91  | picked string, wooden soundboard                                                                 | `brightness` 0.6, `decay` 2.6 s, `release` 0.12 s, `pluckPosition` 0.16, `body` 0.45                                                                       | GPT 6.1 Sol xhigh                                                                                                        |
| `guzheng`          | 38-91  | two polarizations, shimmering attack                                                             | `brightness` 0.85, `decay` 4.4 s, `release` 0.18 s, `pluckPosition` 0.1, `body` 0.3, `detune` 3 cents                                                      | GPT 6.1 Sol xhigh                                                                                                        |
| `pipa`             | 45-89  | fingernail pluck, lunzhi tremolo                                                                 | `brightness` 0.95, `decay` 1.3 s, `release` 0.08 s, `pluckPosition` 0.08, `body` 0.25, `tremolo` 0, `tremoloRate` 14 Hz                                    | GPT 6.1 Sol xhigh                                                                                                        |
| `violin`           | 55-103 | bowed spectrum through body modes, scrape, vibrato                                               | `attack` 0.07 s, `release` 0.18 s, `brightness` 0.58, `glide` 0 cents, `noise` 0.045, `vibratoDepth` 15 cents, `vibratoRate` 5.5 Hz, `vibratoDelay` 0.22 s | GPT 6.1 Sol xhigh                                                                                                        |
| `cello`            | 36-76  | as violin, body an octave lower                                                                  | `attack` 0.11 s, `release` 0.24 s, `brightness` 0.25, `glide` 0 cents, `noise` 0.04, `vibratoDepth` 13 cents, `vibratoRate` 4.8 Hz, `vibratoDelay` 0.26 s  | GPT 6.1 Sol xhigh                                                                                                        |
| `erhu`             | 55-91  | CC0 spectral envelopes, fixed-frequency skin peaks, legato portamento ([details](music-erhu.md)) | `attack` 0.045 s, `release` 0.16 s, `brightness` 0.62, `glide` 0.09 s, `noise` 0.1, `vibratoDepth` 32 cents, `vibratoRate` 4.4 Hz, `vibratoDelay` 0.22 s   | GPT 6.1 Sol xhigh; Freesound CC0, Hybridkin, irzirgpznj, tarane468                                                       |
| `fiddle`           | 55-96  | brighter, rougher, little vibrato                                                                | `attack` 0.018 s, `release` 0.12 s, `brightness` 0.95, `glide` 0 cents, `noise` 0.095, `vibratoDepth` 5 cents, `vibratoRate` 5 Hz, `vibratoDelay` 0.3 s    | GPT 6.1 Sol xhigh                                                                                                        |
| `flute`            | 60-96  | few harmonics, breath noise, chiff, vibrato                                                      | `attack` 0.045 s, `release` 0.16 s, `brightness` 0.22, `breath` 0.12, `chiff` 0.18, `vibratoDepth` 9 cents, `vibratoRate` 5 Hz                             | GPT 6 Astra xhigh                                                                                                        |
| `dizi`             | 67-96  | flute with membrane buzz                                                                         | `attack` 0.02 s, `release` 0.1 s, `brightness` 0.65, `breath` 0.16, `buzz` 0.75, `vibratoDepth` 8 cents, `vibratoRate` 5.5 Hz                              | GPT 6 Astra xhigh                                                                                                        |
| `shakuhachi`       | 55-84  | dark, very breathy                                                                               | `attack` 0.14 s, `release` 0.3 s, `brightness` 0.18, `breath` 0.7, `vibratoDepth` 18 cents, `vibratoRate` 3.2 Hz, `vibratoDelay` 0.35 s                    | GPT 6 Astra xhigh                                                                                                        |
| `quena`            | 55-88  | woody, breathy                                                                                   | `attack` 0.055 s, `release` 0.18 s, `brightness` 0.55, `breath` 0.35, `vibratoDepth` 12 cents, `vibratoRate` 4.5 Hz, `vibratoDelay` 0.2 s                  | GPT 6 Astra xhigh                                                                                                        |
| `ney`              | 55-84  | soft, hollow, breathy                                                                            | `attack` 0.1 s, `release` 0.28 s, `brightness` 0.22, `breath` 0.6, `vibratoDepth` 16 cents, `vibratoRate` 3.7 Hz, `vibratoDelay` 0.25 s                    | GPT 6 Astra xhigh                                                                                                        |
| `clarinet`         | 50-94  | odd-heavy reed table, clarion evens                                                              | `attack` 0.045 s, `release` 0.12 s, `brightness` 0.48, `tone` 0.65, `breath` 0.025, `vibratoDepth` 3 cents, `vibratoRate` 5.2 Hz                           | GPT 6.1 Sol xhigh                                                                                                        |
| `saxophone`        | 44-81  | reed table through formants, breath                                                              | `attack` 0.035 s, `release` 0.14 s, `brightness` 0.65, `body` 0.65, `breath` 0.08, `vibratoDepth` 14 cents, `vibratoRate` 5.4 Hz                           | GPT 6.1 Sol xhigh                                                                                                        |
| `harmonica`        | 60-96  | detuned free-reed pair, hand cavity                                                              | `attack` 0.018 s, `release` 0.1 s, `brightness` 0.7, `tone` 0.6, `body` 0.55, `detune` 5 cents, `breath` 0.025                                             | GPT 6.1 Sol xhigh                                                                                                        |
| `trumpet`          | 54-86  | lip buzz brightening with the envelope, scoop                                                    | `attack` 0.09 s, `release` 0.16 s, `brightness` 0.86, `bend` 28 cents, `vibratoDepth` 9 cents, `vibratoRate` 5.3 Hz, `cutoff` 180 Hz                       | GPT 6 Astra xhigh                                                                                                        |
| `brassSection`     | 40-84  | detuned players, staggered onsets                                                                | `attack` 0.16 s, `release` 0.25 s, `brightness` 0.8, `spread` 0.018 s, `detune` 5 cents, `voices` 3, `cutoff` 100 Hz                                       | GPT 6 Astra xhigh                                                                                                        |
| `frenchHorn`       | 34-77  | dark buzz behind the bell                                                                        | `attack` 0.14 s, `release` 0.23 s, `brightness` 0.65, `cutoff` 1900 Hz, `vibratoDepth` 6 cents, `vibratoRate` 4.8 Hz                                       | GPT 6 Astra xhigh                                                                                                        |
| `accordion`        | 41-93  | three musette reed ranks, bellows swell                                                          | `attack` 0.015 s, `release` 0.15 s, `detune` 8 cents, `brightness` 0.7, `tone` 1900 Hz, `swell` 0.3 s, `level` 0.48                                        | GPT 6 Astra xhigh                                                                                                        |
| `bandoneon`        | 36-91  | darker, dryer reed ranks                                                                         | `attack` 0.02 s, `release` 0.12 s, `detune` 0.7 cents, `brightness` 0.35, `tone` 1100 Hz, `swell` 0.4 s, `level` 0.5                                       | GPT 6 Astra xhigh                                                                                                        |
| `bagpipe`          | 67-81  | nasal chanter over bass and tenor drones                                                         | `brightness` 0.85, `tone` 2400 Hz, `resonance` 0.5, `drone` 0.35, `pitch` 57, `release` 0.12 s, `level` 0.29                                               | GPT 6 Astra xhigh                                                                                                        |
| `sawLead`          | 36-96  | PolyBLEP saw, resonant filter envelope                                                           | `cutoff` 2600 Hz, `resonance` 0.8, `decay` 0.22 s, `attack` 0.008 s, `release` 0.14 s, `vibratoDepth` 5 cents, `vibratoRate` 5 Hz                          | GPT 6 Astra high                                                                                                         |
| `supersaw`         | 36-96  | seven detuned saws                                                                               | `voices` 7, `detune` 18 cents, `cutoff` 6500 Hz, `body` 45 Hz, `attack` 0.025 s, `release` 0.25 s, `level` 0.85                                            | GPT 6 Astra high                                                                                                         |
| `sub808`           | 24-60  | sine with pitch glide and saturation                                                             | `glide` 12, `glideTime` 0.035 s, `decay` 3.5 s, `drive` 0.35, `attack` 0.003 s, `release` 0.12 s, `level` 0.75                                             | GPT 6 Astra high                                                                                                         |
| `fmBass`           | 24-60  | two-operator FM, index envelope                                                                  | `ratio` 2, `index` 2.2, `damping` 0.12 s, `decay` 2.2 s, `attack` 0.003 s, `release` 0.12 s, `level` 0.72                                                  | GPT 6 Astra high                                                                                                         |
| `choir`            | 48-84  | glottal saws through “ah” formants                                                               | `attack` 0.22 s, `release` 0.45 s, `detune` 6 cents, `vibratoDepth` 7 cents, `vibratoRate` 5.2 Hz, `breath` 0.025, `tone` 1                                | GPT 6 Astra high                                                                                                         |
| `clap`             | drum   | noise bursts and room tail                                                                       | `tone` 1250 Hz, `spread` 0.01 s, `decay` 0.24 s, `body` 0.4, `resonance` 0.8, `stroke` 3, `level` 1.2                                                      | GPT 6 Astra high                                                                                                         |
| `shaker`           | drum   | swelling high noise                                                                              | `tone` 6500 Hz, `attack` 0.025 s, `decay` 0.16 s, `resonance` 0.8, `level` 0.85                                                                            | GPT 6 Astra high                                                                                                         |
| `tambourine`       | drum   | jingle resonances, rattle re-hits                                                                | `tone` 4300 Hz, `spread` 0.014 s, `decay` 0.75 s, `resonance` 8, `stroke` 3, `noise` 0.3, `level` 1.2                                                      | GPT 6 Astra high                                                                                                         |
| `toms`             | drum   | falling membrane sine, stick tap                                                                 | `pitch` 110 Hz, `bend` 0.25, `decay` 0.75 s, `body` 0.22, `noise` 0.15, `attack` 0.002 s, `level` 0.8                                                      | GPT 6 Astra high                                                                                                         |
| `crash`            | drum   | noise wash and metallic cluster                                                                  | `tone` 210 Hz, `decay` 2 s, `attack` 0.012 s, `brightness` 0.65, `noise` 0.8, `harmonics` 6, `level` 0.8                                                   | GPT 6 Astra high                                                                                                         |
| `ride`             | drum   | inharmonic ping over shimmer                                                                     | `tone` 1800 Hz, `decay` 1.5 s, `body` 0.65, `noise` 0.22, `stroke` 0.3, `brightness` 0.5, `level` 0.65                                                     | GPT 6 Astra high                                                                                                         |
| `cowbell`          | drum   | two square tones through a band-pass                                                             | `tone` 540 Hz, `ratio` 1.4815, `decay` 0.3 s, `harmonics` 5, `resonance` 0.7, `level` 0.9                                                                  | GPT 6 Astra high                                                                                                         |
| `woodblock`        | drum   | damped hollow resonance                                                                          | `tone` 1400 Hz, `decay` 0.12 s, `body` 0.35, `ratio` 1.47, `noise` 0.08, `level` 0.8                                                                       | GPT 6 Astra high                                                                                                         |
| `triangle`         | drum   | long inharmonic ring                                                                             | `tone` 3000 Hz, `decay` 2.8 s, `body` 0.35, `ratio` 1.47, `stroke` 0.15, `level` 0.8                                                                       | GPT 6 Astra high                                                                                                         |
| `congas`           | drum   | membrane modes; pitch class: open, slap, muted                                                   | `pitch` 180 Hz, `decay` 1.1 s, `brightness` 0.55, `noise` 0.3, `body` 0.4, `attack` 0.0015 s, `release` 0.035 s                                            | GPT 6.1 Sol xhigh                                                                                                        |
| `bongos`           | drum   | membrane modes; pitch class: high or low drum                                                    | `pitch` 330 Hz, `decay` 0.7 s, `brightness` 0.65, `noise` 0.2, `body` 0.3, `attack` 0.001 s, `release` 0.025 s                                             | GPT 6.1 Sol xhigh                                                                                                        |
| `djembe`           | drum   | membrane modes; pitch class: bass, tone, slap                                                    | `pitch` 170 Hz, `decay` 1.3 s, `brightness` 0.6, `noise` 0.4, `body` 0.65, `attack` 0.002 s, `release` 0.04 s                                              | GPT 6.1 Sol xhigh                                                                                                        |
| `cajon`            | drum   | panel modes, snare wires; pitch class: bass or slap                                              | `pitch` 90 Hz, `decay` 0.9 s, `brightness` 0.55, `buzz` 0.6, `body` 0.65, `attack` 0.0015 s, `release` 0.03 s                                              | GPT 6.1 Sol xhigh                                                                                                        |
| `tabla`            | drum   | syahi harmonic modes, bayan pitch bend; pitch class: stroke                                      | `pitch` 260 Hz, `decay` 1.4 s, `brightness` 0.5, `noise` 0.2, `bend` 420 cents, `attack` 0.0015 s, `release` 0.04 s                                        | GPT 6.1 Sol xhigh                                                                                                        |
| `taiko`            | drum   | deep membrane boom, skin slap                                                                    | `pitch` 65 Hz, `decay` 3.8 s, `brightness` 0.35, `noise` 0.25, `body` 0.2, `level` 0.85, `release` 0.12 s                                                  | GPT 6 Astra xhigh                                                                                                        |
| `timpani`          | 40-60  | near-harmonic kettledrum modes on the note                                                       | `attack` 0.004 s, `decay` 4.8 s, `release` 0.15 s, `brightness` 0.4, `body` 0.12, `noise` 0.1, `level` 0.85                                                | GPT 6 Astra xhigh                                                                                                        |
| `gong`             | drum   | inharmonic modes whose highs bloom                                                               | `pitch` 85 Hz, `decay` 8 s, `attack` 0.4 s, `brightness` 0.65, `noise` 0.12, `level` 0.85, `release` 0.4 s                                                 | GPT 6 Astra xhigh                                                                                                        |
| `steelpan`         | 60-89  | fundamental, octave and twelfth                                                                  | `attack` 0.003 s, `decay` 3 s, `release` 0.12 s, `brightness` 0.7, `body` 0.16, `noise` 0.08, `level` 0.85                                                 | GPT 6 Astra xhigh                                                                                                        |

Nobody listens while the tests run, so every voice passes the same objective checks
(`tests/instruments/family.ts`, one `<family>.test.ts` per file): defaults inside their
ranges; a deterministic render; in tune within ±10 cents (normalized square difference
function) at the low, low-middle, middle and high notes of its range, unless it is a
drum; at velocity 1 a peak in (0.2, 1] and an RMS of the first half second in
(0.04, 0.5) (drums: the first 0.2 s, (0.02, 0.5)); |mean| below 0.01; a first sample
below 0.02, a silent last sample and the last 2 ms below −30 dB; plucked and struck
voices decay (RMS at 1.0-1.2 s below 0.7 × RMS at 0.05-0.25 s), held voices sustain
(above 0.5 × RMS at 0.3-0.5 s) and drums die away within 10 s; and the render time per
second of note stays within the family's budget (20-40 ms), so the sample still renders
in well under 3 s.

### Realism

Some presets are resynthesized from analysed recordings instead of modelled by hand
(`src/synth/instruments/spectral.ts`, export `SPECTRAL`; engine in
`src/synth/spectral/`). No audio ships: only a compact model per instrument,
`packages/music-core/models/<preset>.bin`, derived from public-domain or unrestricted
recordings (the University of Iowa Musical Instrument Samples; never CC-BY).

**Measure.** `tools/analyze/score.ts <preset> <instrument>` renders every note of a
reference corpus (`tools/analyze/audio.ts`) at its pitch and dynamic and reports the
loudness-weighted log-mel distance (dB) and MFCC distance to the recording over the first
3 s. Lower is closer; two copies of the same recording score 0.3-4 dB.
The recordings stay outside the repository, in `GLADOFFICE_SAMPLES` (default: `samples/`
beside the checkout); every `samples/...` folder in the music specs is relative to it.

**Analysis** (`tools/analyze/analyze.ts`, helpers `spectral-partials.ts` and
`spectral-noise.ts`), per corpus note and dynamic:

- a zero-phase highpass below the fundamental (subsonic drift), the attack where the 1 ms
  level first rises 10 dB within 25 dB of its peak, levels normalised so the first half
  second has an RMS of 0.1;
- the partials: peaks of a long FFT at least 10 dB above their surroundings, f0 and
  inharmonicity B by weighted least squares of (f_k / k)² = f0² + f0² B k², each partial's
  deviation from that series, and the first partial's offset from equal temperament (a
  piano's stretch);
- each partial's complex amplitude by demodulation at its frequency (along the tracked
  pitch when a held note has vibrato) through a sinc³ lowpass that nulls the neighbouring
  partials but is never wider than 150 Hz, sampled as a power mean on the grid 0, 2, 5,
  10, 20, 35, 60, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000 ms (points
  inside the lowpass's smear extrapolated from the slope after it, points past the
  recording continued from its last two seconds); beating as the strongest 0.3-12 Hz
  modulation of the level around that envelope (rate, ± dB, phase);
- held instruments (`--kind sustained`): the partials locked to exact harmonics (B 0, a
  peak more than 30 cents off its harmonic is noise), the series fitted on the loudest
  1.5 s (a slow bow swell or a previous note's tail can open a recording), vibrato rate
  and depth, the grid point the note holds at, and the release on its own grid
  (0-1000 ms); the attack is where the level first rises 10 dB within 5 ms, or for a
  swell first comes within 25 dB of its peak;
- the noise residual: the recording minus the demodulated partials, as 20 band levels
  (100 Hz-16 kHz, log-spaced at least 250 Hz apart) from a 512-point Hann STFT, the
  median of the second half (room, hiss) subtracted;
- partials that never come within 55 dB of the note's loudest are dropped.

**Model format** (`format.ts`, little-endian, version 5): the grid, release grid and band
centres once, then per note its MIDI pitch, velocity (pp 0.3, mf 0.6, ff 1), tuning, B,
sustain point and vibrato; per partial its harmonic number, deviation (0.5 cents), beat
(depth, then rate and phase only when it beats) and envelope; per band its envelope. An
envelope is a count, its first level as a byte (0.5 dB) and whole-dB steps as signed
nibbles (a larger step escapes to a byte), up to its last point above the note's floor (70
dB under its loudest partial for partials, 55 dB for noise). Decoding checks the magic,
version and length.

**Runtime** (`voice.ts`, `noise.ts`, DOM-free and deterministic): the two analysed pitches
around the note in the two dynamics around its velocity (shifted by `brightness`; below
pp the timbre stays pp, the caller scales the level) are blended in dB per partial and
grid point. Partials are rotation-recurrence sines whose level moves in exponential
segments between breakpoints (one power per segment), times a rotating beat, rendered two
at a time per pass; their frequencies are k·f·√(1 + B k²)·deviation, scaled so the
power-weighted first eight partials sit at the note's pitch (`stretch` 0-1 restores the
recorded instrument's own stretch). Noise is shaped by overlap-add: per 256-sample hop a
random-phase spectrum at the band levels (phases from a xorshift seeded by the event's
`rng`), two frames per inverse FFT, √Hann windows. Releasing the key follows the release
grid of a held instrument, or damps a decaying one (T60 = `release`, longer in the bass
and above MIDI 88, shorter for high partials); `decay` stretches the envelope after 60 ms;
a held instrument adds a player's vibrato (`vibrato` cents at `vibratoRate`, fading in
after `vibratoDelay`, its depth breathing slowly; the analysed vibrato when the preset has
no such parameter), one frequency update per 64 samples; its partials are exact harmonics, so one rotation
and the Chebyshev recurrence sin((k+1)ψ) = 2 cos ψ sin(kψ) − sin((k−1)ψ) make them all
(a third of the cost). Partials and bands below the floors are not rendered.
`sectionVoice` plays a section from several models (by the note's range): a third of its
`players` rendered, each detuned within ±`spread` cents, entering up to `timing` late,
with its own vibrato, noise and phases, the rest copies of those through slowly swinging
8-30 ms delays.

**Loading.** Data files (spectral models, body responses) live in
`packages/music-core/models/`, are hashed static assets fetched on demand and never sit
in a JS chunk. A voice lists its files in `Voice.data` (a spectral preset:
`['<name>.bin']`). `setDataSource(load)` says where bytes come from, `loadDataFor(doc)`
loads the files of every preset a score uses (once each), `dataOf(file)` hands a voice
the bytes and `modelOf(name)` the decoded spectral model; rendering a voice whose file
is not loaded throws `data file "<file>" is not loaded`. The editor's render Worker
(`@gladoffice/music-core/data`) awaits `loadDataFor(doc)` before each update, with URLs
from Vite's `import.meta.glob` over `models/*`; Node tools, scripts and tests call
`loadDataFromDisk()` (`src/synth/data-disk.ts`).

**Adding an instrument.** Build its corpus (`tools/analyze/corpus.ts`), then from
`packages/music-core` run
`bun tools/analyze/analyze.ts <instrument> [--kind sustained] [--every 6] [--model <preset>]`,
which writes `models/<preset>.bin` and prints each note's partial count and the size
(keep an instrument under about 50 KB: fewer analysed notes with `--every`); add
`<preset>: spectralVoice('<preset>', { group, author, source, range, params })` to
`SPECTRAL`, then `bun tools/analyze/score.ts <preset> <instrument> --label after` and
compare with the preset it replaces. Held instruments (bowed, winds) take
`--kind sustained`: the note holds at its analysed sustain level, with the preset's
vibrato on top, and ends with the recorded release.

**Piano** (`piano`, keys, MIDI 21-108; `brightness` 0.5, `decay` 1, `release` 0.3 s,
`stretch` 0; by Claude Opus 5.5 from the Iowa Steinway & Sons model B): all 87 corpus
notes analysed (every third semitone, pp/mf/ff), 48 KB. Scores against the corpus
(envelope dB / MFCC):

| Voice                                | All        | pp         | mf         | ff         | Worst note       |
| ------------------------------------ | ---------- | ---------- | ---------- | ---------- | ---------------- |
| `piano` (spectral)                   | 1.77 / 7.3 | 1.50 / 6.2 | 1.64 / 6.8 | 2.17 / 8.8 | ff C8 4.5 / 14.5 |
| `epiano` (FM)                        | 7.16 / 35  | 5.71 / 29  | 7.20 / 36  | 8.53 / 41  | mf A7 15.2 / 80  |
| earlier physical-model piano (trial) | 8.71 / 43  | 8.01 / 40  | 8.83 / 45  | 9.27 / 46  | ff F#6 13.3 / 67 |

Pitches between the analysed ones are interpolated; analysing every sixth semitone instead
(25 KB) and scoring the left-out ones measures that: 3.7 dB / 17 on held-out notes (1.8 /
7.3 on analysed ones; piano spectra vary from key to key), so every third semitone is
kept. A modal/commuted variant (each partial a two-stage exponential decay, initial levels
from a fitted hammer spectrum times one shared soundboard response) measured 3.98 dB /
18.1 and was not kept. Render cost (best of five, a loaded machine): about 20 ms per
note-second in the middle, 30 in the low bass, 6 in the treble.

**Bowed strings** (`violin`, `viola`, `cello`, `doubleBass`, `fiddle`, `stringSection`;
bowed; by Claude Opus 5.5 from the Iowa arco notes: violin (Josue Jean-Francois,
pre-2012), viola (Charletta Taylor, 1996), cello (2012, a 1923 Charles Quenoil cello) and
double bass (Wurlitzer upright, 2001), all anechoic): held models of every corpus note,
37, 29, 43 and 43 KB. Parameters: `brightness` 0.5, `release` 0.4 s, `vibrato` (violin
12, viola 11, cello 10, bass 8 cents), `vibratoRate` 5.5 Hz, `vibratoDelay` 0.2 s; the
recordings carry little vibrato, so it is the player's, on top of the analysed bow
attack, sustain and release, and the notes sit in equal temperament (Iowa's old takes
are often 25-50 cents off). `fiddle` is the violin model with `brightness` 0.85 and 4
cents of vibrato; `stringSection` is six players of the double bass, cello, viola or
violin model by range (`players` 6, `spread` 6 cents, `timing` 0.025 s). Scores (dB /
MFCC, the previous preset first; viola and double bass against the previous violin and
cello): violin 5.20 / 22.7 → 3.16 / 11.7, viola 11.29 / 57.7 → 4.29 / 15.2, cello
6.55 / 25.8 → 3.11 / 11.7, double bass 7.72 / 30.8 → 4.01 / 14.4, fiddle (against the
violin recordings) 6.51 / 30.1 → 4.50 / 18.0. Without vibrato the
violin scores 3.10 / 11.5: the vibrato costs 0.05 dB.

### Incremental rendering

`MusicRenderer` (in `music-core`, used by the editor's Worker) keeps rendered segments
per track × bar, keyed by their content (instrument, events relative to the bar, tempo,
seed). An update renders only new segments, applies the difference to the dry mix and
adds the reverb of the changed part of the send (the reverb is linear; the difference's
response is cut 1.5 × the decay after it ends, below −90 dB), then runs the master over
the changed span only. With the compressor on, the master continues the detector from
its stored state before the span and goes on past the span's end until the detector's
state equals the stored one (it then stays equal, so the rest of the output is
unchanged), or to the end. A change of tempo, length or reverb rebuilds the mix from the
cached segments; a change of a master setting runs the master over the whole piece.

### Metronome and count-in

Owner, 2026-10-25: a click to play along with, and bars of clicks before playback
starts. Clicks are made at render time from the arrangement (`packages/music-core/src/metronome.ts`),
never stored as notes. The settings (on or off, count-in bars, level) are **editor
preferences**, not part of the document: they are about practising, not about the
piece, they never change the file or its schema, and a shared score does not click for
someone who did not ask. Exports never include clicks unless the user asks for them.

- **Where the clicks fall.** One click per beat of each bar's own time signature: the
  lower number's note, or the dotted quarter in 6/8, 9/8 and 12/8 (`clickBeats`). Beat 1
  is accented. A section's first bar that is shorter than its time signature is a pickup:
  its clicks count back from its end, so they fall on the beats they belong to, and none
  is accented. Every click's time comes from the arrangement's tempo map, so clicks
  follow tempo changes, ramps, mid-bar tempos and fermatas.
- **Count-in.** `countIn` 1 or 2 bars (0 default) of clicks before beat 0, in the first
  bar's time signature (its full length, also before a pickup) at the tempo at beat 0,
  each bar's first click accented. `metronomeClicks(arrangement, {countIn})` returns
  `{clicks, countInSeconds}`: each click's `seconds` and `beat` (negative in the count-in),
  `accent` and `countIn`.
- **Sound.** A click is 60 ms of a decaying sine (1760 Hz, peak 0.5 accented; 1320 Hz,
  0.32 otherwise; 2 ms attack), centred, times `gainDb` (default 0). Deterministic.
- **Rendering.** `renderMetronome(doc, {countIn?, gainDb?, sampleRate?})` returns the
  clicks alone as a stereo buffer whose first sample is the count-in's start, for the
  player to mix under the score and to start `countInSeconds` early. `renderScore(doc,
{metronome: {countIn?, gainDb?}})` mixes them into the score after the master (the
  compressor and limiter never act on them) and, from the piece's start, puts the
  count-in before it; this is for an export the user asked to include the click in.
  Without `metronome` a render is exactly as before.

## Interchange

Other formats come in through File › Import and go out through File › Export, besides
the `.gladmusic` file. Importers and exporters live in `packages/music-core/src/interchange/`
(DOM-free, so the CLI and batch scripts use them too); compressed audio in
`apps/music/src/audio-encode.ts`. Every importer and exporter returns a **report**
(`InterchangeNote[]`: `{kind: 'dropped' | 'approximated', part?, measure?, what}`) of
everything it could not carry over exactly, by part and measure, so a converted piece
shows where it deviates. Exporters write auto tracks out as notes (the arranger's events).

| Function                                                 | Formats                     |
| -------------------------------------------------------- | --------------------------- |
| `importMusicXml(text or bytes, {title?, defaultMix?})`   | `.musicxml`, `.xml`, `.mxl` |
| `exportMusicXml(doc) → {text, report}`                   | `.musicxml`                 |
| `importMidi(bytes, {title?, defaultMix?})`               | `.mid`, `.midi`             |
| `exportMidi(doc) → {bytes, report}`                      | `.mid`, `.midi`             |
| `importAbc(text or bytes, {title?, defaultMix?, tune?})` | `.abc`                      |
| `exportAbc(doc) → {text, report}`                        | `.abc`                      |
| `encodeAudio(rendered, 'mp3' or 'ogg')`                  | `.mp3`, `.ogg` (Opus)       |
| `encodeAudio(rendered, 'flac')`                          | `.flac` (24-bit, lossless)  |
| `encodeAudio(rendered, 'm4a')`                           | `.m4a` (AAC-LC), app only   |
| `exportScore(doc, format, { accompaniment })`            | `.pdf`, `.svg`, `.png`      |

Every File › Export item puts "Exporting MP3…" (the format's menu name: MusicXML, MIDI,
ABC, WAV, MP3, Ogg, M4A, FLAC, PDF, SVG, PNG) in the status line at once and lets it
paint before the score is rendered, encoded or laid out (shell.md, Long actions give
immediate, visible progress). It stays until the file is handed to the shell, then
clears; a failure replaces it with the usual "Could not export this song" message. An
audio export names its steps: while the render Worker still renders the song, the status
adds the share it has rendered exactly ("Exporting MP3… 40%", the percentage in the UI
language's number format, updated as chunks arrive); a compressed format then says
"Encoding FLAC…" (`exportEncoding`) until the file is handed over, with the share encoded
where the encoder counts it (Ogg, M4A and FLAC encode in chunks and add "40%"; the MP3
encoder is one call and shows the step alone). A song already rendered goes straight to
that step. While an export runs, a **Cancel** button (`cancel`) sits beside the status: it
stops the export at once, writes no file, hands nothing to the shell and clears the
status; it shows no error. Cancel terminates the encoder Worker and stops waiting for the
render (the render itself is the player's and stays for playback). A score export (PDF,
SVG, PNG) counts the systems it draws: the status adds the share drawn ("Exporting PDF…
40%", the last share kept for writing the file), and the export gives the main thread
back between systems (a frame at most every 50 ms), so the percentage paints and Cancel
is heard; Cancel stops it before the next system and anything still finishing (the font,
the PDF writer) is dropped when it ends. A second export chosen
while one runs joins it: it starts nothing, and the status turns to "Still exporting
MP3…" (`exportStill`) with the same progress until the running export ends. The status
line's message sits in a live region (`role="status"`) that is there before its first
message. An export stops with its tab, so while one runs the editor reports it to
the shell (`EditorContext.onBusy`: "The MP3 export is still running. Closing the tab
stops it, and no file is saved.", `closeStopsExport`), and closing the tab asks first
(shell.md, Long actions › Closing never cancels silently); Cancel keeps the tab and the
export. Acceptance (unit, `apps/music/tests/import-export.test.ts`):
`music export shows its status before the render and clears it after`,
`music export failure replaces the busy status with the failure`,
`music export tells the shell closing would stop it, until it ends`,
`music audio export shows the render's progress and then the encoding step`,
`a second music export joins the running one and says so`,
`a music export shows its percentage and Cancel stops it without writing`,
`Cancel during a music encode terminates the encoder and writes nothing`,
`the music status live region is there before its first message`,
`a music score export shows its percentage and Cancel stops it without writing`; (unit,
`apps/music/tests/score-export.test.ts`)
`music score export reports the share of systems drawn and stops when cancelled`; (unit,
`apps/music/tests/player-progressive.test.ts`)
`music player reports the share of the song rendered exactly while an export waits`,
`music player stops waiting for an export's render when it is cancelled`; (E2E,
`e2e/web/long-actions-cancel.spec.ts`) `a music export shows a percentage and Cancel
stops it without a download`; (E2E, `e2e/web/music-long-actions.spec.ts`) `a music score
export shows a percentage and Cancel stops it without a download`.

### Classical and public-domain imports

Owner policy (2026-10-24), binding on every agent and contributor:

- **Notes come only from programmatic conversion** of a machine-readable score (the
  MusicXML and MIDI importers here, or OMR of public-domain scans with automated
  checks). No AI arranging, no AI writing from memory, no AI "corrections": an AI may
  only run tools, check, and report differences. Importers apply documented mechanical
  rules and report every deviation; they never invent or fix notes.
- **Sources:** CC0 or public domain only: OpenScore, Mutopia entries marked Public
  Domain, or OMR of public-domain scans such as IMSLP. Never CC-BY or CC-BY-SA, not
  even with credit.
- **Which pieces** (owner decision, 2026-10-24): the composer died at least 70 years
  ago and the work was first published at least 95 years ago, that is in 1930 or
  earlier as of 2026. Both facts, with their evidence, are recorded per piece; the date
  a work was written does not replace its publication date. A traditional tune is taken
  from a print of 1930 or earlier, and a named arranger of that print also died at
  least 70 years ago. A piece with no source that passes both rules is reported as
  "no safe source", never transcribed by ear or from memory.
- **Piano versions** (owner decision, 2026-10-25): an orchestral or operatic piece
  whose full-score OMR is too error-prone may use a public-domain piano version instead:
  the composer's own arrangement, or one published in the composer's time (1930 or
  earlier, arranger dead at least 70 years). It is named "piano version (<arranger,
  edition, year>)" in its title and `meta.source`, passes the same checks, and its
  notes still come only from programmatic conversion or OMR.
- **Every imported piece** carries its source in `meta.source`: `url`, `edition`,
  `license` (`'CC0'` or `'public-domain'`) and `deviations`, the importer's report
  (`{kind, part?, measure?, what, explained?}`); `explained` is filled in by a
  person who has checked that deviation, or by the harmless-deviation rule below.
- **A piece restored from several sources** (2026-10-24, Pachelbel's Canon) names the
  edition most of its notes come from in `url`, `edition` and `license`, and every
  other source in `others` (`[{url, edition?, license}]`, CC0 or public domain each,
  including a manuscript used only to check readings). `record` is the URL of the
  machine-readable repair record: every changed bar with the source, part and bar its
  notes were copied from, the readings that confirm it, and every remaining difference
  from the other sources. Its `deviations` hold, besides the importers' reports, kind
  `repaired` (notes copied from another of its sources or from another part) and kind
  `differs` (a remaining difference from another source, kept as the main source or
  the repair prints it); `measure` is then the piece's own bar number, and `what`
  names the source's bar where it differs. Each needs `explained` like any deviation.
  `others`, `record` and these two kinds are schema 3.
- **Correcting an OMR misreading** (owner decision, 2026-10-24) is the one exception to
  "never fix notes": a note, rest or mark that OMR read wrongly may be set to what the
  same public-domain print shows, only when the print is unambiguous and two
  independent readings of the same crop agree: the agent's own and a separate Codex
  `gpt-6.1-sol` xhigh reading made with no access to the first or to the OMR result.
  Each correction is a deviation of kind `corrected` (schema 3) whose `what` gives
  the crop's path, the OMR's text before and the print's after, and whose `explained`
  gives both readings and "owner decision 2026-10-24". A spot where the readings
  disagree, or the print is unclear, stays as imported and goes to the owner, who
  settles it by reading the crops (as for three spots of the Canon, 2026-10-24). The
  correction only restores the print: arranging, writing from memory and choosing
  between editions stay forbidden.
- **Owner overrides** (owner decision, 2026-11-10). Apart from an OMR misreading, only
  the owner changes what an encoding writes, one spot at a time and after reading the
  print: notes written with the wrong instrument play on the print's instrument, and a
  note the print does not have is dropped. An agent never makes such a change on its
  own; it reports the spot, with the print's page, as a "Decide:" item in `TODO.md`.
  Each override is a deviation of kind `corrected` (schema 3) in `meta.source.deviations`,
  and so in a ready encoding's recorded list too, whose `what` names the bars, what
  the encoding writes, what now plays and the print (edition and page), and whose
  `explained` begins `owner override, owner decision <date>:` followed by the decision.
  A track left with no notes is removed, and its rename leaves the record's
  `presentation` list. An owner override is not an AI correction (below). First used
  for the percussion of Beethoven 9/IV, Carmen's Habanera, Danse macabre, Jupiter and
  the William Tell overture (2026-11-10).
- **Harmless deviations are explained by rule** (owner-delegated rule, 2026-10-24: the
  owner delegated the decision to the coordinator, who decided yes). A deviation whose
  kind cannot change any sounding pitch, onset or duration may be marked explained
  automatically. Only the kinds on this allowlist qualify, matched on the report's
  `what` (a leading `[measure …]` label aside); `explainHarmless(report)` in
  `packages/music-core/src/interchange/report.ts` holds the same list and sets
  `explained` to `harmless by rule: <reason> (owner-delegated rule, 2026-10-24)`:
  - `note velocity clamped to 0–1`: a velocity limited to the range;
  - `underfull voice padded with rests`, `voice gap filled with rests`: rests that pad
    an underfull voice or fill a gap between its notes;
  - `transposing instrument converted to sounding MIDI pitches`: written pitches of a
    transposing instrument stored at the pitch they sound;
  - `fingering`: fingering numbers, which are not kept (lyrics were on this list until
    2026-10-25, when the importer began to keep them);
  - `MIDI meta event 0x… is not represented` for the meta events with no sound: text,
    copyright, track and instrument names, lyrics, markers, cue points and the other
    text types (0x01–0x0F), channel prefix (0x20), port (0x21) and sequencer-specific
    data (0x7F);
  - `sound dynamics N disagrees with <dynamic>`: a playback hint that only differs from
    the written dynamic it stands with (one that agrees is not reported);
  - `direction moved to nearest following voice event`: the placement of dynamics,
    hairpins, words, rehearsal marks and octave lines (a moved pedal mark, technique
    mark or ornament accidental is reported as `pedal mark moved …`, `technique mark
moved …` or `ornament accidental moved …` and is not on the list).

  Every other kind still needs a person, or the same-print double-reading rule for an
  OMR misreading (Correcting an OMR misreading, above). A test (`music import explains only harmless
deviations by rule`) imports, for every kind on the list, a source that produces it
  and the same source without the feature behind it, and checks that both play the same
  pitches at the same onsets for the same durations; a kind added to the list without
  such a pair fails it.

- **A piece ships only with zero unexplained deviations**, except the two ready-encoding
  batches the owner explicitly ordered into the library on 2026-10-26 before listening
  (144 from `top200`, 87 from `top500`; music-library.md, Classical pieces). These keep
  every existing conversion deviation and score-check issue in their source records,
  with review pending; they receive no AI note corrections. This exception does not
  cover the three pending OMR pieces or any deferred piece. OMR imports also need a
  page-by-page comparison of our rendering against the scan.
- Hand-written fixtures are for unit tests of single format features only, never
  library content.

#### LilyPond sources

Mutopia pieces are LilyPond sources. They are converted through LilyPond's own
interpretation of the source, not through its quantised MIDI: this path replaces the
MIDI path for Mutopia pieces. LilyPond is an external GPL program that we only run
(2.24); nothing of it is bundled.

- **Recorder** (`packages/music-core/tools/lilypond/events.ly`, Apache-2.0, our own code): passed
  with `-dinclude-settings`, the source is never edited. It adds Scheme performers to the
  MIDI contexts (Voice, DrumVoice, CueVoice, Dynamics, and Score for timing), so it
  records exactly the music of each score LilyPond turns into MIDI, and a score with
  only `\layout` records nothing. One tab-separated line per event, with exact rational
  moments (main and grace part, in whole notes) and the Staff and Voice context at the
  event time (after `\change Staff`): notes (pitch, sounding MIDI key, written duration,
  scale factor), rests, multi-measure rests, drum notes (General MIDI key through the
  drum pitch table), timing changes (bar number, measure length, time signature,
  measure position, so pickups and cadenzas are exact), keys, tempo (LilyPond's own
  tempo and `\tempo` marks), dynamics, hairpins, slurs, ties, sustain/sostenuto/una
  corda pedals, arpeggios, articulations, text scripts, trill spans, tuplet spans,
  staff and group names, MIDI instrument and `instrumentTransposition`. Overrides do
  not reach MIDI contexts, so the recorder redefines `\acciaccatura`, `\appoggiatura`
  and `\slashedGrace` to also set a context property naming the grace kind. It also
  records each staff's first clef, and keeps `\articulate` (articulate.ly) from
  rewriting the music: that function shortens staccato notes into scaled notes and
  rests and writes out trills for playback, so the recorder replaces it, whenever a
  source defines it, with one that returns its music unchanged.
- **Converter** (`tools/lilypond/events-to-musicxml.ts`, `eventsToMusicXml`): MusicXML 4.0
  partwise. A piano is one part with `<staves>`, clefs and `<staff>` on every note,
  forward and direction: a PianoStaff, or a GrandStaff whose staves have no names of
  their own and play one instrument. Every other Staff is its own part (named by its
  instrumentName, else its group's name and index, else `Staff n`; a drum staff
  `Drums`). Staves without notes (Dynamics, global voices) give their marks to the
  staff above. `divisions` is the least common
  multiple that makes every onset and duration an integer. Measures come from the
  timing records (a short bar is `implicit="yes"`, a pickup number 0; a cadenza
  becomes bars of its meter, reported); notes crossing a bar line split with ties
  (reported). Voices are numbered per part by Voice context and keep their number
  while they play; notes that overlap inside one Voice context take another voice.
  A scaled duration outside a LilyPond tuplet (`c8*7/8`) is not a tuplet: it is
  written as the plain value of its length (a double-dotted 16th), tied values when
  it needs several, and keeps a `time-modification` only when no plain spelling
  exists. Tuplets get one bracket per `normal-notes` of their unit (a long
  `\tuplet 3/2 8 { … }` becomes several), scaled runs such as `c8*2/3 d e` get
  brackets the same way (with `normal-type` when the unit is shorter than the first
  note), and a voice that skips part of a tuplet (spacers, or notes on the other
  staff) gets hidden rests in the tuplet's rhythm up to the end of its unit, so the
  importer sees whole groups. Chords,
  grace notes (`slash="yes"` for acciaccaturas and slashed graces), ties, slurs with
  numbers, articulations, ornaments, fermatas, `<arpeggiate/>` on every chord note,
  unpitched drums with `<instrument>`/`midi-unpitched`, `<transpose>` for transposing
  instruments, keys with mode, and directions (dynamics, wedges, pedals, words, tempo)
  at their exact moment through `<forward>`/`<backup>`, also in the middle of a note.
  `<sound tempo>` takes the tempo map of the LilyPond-rendered MIDI when given (a
  `\midi` block's tempo is not visible elsewhere), else LilyPond's recorded tempo. What
  cannot be carried (glissando, tremolo, una corda, unknown articulations) is reported.
- **CLI** `scripts/lilypond-musicxml.ts` (`--lilypond <bin>`, `--lilypond-root <usr>`,
  `--midi <rendered.mid>`, `--score <n>`, `<input.ly> --out <file.musicxml>`) runs
  LilyPond with the recorder in a temporary directory and writes the MusicXML; the
  MusicXML importer then applies its usual rules.
- **Measured faithfulness** (2026-10-24, the 50 Mutopia pieces of the classical import,
  against the LilyPond MIDI each one was imported from; exact at the MIDI tick): the
  listener path converts 47 (three sources no longer compile with LilyPond 2.24). On
  those 47 (90,794 notes) onset and pitch match for 98.2 % and durations for 93.2 %;
  the MIDI importer 97.0 % / 94.4 %; python-ly 12.7 % / 11.6 % (15 failures). Against
  LilyPond 2.24's own rendering of the same file every onset difference is explained:
  LilyPond plays grace notes before the beat and shortens the preceding note, shortens
  staccato and similar articulations, and plays a key struck in two voices at once a
  single time. The remaining differences against the imported MIDI come from MIDI files
  an older LilyPond rendered and from one piece imported from `\articulate` playback
  (Mozart K. 488 II), whose written durations are now kept. Through the MusicXML
  importer 98.0 % / 93.3 % remain, with 224 reports off the harmless allowlist over
  the 47 pieces: up-bow and down-bow (72, not kept by the model), dynamics and hairpins
  that meet on one event (62), key changes inside a bar (18, from sources whose
  unfolded global voice puts them there), conflicting written keys of transposing
  parts (11), tuplets the model cannot group (13, e.g. five notes under one 2:3) with
  their timing reports (23), 128th values below the grid, and tempo words without a
  following tempo.

### Default import mix

Owner, 2026-10-24: with every imported part centred and dry, the Canon sounded odd. Both
importers (`importMusicXml`, `importMidi`) set each track's `mix` from the parts'
instruments and order, by the rules below (`packages/music-core/src/interchange/import-mix.ts`).
It is **mix only**: notes, instruments and the master are never touched, and
`{defaultMix: false}` keeps the old centred, dry mix with otherwise identical output.
The rules are mechanical and deterministic: the same parts in the same order always get
the same mix.

- **Units.** A unit is one source instrument: a MusicXML part (all its staves) or a MIDI
  track (one source track and channel; the drum tracks of channel 10 are one unit).
- **Families**, from the part name first (English, Italian, German and French names and
  their abbreviations), then the preset:
  - _violin_, _viola_, _cello_, _double bass_: a bowed-string name (Violin, Vln., Violino,
    Viola, Vla., Bratsche, Violoncello, Cello, Vc., Contrabass, Double Bass, Kontrabass,
    Cb.) or the preset `violin`/`fiddle`, `viola`, `cello`, `doubleBass`; an unnamed
    `stringSection` counts as violin;
  - _voice_: the preset `choir`, or a voice name (Voice, Vocal, Soprano, Mezzo, Alto,
    Contralto, Tenor, Baritone, Bass voice, Singer, Choir, Chorus, Canto, Stimme) on a
    part whose preset is not a wind, plucked or bowed one;
  - _keyboard_: the presets `piano`, `epiano`, `organ`, `harpsichord`, `celesta`,
    `accordion`, `bandoneon`, `harp`;
  - _percussion_: a percussion preset (drums, timpani, mallet-free kit pieces);
  - every other unit is _other_.
- **Pan** (−1 left, 1 right, as an audience hears the stage):

  | Ensemble (units that are not percussion)                     | Pan                                                                                            |
  | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
  | one unit (a piano solo, any solo)                            | centre; two or more staves spread from +0.1 (top) to −0.1 (bottom)                             |
  | one keyboard and one voice or other soloist                  | the soloist centre; the keyboard's staves from +0.15 (top) to −0.15 (bottom), one staff centre |
  | violins (in score order)                                     | one: −0.5; two: −0.5, +0.25; three: −0.5, 0, +0.5; more: evenly from −0.6 to +0.3              |
  | violas                                                       | +0.55 (several: evenly from +0.45 to +0.65)                                                    |
  | cellos                                                       | −0.2 (several: evenly from −0.3 to −0.1)                                                       |
  | double basses                                                | +0.2 (several: evenly from +0.1 to +0.3)                                                       |
  | other units of an ensemble (winds, voices, keyboards, other) | in score order, evenly from −0.4 to +0.4 (one: centre); a unit's staves ±0.1 around its place  |
  | percussion                                                   | centre                                                                                         |

  Strings take their seats in any ensemble (a string quartet, a string orchestra, the
  strings of a mixed score); with only one string unit and nothing else, the solo rule
  applies.

- **Level.** With three or more units that are not percussion, the first is the melody
  (0 dB), the last is the bass (−1 dB, so it does not mask the melody) and every inner
  unit is −1.5 dB; with one or two, all are 0 dB. Every staff of a unit has its level.
- **Reverb send** 0.3 on every track (the master's reverb as it is).
- **Report.** The mix is information, not a deviation: `ImportResult.mix` lists
  `{track, pan, gainDb, reverbSend, seat}` per track (`seat` says which rule placed it,
  in English), apart from `report`, so it never enters `meta.source.deviations`. The
  editor shows it after the report's deviations under "Default mix"; the batch
  converter's `--report` prints it as JSON lines with `"mix"`.

### MusicXML

The converter is deterministic: notes come exclusively from machine-readable scores.
Real-score fixtures are never edited. Partwise 3.x/4.0, timewise and MXL are read
without DOM APIs or network requests; zip-gate checks compressed inputs before
inflation. Internal DTD declarations and nonstandard XML entities are refused.

- Parts retain order; multiple staves become tracks named `<part> <staff>`. Voices
  are numbered per staff and per measure: a source voice keeps the number it had in
  the measures before when that is free (so ties and slurs stay in one voice), else
  takes the lowest free one, and numbers above 4 are used only when a measure has
  more than four voices on the staff (schema 4, up to 8; a ninth is dropped and
  reported). A voice that moves between staves (cross-staff notes) is a voice of each
  staff it writes on.
  A part's preset is its `instrument-name` when that is one of ours (our export writes
  it), else its `midi-program` through `gm.ts`, else epiano. One section `score`, form
  `["score"]`; title comes from work-title, movement-title, supplied title or `Score`.
- Written type, dots and time-modification determine duration; duration is checked.
  Missing types use duration. Chords share a stem when timing agrees. Ties are kept
  per pitch: `tie: true` when every pitch is tied, else the list of tied pitches.
- Tuplets close by written duration, with normal-type (otherwise note type) as unit.
  A group whose notes are written partly on another staff (a cross-staff beam) is
  completed with rests of the group in each staff, so its notes keep their exact times:
  the group's span starts at the note marked `<tuplet type="start">`, else ends at the
  note marked `stop`, else starts at its first note (the rests are reported as
  `voice gap filled with rests`). Nested groups and groups that still cannot close
  flatten with a report. Unwritable timing rounds to the
  nearest 3-tick writable boundary outside supported tuplets; ties split durations,
  gaps become rests and overlaps are reported. Tuplets retain fractional internal
  offsets exactly when their group closes on the grid.
  Every voice fills its bar. A measure whose notes (in any part, by their source
  `<duration>`s) run past its time signature by a 64th or more lasts as long as they do
  (to the nearest 64th, at most 16 whole notes; less is the rounding of the source's
  divisions) (a long `partial`, schema 4; reported as
  `overfull measure lengthened …`), as MuseScore plays its irregular measures, so no
  note is cut or dropped. Cue notes become ordinary notes (reported). Multiple-rest
  layout is ignored when underlying measures exist; absent measures are reported.
- **Mark placeholders** (owner report, 2026-11-02: the Emperor Quartet's turns sounded
  as extra notes). A pitched note drawn without a notehead (`<notehead>none</notehead>`)
  whose pitch already sounds in another voice of its staff at its onset only places a
  mark there, as OpenScore writes a turn between two notes: it is silent (a rest of its
  voice) and its ornament goes to the sounding note, a turn as a delayed turn and an
  inverted turn as a delayed inverted turn (other ornaments as they are, unless the
  note has one), reported as `placeholder note without a notehead silenced; its
  ornament moved to the sounding note`. A voice other than 1 that held such a
  placeholder and otherwise only rests the source does not print (`print-object="no"`)
  and gaps is left out of that bar. A notehead-less note with nothing sounding under it
  still plays.
- **Percussion.** Each unpitched instrument written on a staff becomes its own notes
  track (named `<staff track> <instrument-name>` when the staff has several), as the
  kit's drums are separate tracks: its notes take the instrument's General MIDI key
  (`midi-unpitched` − 1, from the note's `<instrument>`, else the part's unpitched
  instrument) as pitch, keeping their rhythm, grace notes, ties and marks, and the
  track's preset is the drum voice for that key (`percussionPreset` in `gm.ts`: the
  measured kick, snare and hi-hat first, then the channel 9 table: toms, crash, ride,
  tambourine, cowbell, woodblock, triangle, …). An instrument with no key or no preset
  for its key plays a woodblock (reported once per instrument). Dynamics and hairpins
  of the staff apply to each of its instruments; rests follow the voice's instrument.
- First key/time/tempo establishes global values. Later changes are bar fields;
  a mid-bar tempo becomes `tempoAt` at its tick (rounded to a whole tick, reported
  only when it moves); mid-bar key and time changes move to the next bar (reported). Conflicting part-local changes
  use the first part's value (reported). Implicit short measures become partial bars,
  and so does a measure that ends early in every part (each part's notes, rests and
  forwards stop before its time signature: MuseScore writes the end of a theme whose
  next variation starts with a pickup so, and plays it short), at the longest part's
  length, without a report.
- Words containing "cresc." / "crescendo" or "dim." / "dimin." / "decresc." (as in
  "molto cresc.", "[dim.]") become `hairpin` cresc/dim with `hairpinText` keeping the
  words; dashes that start with them set `dashes`, and their stop is a hairpin `end`
  at the following event. Words "pizz." / "pizzicato" and "arco" become `tech`. A
  word that is only an accidental (♮ ♯ ♭, or Bravura's U+E260–E264) above the onset
  of an ornamented note becomes that ornament's written accidental. Other words are
  kept in `words`, rehearsal marks in `rehearsal`; both are exported back. A hairpin end and a new hairpin on one event
  keep the new one without a report (it ends the previous hairpin). Part names
  collapse whitespace.
- Directions attach to the event of their voice (voice 1 unless they name one) at
  their time, else to an event of any voice of the staff that starts at that time,
  else to the voice's next event (reported: `direction moved …`, or `pedal mark moved …`
  / `technique mark moved …` / `ornament accidental moved …` for those marks). Directions between grace notes follow
  source order. Collisions and missing following events are reported. The sustain
  pedal belongs to the instrument: a pedal mark applies to every staff of its part,
  at its exact time: where no event of a staff starts then, it goes into that staff's
  voice-1 event that sounds then as `pedalAt` (schema 4), so it never moves. A pedal
  stop and start at one time are a `change`; otherwise the later mark holds. A lift at
  the very end of the score is not stored (the pedal lifts there anyway).
  `<sound damper-pedal>` without a written pedal mark is one (`no` or 0 lifts, other
  values press); written with one, it is the same mark's playback hint.
  A level dynamic and an accent dynamic on one event (ff written with fz) keep the
  level, which holds for the notes after it (reported). Dynamics pppp–ffff
  and the accents (sf, sfz, sffz, fz, rf, rfz, fp, sfp, sfpp, and fzp written as
  other-dynamics) are kept; quieter or louder ones clamp to pppp/ffff and sfzp becomes
  sfp (reported). Other-dynamics text that is not a dynamic is `words`; parentheses
  around a dynamic are presentation. `<sound dynamics>` is the source program's
  playback hint: it is compared with the written dynamic of its direction and reported
  only when they disagree (its velocity, `dynamics × 0.9`, is not strictly between the
  nominal velocities of the neighbouring levels, ppp 16 pp 33 p 49 mp 64 mf 80 f 96
  ff 112 fff 126, or for an accent not above mf's), or when it stands without one.
  Staccatissimo is kept; strong-accent and marcato become `marcato` (schema 4).
  Arpeggiate becomes `arp` (`up`, or `down` from its direction) on the chord's event;
  non-arpeggiate is reported. The `dynamics` attribute of a chord member that differs
  from its chord's first note goes into `chordVel`. Plain rit./accel. with one following
  bar-start tempo becomes a ramp; ambiguous text/positions are reported.
- Repeats, ending spans, navigation, pedal, wedges and articulations retain their
  schema 2 meaning. Harmony rounds to whole beats of the local meter (reported).
  Unsupported harmony details and other semantic elements are reported.
- Slurs keep their numbers (`slur`). Ornaments: trill-mark, turn, delayed-turn,
  inverted-turn, delayed-inverted-turn, mordent and inverted-mordent become `orn`;
  their auxiliaries are the next letter above or below the written note, with the
  alteration of a written accidental-mark, else of an earlier note of that letter and
  octave in the measure on the staff, else of the key signature. A wavy-line that
  starts on the trill sets `line`; one that stops later than the trilled note's tie
  chain is reported. Tremolo marks become `trem` (single, unmeasured, and start/stop
  pairs, whose 2:1 time modification is the pair's own and not a tuplet); an
  octave-shift becomes `ottava` (MusicXML pitches already sound, so notes do not move).
- **Lyrics** (owner, 2026-10-25): each `<lyric>` of a note becomes a syllable of its
  `lyric`: the verse from its `number` (a number 1-8; otherwise the lyric's place among
  the note's lyrics), `syllabic` (`single` is no `syllabic`), the `<text>` (several
  `<text>` elements joined by their `<elision>` text, a space when empty; at most 40
  characters, longer text is cut and reported) and `<extend/>` (a start, or one without
  a type) as `extend`. A lyric on a rest or a grace note, an extend stop and a verse
  above 8 are reported and dropped. Lyrics of chord members go to the chord's event
  when it has none for that verse. Export writes each syllable back as
  `<lyric number="…">` with `<syllabic>`, `<text>` and `<extend/>` on the chord's first
  note, after its notations.
- Dropped fingering, glissando and other ornaments
  produce one report per source part, measure and feature kind. Reports retain
  numeric source measure labels including zero; nonnumeric labels appear in text.
- Pure presentation is ignored without reports: page/system layout and breaks,
  stem direction, beams, fonts, colours, positions, clefs, accidental display,
  part/staff grouping, credits and engraving metadata.
- Export writes MusicXML 4.0 partwise with DOCTYPE, one part per track and minimum
  integral divisions. Notes tracks retain repeats/navigation. Auto tracks use
  arrange(), quantized to the grid, with chords on stems and ties across barlines;
  they become plain notes. Pitches are spelled as the bar's key spells them (a
  scale note by its scale name, others on the key's side: B♭ in F major, A♯ in D major,
  C♯ in C major), the same spelling ABC export uses; ornament auxiliaries are measured
  from that letter. Unrepresentable sound settings and section/form
  structure are reported. Import → export → import is deep-equal on feature fixtures
  and two unedited CC0 OpenScore scores (imported with `defaultMix: false`: MusicXML
  does not carry the mix, and its export reports a mix as lost). Schema 3 marks are written back as MusicXML
  has them: slurs with their numbers, the dynamics (fzp as other-dynamics), words with
  dashes and a wedge-free stop, tremolo (a pair with its 2:1 time modification),
  ornaments with accidental-marks and a wavy-line, pizz./arco words with
  `<sound pizzicato>`, octave-shift (the pitches stay sounding), words, rehearsal
  marks and mid-bar metronome marks at their offset.
- Whole-measure rests use the measure duration regardless of their displayed type.
  Bar-end directions attach to the next bar's event at the same absolute time.
  Dotted values and all supported tuplet ratios retain their written spelling.
  Tempo ramps use a standard `other-direction` with text
  `gladoffice:ramp:<bpm>:<bars>` beside a visible tempo-change word; MusicXML has no
  standard field for an exact linear ramp over a number of bars.
- `--manifest sources.json` (`{"<file name>": {url, edition?, license}}`) writes
  `meta.source` with the report as `deviations`; a file missing from it, or a licence
  other than CC0 or public domain, is an error.
  `--explain-harmless` applies the harmless-deviation rule to the report (and so to
  `deviations`) before it is written.
- Batch conversion (`packages/music-core/scripts/import-musicxml.ts`, which also
  takes `.abc` files) writes native files beside inputs or to `--out`; `--report`
  prints JSON lines. File/conversion errors identify the file, continue with the
  others, and exit 1; approximations alone exit 0.

### MIDI

`importMidi` reads SMF types 0 and 1 with PPQ timing, running status and variable-length
quantities. Type 2 and SMPTE timing are refused with actionable errors. The converter
only transforms source events; it never supplies or corrects musical notes. Synthetic
fixtures exercise individual format features; the existing sample is read unchanged.
The wire conventions follow the [Standard MIDI Files specification](https://midi.org/standard-midi-files).

- Type 1 makes one notes track per source track and channel with notes; type 0 makes
  one per channel. Track names take precedence over the GM program name. The first
  program in force at a track's first note selects its preset; later changes are
  reported as dropped. Shared-channel program and controller events also apply across
  source tracks. GM programs and channels are zero-based in `gm.ts` (channel 9 is
  percussion); on that channel `presetForProgram` takes a drum key. One small preset
  table maps GM families and representative export programs, with epiano as fallback.
- The first tempo is global; later tempos go on the containing bar: at its start as
  `tempo`, inside it as `tempoAt` at the nearest whole tick (schema 3; reported only
  when the tick moves it); of several tempos at one tick the last is kept, as it is the
  one that plays. Key changes go to the bar's start: a key change inside a
  bar reports `key change mid-bar moved to the bar start`, and the last change moved to
  the same bar wins, with a report. Defaults
  are 120 BPM, C major and 4/4. Time-signature changes retain their event time by
  shortening the preceding bar (`partial`), reporting a mid-bar change. A shortened
  first bar with initial silence and notes before that change is a mechanically
  identifiable pickup; silence alone never implies a pickup. Meter boundaries snap
  to a 16th if necessary and report the move. Unsupported denominators are expressed
  exactly with 2/4/8 when possible, otherwise rounded to the nearest eighth meter
  and reported. Unsupported key signatures are dropped; tempos outside the model's
  range are clamped and reported.
- Per track, per quarter-note beat (relative to each bar), compare the sum of onset
  distances to the 16th grid (12 score ticks) and the 16th-triplet grid (8 ticks).
  Strictly smaller triplet error selects triplets; ties select straight time. Snap
  starts and ends to their beat's selected grid, with ties rounded forward. A collapsed
  duration becomes one grid step and is reported. Every changed endpoint is reported,
  explicitly identifying onsets moved more than a 32nd (6 ticks). No pitch is changed.
  Triplet beats use `{n: 3, m: 2, unit: 8}` when all internal note boundaries are
  eighth-triplets, otherwise consecutive groups with unit 16 (unit 32 for a remaining 12-tick partial beat). Sustains and rests fill
  those groups too. Notes use the largest writable durations, tied when split across
  groups or bar lines; rests fill every existing voice exactly.
- Equal starts and ends become one chord; when its notes' velocities differ, `vel` is
  the lowest pitch's and `chordVel` keeps the others' (schema 4), so nothing is
  reported. Other overlaps use voices 1–8 (5 to 8: schema 4). A ninth overlap drops
  the shortest complete interval; equal lengths drop the later interval. Sustain CC64
  keeps its exact time: it goes on the event (of any voice, including a rest) that
  starts at that time, else into the voice-1 event sounding then as `pedalAt`
  (schema 4); a lift at or after the end of the score is not stored. Coincident pedal
  changes become `change` for up then down, otherwise the last state wins and is
  reported. Other controllers, bend and aftertouch are reported once
  per source track/category. Sysex and unrepresented meta events are skipped and
  reported. Unclosed notes end at their source track's end and are reported; unmatched
  offs are reported. Repeated same-key ons pair with offs in arrival order.
- Channel 10 splits into Kick (35/36), Snare (38/40), Hat (42/44/46) auto tracks.
  Each bar overrides its 16th-step pattern with rounded velocity/127; hits snap to
  straight 16ths. Duplicate hits in a step keep the loudest and report the merge.
  Other drum keys are dropped once per key. Drum note lengths and kit/open-hat
  distinctions cannot be represented by these patterns and are reported.
- Import produces one section `score`, form `["score"]`, no chord symbols, and title
  from the option or the first source track name. `checkScore` verifies bar integrity.
  Import reports include source track names and 1-based measures wherever applicable.
  A file with no supported notes opens one silent notes track. Source names exceeding
  80 characters and titles exceeding 200 characters are shortened with a report. The
  existing score limits (64 tracks, 4096 bars per section, 256 written events per
  track/bar) are refused with a request to split the source, rather than losing notes.
  So is a file with more than 200,000 notes, before they are notated: a few megabytes of
  MIDI can carry millions of notes at about 1.2 KB of memory each (acceptance:
  `music MIDI refuses more than 200,000 notes before notating them`). ABC import has the
  same limit, counted as it reads, and refuses a voice's 4,097th bar as it reads it (a 6
  MB tune of 4 million notes took over 2 GB, 200,000 one-note bars 9 s before the score
  check refused them; security review 2026-11-13; acceptance `music ABC refuses more than
  200,000 notes before notating them`).
- Export is type 1, PPQ 480: a conductor track with title, the arranger's tempo map
  (including ramp steps and fermatas), meter and key events, then one track per score
  track. Notes, velocities, repeated passages and expanded auto patterns come from
  `arrange`; pedal marks are CC64 in expanded play order, with an implicit lift at the
  end. Melodic tracks get distinct channels skipping 10; more than 15 are refused.
  Drum tracks use channel 10 and keys 36/38/42. Offs precede ons at equal times.
  Velocity is rounded and clamped to 1–127. Fractional MIDI ticks and tempo-field
  rounding/clamping are reported. Chord symbols, auto-pattern provenance, synthesis
  parameters, mix/master settings, composer metadata and lyrics (per track) are reported as lost; notation is represented by its
  arranged performance. Unrepresentable keys report a drop. An incomplete final
  measure is padded on import unless a meter event establishes its boundary. Export
  emits a redundant meter event after each partial bar, including at the end, so
  pickup and completing bars retain their explicit boundaries on re-import.
  Schema 3 marks play from the arrangement: tremolo and ornament notes are notes,
  accents are the note's velocity (its peak), and pizzicato switches the track's
  channel to GM program 46 (Pizzicato Strings) for its notes and back after them.

Acceptance (in `packages/music-core/tests/midi.test.ts`):

- `music MIDI maps every preset and GM family deterministically`
- `music MIDI reads running status, sysex and type 0 channels`
- `music MIDI splits type 1 tracks by source track and channel`
- `music MIDI refuses type 2, SMPTE and malformed files clearly`
- `music MIDI imports tempo, meter, key changes and explicit pickups`
- `music MIDI quantizes early and late notes and reports moved endpoints`
- `music MIDI detects triplets and closes every tuplet group`
- `music MIDI combines chords, fills eight voices and drops the shortest ninth overlap`
- `music MIDI imports drum hits as per-bar auto patterns`
- `music MIDI attaches pedal and reports dropped controllers once per track`
- `music MIDI keeps pedal and mid-bar tempo times exactly`
- `music MIDI round-trips grid notes, tempo, meter and keys`
- `music MIDI exports the unchanged morning-light file as a valid SMF`
- `music MIDI exports arranged repeats, expressions, pedal and stepped tempo`
- `music MIDI reports format losses (lyrics too) and refuses exhausted melodic channels`
- `music MIDI preserves partial triplet beats and completing bars`
- `music MIDI handles silent files, collapsed notes and missing offs`
- `music MIDI retains the longer overlap and keeps chord velocities`
- `music MIDI shares sustain across source tracks and exports the final lift`
- `music MIDI allocates all fifteen melodic channels around percussion`

### ABC

**A song from a local music model** (owner decision, 2026-11-09): an outside agent working
through the CLI or MCP may use a music model the user runs on their own machine, such as YuE2
(https://github.com/multimodal-art-projection/YuE; Linux and an NVIDIA GPU with 24 GB), which
writes an ABC score beside its audio. The agent turns that score into an editable song with
`create_music` (`abc`) or `convert`, then edits, checks and renders it as usual. GladOffice
never runs, downloads or calls such a model itself; the music guide and the MCP instructions
say so in one sentence each (`guide music says how to bring in a song from a local music model`).

Owner, 2026-10-25 (before launch): ABC notation in and out. The reader and writer are
our own TypeScript (`packages/music-core/src/interchange/abc*.ts`), written from the
[ABC 2.1 standard](https://abcnotation.com/wiki/abc:standard:v2.1); no code comes from
abcjs, abc2xml, EasyABC or any other implementation. `.abc` is a text format (MIME
`text/vnd.abc`), in `textFormats`, so it is never offered as plain text to rename. As
everywhere in Interchange, notes come only from the file: nothing is invented, and what
cannot be kept exactly is reported (`{kind, part, measure, what}`; part is the voice's
track name, measure the voice's 1-based bar in written order).

**Import** (`importAbc`):

- **Tunes.** A file holds tunes that start at `X:` and end at an empty line; the lines
  before the first `X:` (the file header) apply to every tune. The first tune is
  imported, or the one whose `X:` number is `tune` (an unknown number is an error);
  `abcTunes(text)` lists `{x, title}` so a caller can choose. The others are reported
  once (`N more tunes in the file`). Text without `X:` but with `K:` is one tune.
- **Header.** `T:` is the title (later `T:` lines are subtitles: reported), `C:` the
  composer (several joined with `; `), `M:` the meter (`C` 4/4, `C|` 2/2, `none` free
  meter: every bar keeps its own length as `partial`; additive meters such as `2+3+2/8`
  are summed and reported; lower numbers other than 2, 4 and 8 are rewritten exactly
  when possible, e.g. 6/16 as 3/8, and reported), `L:` the unit length (default 1/16
  for meters below 3/4, else 1/8), `Q:` the tempo (`1/4=120`, `3/8=60` as 90 quarters,
  several beat lengths summed, a bare number in unit notes per minute as the standard's
  legacy form; quoted text becomes `words` on the first note; outside 20–300 BPM it is
  clamped and reported; 120 when absent), `K:` the key. Information fields (`O:`, `R:`,
  `N:`, `S:`, `Z:`, `H:`, `B:`, `D:`, `F:`, `G:`, `A:`, `W:`) carry no music and are
  reported once each as `information field X: (…)`; `I:`, `r:` and formatting
  directives (`%%…` other than `%%MIDI`) are presentation and ignored without a report.
- **Keys.** `K:` reads a tonic, a mode (major, minor, ionian, aeolian, mixolydian,
  dorian, phrygian, lydian, locrian, by their first three letters, and `m`), `none`,
  `HP`/`Hp` and explicit accidentals (`K:D =c`, `K:D exp ^f`). Pitches follow the
  signature exactly. Our key is major or minor, so a mode is written as the major key
  with its signature (mixolydian, lydian) or the minor one (dorian, phrygian,
  locrian), and explicit accidentals as the tonic's key: both reported. Clef words are
  presentation; `transpose=` and `octave=` are reported and not applied.
- **Notes.** Letters with `,` and `'` (C is middle C, MIDI 60), accidentals `^ ^^ _ __ =`
  that hold for that letter and octave to the bar's end (a quarter-tone accidental is
  reported and read as a semitone), and a tied note keeps the pitch it is tied from
  across the bar line when it writes no accidental. Lengths (`2`, `3/2`, `/`, `//`,
  `/4`) times `L:`; broken rhythm `>`, `>>`, `>>>` and `<` forms; rests `z`, spacers
  `x` (rests), multi-measure rests `Z4`/`X4` (one full-bar rest per bar). A length that
  is not a written duration of ours becomes tied notes (or rests) of exactly that
  length; a length off the 64th grid is rounded and reported.
- **Chords** `[CEG]2` take the first note's length (others are reported) and are stored
  lowest pitch first; ties after a chord tie every pitch, inside it (`[c-e]`) only that
  pitch. **Ties** `-`, **slurs** `( … )` (numbered by nesting, `.(` dotted slurs as
  slurs), **grace notes** `{g}` (appoggiatura) and `{/g}` (acciaccatura), chords in
  braces included, at their written length (one that is no note value of ours takes
  the nearest and is reported).
- **Tuplets** `(p`, `(p:q`, `(p:q:r` with the standard's default q (3 for 2, 4 and 8,
  2 for 3 and 6, and 3 in compound meters or else 2 for 5, 7 and 9) become one group
  `{n, m, unit}` with `n/m = p/q` and the coarsest unit that makes the group's written
  length a whole number of units; a group that cannot be written so, crosses a bar
  line or is left unfinished is played at its exact times without a tuplet and
  reported (`unsupported or incomplete tuplet flattened to notation grid`).
- **Chord symbols** (`"Am7"`, `"D/F#"`, `"N.C."`) go to the bar's `chords` at the beat
  of the note they precede (a symbol between beats moves to the nearest whole beat,
  reported; two symbols on one beat keep the first, reported); parenthesised
  alternative chords are reported. **Annotations** (`"^text"`, `"_text"`, `"<…"`,
  `">…"`, `"@…"`, and quoted text that is no chord symbol) become `words`, except
  `pizz.`/`pizzicato` and `arco`, which are `tech`.
- **Decorations** `!…!` (and `+…+`): dynamics pppp–ffff, mp, mf, sfz and our accent
  dynamics; `!<(!`/`!crescendo(!`, `!>(!`/`!diminuendo(!` start a hairpin, and their
  `)` forms end it on the next note; staccato (`.`), tenuto, accent (`L`, `!>!`,
  `!emphasis!`), `!wedge!` (staccatissimo), `!marcato!`, fermata (`H`, also inverted);
  trill (`T`; `!trill(!` sets the wavy line), `!uppermordent!`/`!pralltriller!` (`P`:
  inverted mordent), `!lowermordent!`/`!mordent!` (`M`: mordent), `!turn!`,
  `!invertedturn!`, `!turnx!` (a turn, reported) with auxiliaries from the key
  signature; `!arpeggio!` (`arp: up`); `!ped!`/`!ped-up!` (both: `change`). Navigation
  marks belong to the bar: `!segno!` (`S`), `!coda!` (`O`), `!D.C.!`, `!D.S.!`,
  `!fine!`, `!dacoda!`. `U:` redefines shorthand letters. Fingering (`fingering`),
  rolls (`~`), bowing and other decorations are reported once per voice and bar.
- **Bars and repeats.** `|`, `||`, `|]`, `[|`, `.|`, `|:`, `:|`, `::`, `:|:`, `:||:`;
  extra colons (`::|`) repeat once more each. Endings `[1`, `|1`, `:|2`, `|1,3`,
  `[1-3` mark every bar until a double bar, a final bar, a repeat sign or the next
  ending. A bar's length is the longest of its voices: a shorter one is padded with
  rests (`underfull voice padded with rests`), a bar shorter than the meter is a
  `partial` (pickups and the bars around repeats need no report), and a longer one is a
  long `partial` (schema 4, reported `overfull measure lengthened to its notes`).
- **Fields in the body** and inline (`[K:…]`, `[M:…]`, `[L:…]`, `[Q:…]`, `[V:…]`):
  a key or meter change mid-bar applies to the pitches at once and is written at the
  next bar (reported); a tempo mid-bar becomes `tempoAt` at its tick.
- **Voices.** Each `V:` voice is a notes track, in order of first appearance, with id
  from the voice id and name from `name=`/`nm=` (otherwise `Voice <id>`; music before
  any `V:` is `Melody`, id `melody`). The preset comes from `%%MIDI program n` (the
  voice's, else the header's) through `gm.ts`, else program 0 (piano), as ABC players
  default to it; `%%MIDI channel 10` makes a drum voice that keeps its General MIDI keys
  as pitches with the preset of its first key (several keys are reported). Other
  `%%MIDI` directives are reported. Overlays `&` in a bar are voices 2–8 of the track;
  an overlay of spacers (`x`) only is not a voice (its chord symbols still count). Bar
  fields (repeats, endings, navigation, keys) come from the first voice that has the
  bar; a different value in another voice is reported. Each track gets the Default
  import mix.
- **Parts.** `P:` in the body starts a section (id the label in lower case, name the
  label, or a `T:` that follows in the body); the header's `P:` (`AABB`, `A2B`,
  `(AB)3`, dots and spaces ignored) is the form. Without a header `P:` the sections play
  once in order. Music before the first part is the section `score` (named after the
  title), played first. ABC's key, meter and tempo run on across parts, so a section
  that starts with another key, meter or tempo than the global ones gets it on its
  first bar.
- **Lyrics** (`w:`, ABC 2.1 §5.1) align with the notes (not rests or grace notes) of the
  voice's own line since the previous `w:` block, tied notes included; successive `w:`
  lines are verses 1–8 (above 8: reported). `-` joins syllables (`syllabic`), a
  separate `-` or `*` skips a note, `_` holds the previous syllable (`extend`), `~` is
  a space inside a syllable, `\-` a hyphen, and `|` moves to the next bar. Syllables
  with no note are reported, longer than 40 characters cut and reported. `+:` continues
  a `w:` line.
- Unknown characters, `s:` symbol lines and `m:` macros are reported. The result is
  validated by `parseMusicFile`, which chooses the schema version.

**Export** (`exportAbc`): one tune, `X:1`, with `T:`, `C:`, `M:`, `L:1/8`, `Q:1/4=bpm`,
a `V:<track id> name="<name>"` line per track and `K:` (our key as `D` or `Bm`).

- Every track is a voice, in track order, with `%%MIDI program n` (`programForPreset`;
  reported when the program reads back as another preset) or, for a drum preset,
  `%%MIDI channel 10` (reported). Auto tracks are written out as their arranged notes,
  as MusicXML does (`materialize`), and reported `auto track written out as notes`. An
  auto drum track's hits are written at its drum's General MIDI key (kick 36, snare 38,
  hat 42; `drumKeyForPreset`), so they read back as that drum (its General MIDI sound,
  `kickDrum`, `snareDrum`, `hiHat`), not as bongos (2026-10-28,
  MCP test pass).
- Sections are parts: `P:` in the header is the form, each section starts with `P:<label>`
  (the id upper-cased when it is one letter, else the next free letter; a `T:` line
  keeps a name that differs from the label). A score of one section `score` played
  once writes no `P:`. Auto tracks are taken from a section's first pass in the form; a
  later pass that arranges differently is reported. A key, meter or tempo change is
  written inline (`[K:…]`, `[M:…]`, `[Q:…]`) in every voice where ABC's running state
  differs from ours, including at a part's start.
- Bars are written four to a line, voice by voice, with `|`, `|:`, `:|`, `:|:`, extra
  colons for more than two passes, endings (`|1`, `:|2`, a `||` after a volta that the
  next bar does not continue), `||` between parts and `|]` at the end. Internal voices
  are overlays `&`. Each event is written as it is, so dotted values, tied fragments,
  rests and tuplet groups (`(3` when n, m and the count are the standard's defaults,
  else `(n:m:r`) read back to the same events. Accidentals are written where the bar's
  state (key signature and earlier accidentals) differs, and where the tie rule would
  otherwise carry another pitch.
- Chord symbols go on the first track's note at their beat, or else on an overlay of
  spacers (`x`) that the importer does not keep as a voice. Navigation is written on
  the first track. Words are annotations `"^…"`; pizz./arco annotations; rehearsal
  marks annotations (reported). Dynamics (our accent dynamics outside ABC 2.1's list are
  reported), hairpins, articulations (`!wedge!`, `!marcato!`), ornaments (delayed
  turns as turns, reported; auxiliaries other than the key signature's and ornament
  accidentals are reported), `!arpeggio!` (downward: reported), pedal (`!ped!`,
  `!ped-up!`), slurs that ABC can nest (others are reported), ties, grace groups and
  lyrics (one `w:` line per verse after each line of a voice that has lyrics, `_`
  under held notes, `*` under skipped ones) are written.
- Reported as lost, once per track: note velocities, chord velocities, tremolo, octave
  lines, `pedalAt`, text crescendos (written as hairpins), lyrics of voices 2–8,
  blended chords, synthesizer parameters and mix, and (once) the master and seed. Tempo
  ramps become a tempo change at the ramp's end, mid-bar tempos that fall inside a note
  move to the next note (both reported).
- ABC → ours → ABC → ours is deep-equal on feature fixtures; ours → ABC → ours keeps
  every note of the starter and of the Canon (pitch, chord, length, tie, voice, tuplet,
  grace); ABC → MusicXML → ours keeps the notes.
- **Real tunes.** No public-domain or CC0 collection of ABC transcriptions was found
  (2026-10-25: the O'Neill's Project transcriptions are copyrighted by their
  contributors, the Village Music Project asks for acknowledgement without naming a
  licence, and neither Norbeck's collection nor the Nottingham database names a free
  licence), so the tests use small hand-written fixtures only, as the owner allows for
  unit tests.

Acceptance (in `packages/music-core/tests/abc.test.ts`):

- `music ABC reads header fields, keys with modes and explicit accidentals`
- `music ABC reads lengths, broken rhythm, rests, ties, slurs and chords`
- `music ABC reads triplets and general tuplets and flattens the rest`
- `music ABC maps chord symbols, annotations and decorations`
- `music ABC reads repeats, endings, inline fields and partial bars`
- `music ABC reads voices, overlays, instruments and parts`
- `music ABC aligns lyrics with verses, hyphens, holds and skips`
- `music ABC picks a tune by X number and reports the others`
- `music ABC reports what it cannot keep and never invents notes`
- `music ABC round-trips feature fixtures deep-equal`
- `music ABC writes auto drum hits at their General MIDI keys so they read back as drums`
- `music ABC spells black keys from the key signature: flats in flat keys`
- `music ABC exports the Canon and reads back every note`
- `music ABC exports the starter and reads back every note`
- `music ABC exports chord symbols between notes on spacers`
- `music ABC reports export losses`
- `music ABC to MusicXML keeps the notes`

### Audio

- MP3 export is enabled (owner decision, 2026-10-24) with `rusty_mp3` 1.0.5
  (Apache-2.0), pinned in `tools/mp3-wasm/Cargo.lock`. Our Apache-2.0 Rust wrapper builds
  the committed `packages/audio-core/src/encoders/rusty_mp3.wasm`, shared with the
  Audio editor; the crate is unmodified. Export uses stereo CBR 192 kbit/s and the
  rendered sample rate (44.1 or 48 kHz), loaded only on MP3 export. Home's Music card lists every format its
  Export menu writes that it does not open, `.mp3 .wav .ogg .m4a .flac .pdf .svg .png`
  (`exports` in `apps/web/src/file-kind.ts`; Ogg and M4A appear in the menu only where
  the browser has the encoder). Audio
  files (`mp3`, `wav`, `m4a`, `aac`, `flac`, `ogg`, `opus`) open in the Audio editor
  ([audio.md](audio.md)); Music keeps its own formats (notation and `.gladmusic`) and its
  audio exports, and opens no audio file.
- The wrapper only replaces non-finite PCM with zero and clamps finite PCM to ±1
  (upstream only silences NaN and allows amplitudes up to ±8), then encodes,
  finishes and drains packets. Upstream `finish()` flushes the filterbank and
  produces at least two audio frames even for 1 / 1,151 / 1,152 / 1,153-sample
  inputs at 44.1 and 48 kHz. The first frame is an upstream Info tag with frame
  count excluding the tag, a seek table and
  the `LAMErusty` extension: 528 samples of encoder delay (measured 1,057 minus
  529 decoder delay), end padding = audio frames × 1,152 − input samples − encoder
  delay, and valid music/tag CRCs. Both delay and padding use 12 bits. Every
  stereo frame uses joint stereo. Decoders trim to the input length without
  losing the tail. The wrapper adds no silence and rewrites no tags. The encoder
  identifier denotes the tag format, not the LAME codec. No GPL or LGPL encoder
  is bundled. Full dependency licenses are generated from Cargo.
- Acceptance: `music mp3 sanitizes PCM without changing playback samples`,
  `music mp3 flushes short inputs with upstream gapless Info fields`,
  `music mp3 produces deterministic bytes`,
  `music mp3 decodes exact lengths and preserves the aligned tail in FFmpeg`,
  `music editor opens the sample, plays, edits a note and exports wav and mp3`.
  FFmpeg tests skip when it is absent; Chromium checks exported MP3 duration
  within 1 ms of the WAV render.
  FFmpeg decoding selects the MP3 demuxer explicitly: FFmpeg 8.0.1's automatic
  probe misidentifies the 1,152-sample 44.1 kHz chirp as VVC, although its MP3
  demuxer decodes the file to exactly 1,152 samples.
- Ogg Opus checks WebCodecs `AudioEncoder.isConfigSupported` for `opus`, stereo,
  48 kHz and 160 kbit/s. A 64-tap windowed-sinc polyphase filter resamples the
  synthesizer's 44.1 kHz output. The MIT Ogg muxer follows RFC 3533 and RFC 7845:
  OpusHead with encoder pre-skip from decoder metadata, OpusTags, 48 kHz granules,
  continued packets, zero laces after multiples of 255, page CRC and EOS trimming.
- Both compressed encoders run in a same-origin module Worker, terminated after
  success or failure. PCM is cloned, so export never detaches playback samples.
  Without Worker, compressed export is disabled. MP3 requires WebAssembly;
  Ogg requires the supported native Opus configuration. A format this browser cannot
  encode is left out of the File menu, with no explanation (owner, 2026-10-27). WAV is
  always the fallback.
- [AudioEncoder browser data](https://github.com/mdn/browser-compat-data/blob/main/api/AudioEncoder.json)
  lists Chromium 94+, Firefox 130+ and Safari 26+ (checked 2026-10-24). Native
  codec availability still varies; runtime configuration checks decide whether Ogg
  is enabled. MP3 uses the same WASM path in all three browsers.
  No encoder is fetched from a third-party origin.
- Sizes measured with esbuild TypeScript minification (`es2022`) and Brotli quality
  11, per isolated module; these are not a production build's shared-chunk totals:

  | Added audio module                    | Brotli bytes |
  | ------------------------------------- | -----------: |
  | Capability check and Worker client    |          370 |
  | Worker entry                          |          199 |
  | 64-tap resampler                      |          392 |
  | Ogg muxer                             |          657 |
  | Native Opus adapter                   |          967 |
  | MP3 WASM host                         |          356 |
  | MP3 WASM artifact (142,030 bytes raw) |       59,271 |
  | FLAC encoder (TypeScript)             |        3,934 |
  | Score drawing, outlines and SVG/PNG   |        2,651 |
  | Score PDF pages (without `pdf-lib`)   |        3,537 |

  The MP3 WASM row is the upstream 1.0.5 Rust build (2026-10-24, rustc 1.94.0,
  no wasm-opt), about 58 KiB Brotli, loaded only on MP3 export. A 50 ms source at
  44.1 and 48 kHz decodes in FFmpeg to exactly 2,205 and 2,400 stereo samples;
  1 / 1,151 / 1,152 / 1,153-sample files also decode exactly without errors.
  The regression measures 1,057 samples of untrimmed delay and checks the final
  source-aligned audio. The earlier 1.0.2 Chromium run decoded the edited sample
  to 71.180000 s
  (3,139,038 samples at 44.1 kHz), matching its WAV export. FFmpeg is only a
  local verification tool, never an app dependency.
  Real Opus packets remuxed through the Ogg writer decode to 9,600 stereo samples.

### M4A (AAC)

- File › Export › M4A writes AAC-LC (stereo, 192 kbit/s, the rendered rate when it is
  44.1 or 48 kHz, else resampled to 48 kHz) in an MP4 container. Encoding is the
  browser's WebCodecs `AudioEncoder` (`mp4a.40.2`); the container is written by
  Mediabunny (MPL-2.0, unmodified), the library the video export already uses
  (`AudioSampleSource` into `Mp4OutputFormat`), loaded only on M4A export inside the same
  short-lived Worker as MP3, Ogg and FLAC (`apps/music/src/aac-encode.ts`).
- The option is shown only where `AudioEncoder.isConfigSupported` accepts that AAC
  configuration; elsewhere (Firefox has no AAC encoder) it is hidden, not disabled, as
  no reason helps the user: the other formats stay.
- The CLI has no M4A: Node has no WebCodecs and GladOffice ships no AAC encoder of its
  own (a WASM AAC encoder would be large and patent-encumbered for little gain over the
  CLI's MP3, FLAC and WAV).
- Acceptance: `music m4a is offered only where the browser encodes AAC`,
  `music m4a writes AAC in an MP4 container through Mediabunny`.

### FLAC

- `packages/music-core/src/flac.ts` (`@gladoffice/music-core/flac`, DOM-free, so the CLI
  uses it too) is our own Apache-2.0 encoder in TypeScript (no library, no WASM), loaded only on
  FLAC export, inside the same short-lived Worker as MP3 and Ogg. Its tests are
  `packages/music-core/tests/flac.test.ts`.
  The menu's FLAC is 24-bit stereo at the rendered rate; the encoder also writes 16-bit.
- The float render is quantised exactly as the WAV export (`encodeWav`: clamp to ±1,
  round to the nearest step, NaN as 0), so a FLAC decodes to the WAV's samples.
- Fixed-blocksize stream of 4,096-sample blocks. Per subframe the smallest of CONSTANT,
  VERBATIM, FIXED (orders 0–4) and LPC (windowed autocorrelation, Levinson-Durbin,
  quantised coefficients); Rice-coded residuals with a partition order search (RICE2
  when a parameter needs it). Per frame the smallest of independent, left/side,
  right/side and mid/side stereo. STREAMINFO is the only metadata block and carries the
  frame sizes, total samples and the MD5 of the PCM.
- Acceptance: `music flac writes a valid STREAMINFO with the PCM's MD5`,
  `music flac quantizes like the WAV export`, `music flac decodes bit-exactly in FFmpeg`
  (16 and 24 bits, 44.1 and 48 kHz: 1 sample, odd lengths, silence, full-scale noise, a
  tonal mix; `flac -t` too when installed; skipped without FFmpeg),
  `music flac compresses tonal audio and stays near the PCM size for noise`.

### Score PDF and image

The score prints as written, as the one score shows it (`layoutScore`, owner,
2026-10-25): sections in their order with their repeat signs and voltas, never written
out. File › Export › **Score exports include accompaniment** (a check item, on by default) is
the score's own Show accompaniment tracks toggle (One score): on, the auto tracks print
in the lighter ink as each bar plays the first time, the drum tracks on one percussion
staff; off, only the notes tracks print. VexFlow systems carry the page's staff names,
section names and chord symbols. `apps/music/src/score-export.ts`, loaded only on these
exports, draws the systems off screen with the editor's layout, so system breaks follow
the bars' natural widths as on screen.

- **Print spacing** (owner, 2026-10-25), for the PDF and images only; the editor spaces
  its staves from their content without measuring (Zoom and system spacing). Each system is drawn once with the editor's spacing, every mark is
  measured and given to its nearest staff, and the system is drawn again with each
  staff only as far from the next as their marks need (14 px clear, at least 36 px from
  bottom line to top line, room for the staff names), then trimmed to its marks. The
  PDF lays the systems out 2,000 px wide, so a staff is about 3.7 mm on A4 or Letter (a
  full score's rastral 8); the images use 900 px. Pachelbel's Canon (six staves, 114
  bars) prints on 6 Letter pages with three systems a page (18 staves), instead
  of 40 pages.

- **Fill and staff size** (2026-10-28, MCP test pass): printed systems fill the line,
  the last one too when its bars take at least 30 % of it (the editor keeps its last
  system natural below 70 %). A PDF of one or two staves a system (a melody, a lead
  sheet, a piano part) is laid out 1,400 px wide, a staff of about 5.3 mm; more staves
  use the 2,000 px above.
- **Labels above the first staff:** print spacing keeps room for the chord symbols over
  the first staff and, when a section starts in the system, for its boxed name above
  them, so the section name never covers the chord symbols or a staff name.
- **Command line and MCP** (`music_render`): the same export runs in jsdom, which has no
  canvas; VexFlow places its marks by measured text, so the CLI measures music glyphs
  from Bravura's own outlines (advance and bounding box, as a browser's canvas does)
  and words with the PDF's standard Times metrics. Without that, the key signature sat
  on the clef, dots and flags were misplaced and stems missed their noteheads.
- **Music glyphs as paths.** The Bravura text VexFlow writes is replaced by the glyphs'
  outlines (fontkit reads the Bravura WOFF2 the editor already serves from our origin),
  so neither file needs the music font. Characters Bravura lacks (a tempo's "= 96") and
  all other text stay text. Invisible hit areas (opacity 0) are not drawn.
- **PDF** (`pdf-lib`, the repository's PDF writer, with `@gladoffice/pdf-text`'s fontkit):
  vector pages, A4, or Letter where the locale's region uses it (US, Canada, Mexico,
  the Philippines, Chile, Colombia, Venezuela and Puerto Rico; `Intl.Locale` maximised
  from the browser's language). Margins 15 mm. Page 1 opens with the title (centred)
  and the composer (right) when set; systems never split across pages; each page
  number is centred at the foot. Text is real PDF text in subset Source Serif 4
  (`sfntBytes`, served from our font folder) with the GladOffice script fallback for
  characters it lacks, so the title is searchable and copyable.
- **Image:** File › Export › Score image (SVG)… and Score image (PNG)… write the whole
  score, as one tall image: the title and composer, then every system. SVG is vector
  with the music glyphs as paths; PNG is at 2× the layout size, less for a score so long
  that the image would pass 16 megapixels or 32,000 pixels in height (the browsers'
  canvas limits; Safari's area limit is the smallest). Both have a white paper
  background and black ink in either theme: document content never uses chrome tokens.
- Acceptance: `music score PDF lays the systems out on pages with title and page numbers`,
  `music score PDF uses Letter where the locale does and A4 elsewhere`,
  `music score PDF packs systems with print spacing`,
  `music score exports lay the score out as written, with or without accompaniment`,
  `music score PDF opens in pdf.js with its title in the text layer`,
  `music score image draws music glyphs as paths on white paper`,
  `music score PDF turns SVG paths, colours and transforms into PDF geometry`,
  `music score PDF fills the last system and prints one or two staves larger`,
  `music score keeps a section name above the chord symbols and staff names`,
  `music notation draws lyrics under the staff with hyphens and melisma lines`,
  `music render measures Bravura glyphs so the score keeps key signature, dots and lyrics`.

### Editor wiring

- File keeps Open the example song and Music library… and adds Import… plus an
  **Export submenu** (File › Export ▸; owner decision #38, 2026-11-14: the shared File
  menu has one level of submenus, `FileMenuItem.children`, as Docs' File › Export and
  Open with use, so the eleven formats leave the main list): MusicXML…, MIDI…, ABC…,
  WAV (16-bit)…, WAV (24-bit)…, MP3…, Ogg (Opus)…, M4A (AAC)…, FLAC (lossless)…, PDF
  score…, Score image (SVG)…, Score image (PNG)…, and last the check item **Score
  exports include accompaniment** (it applies to the three score formats only; the
  shared File menu's `checked` items are `menuitemcheckbox`). No disabled "Export" row
  serves as a heading any more, and a link item of the File menu (Music library…) is
  not underlined (`packages/ui/src/file-menu.css`). Test
  (`apps/music/tests/import-export.test.ts`): `File › Export is a submenu with every
  format and the accompaniment option`. A Chromium end-to-end test, `music editor exports FLAC, a PDF
score and score images`, checks each of the four downloads is non-empty and of its
  type. `exportFormats` exposes musicxml, mid, midi, abc, wav and supported compressed
  formats; `exportAs` captures bytes, and the menu writes through `context.exportFile`.
- `.midi` is the same format as `.mid` and saves back to itself (owner decision,
  2026-10-26): `exportAs('midi')` writes the MIDI bytes as `<stem>.midi`, and MIDI… writes
  `.midi` instead of `.mid` for a score opened from a `.midi` file. Acceptance:
  `a score opened from .midi exports MIDI as .midi`.
- Import uses `platform.files.open` with MusicXML, XML, MXL, MID, MIDI and ABC filters,
  without recording the source in recents. `context.openNew` receives a new unsaved
  `.gladmusic` file; without it, the converted score replaces the current score.
  Once a file is chosen, "Importing “tune.mid”…" (`importing`, a named step: the
  converters do not count their measures) shows in the status line's live region at once
  and paints before the conversion, which runs in a short-lived module Worker
  (`import-worker.ts`, the same converters; on the main thread where there is no Worker),
  with **Cancel** beside it as for an export (shell.md, Long actions). Cancel terminates
  the Worker and clears the status: no new tab opens, the current score and its undo
  history stay as they were, and no report or error shows. While an import or an export
  runs, another Import… or export starts nothing. Acceptance
  (`apps/music/tests/import-export.test.ts`): `a music import shows its step and Cancel
  leaves the score and its history unchanged`; (E2E, `e2e/web/music-long-actions.spec.ts`)
  `a music import shows its step and Cancel leaves the score unchanged`.
  Direct MusicXML/MXL/MIDI/ABC opens also convert on mount (an ABC file's first tune). Conversions use a fresh
  file id and the source basename with `.gladmusic`, so saving cannot overwrite
  the source's platform handle. Generic `.xml` stays Code & Text in the shell.
- Nonempty import or notation-export reports open a dismissible platform dialog:
  kind — part, measure: what, at most 50 entries plus the omitted count. Failures
  explain that the user can try another file or export format: "Could not import
  “tune.mid”: {reason}. Try another MusicXML, MIDI or ABC file." with the reason's own
  closing full stop dropped, so the sentence never ends in ".."; the stop of any script
  is dropped (`.`, `。`, `।`, `۔` and their kin; `dropFinalStop`), so a translated reason may
  end the way its language does. A `.gladmusic` file
  whose `format` is not `gladmusic` is refused as "it is not a GladOffice music file."
  (`notGladmusic`) rather than with the parser's field names. Tests
  (`apps/music/tests/import-export.test.ts`): `an import failure names every import
  format and has one full stop`; (`apps/music/tests/names.test.ts`) `a reason's closing
  full stop is dropped in every script`; (`apps/music/tests/mount.test.ts`) `a file that is not
  a GladOffice music file says so in plain words`.
- Shell, Home, PWA and desktop register musicxml, mxl, mid, midi and abc as music.
  MIME mappings include notation formats (`text/vnd.abc` for ABC) and MP3/Ogg.
  MusicXML and ABC are protected from extension-only renaming by the platform's
  text-format rules.

## Editor

`apps/music`, mounted in the page by `mountEditor(container, context) → EditorHandle`
(undo, redo, `saveFormats`, `exportFormats`/`exportAs` for WAV through
`context.exportFile`, `setLang`, `setTheme`, `setAi`). Every edit goes through
`applyMusicOps`; the editor's history holds the documents before and after each batch.

- **Score**: VexFlow 5 from `vexflow/core` only, with the Bravura font, one system per row
  of bars, laid out in the page's content box so no system runs past its edge. Every notes
  track has its own staff in each system (its clef chosen from its notes, its name at the
  start of each system, the beats of all staves lined up); clicking a staff edits that
  track. Auto tracks (pad, arpeggio, bass, drums) come from the chord symbols and are not
  on the staff in phase 1. Section names above their first bar, chord symbols above the
  beats. A bar that is one rest shows a whole-measure rest, hanging from the fourth line
  and centred. The score
  is document content: black on white paper in both themes. Systems render one per
  animation frame, and an edit re-renders only the systems it touched.
- **Schema 2 notation**: the score draws 32nds, 64ths, double dots, chords on one
  stem with accidentals per pitch, bracketed numbered tuplets and grace groups before
  their main note (a slash for acciaccaturas). Voices share a stave and formatter;
  voices 1 and 3 stem up and 2 and 4 down when there is more than one voice. Grace
  notes take no cursor time; tuplets use their sounding ticks. Selection addresses
  each voice separately, with note indices inside the voice.
- **Bar context**: each bar uses its section's effective key, time signature and tick
  length. Changes show cancelling key naturals and the new time signature; a pickup
  reserves proportionally less rhythmic space and does not introduce a time signature.
  Tempo marks use quarter-note BPM; ramps show rit. or accel. with a dashed line,
  continued over system breaks. Dynamics sit below, articulations and fermatas above;
  hairpins end at the next mark in any voice of that track, as in Schema 2, and continue
  across systems. Schema 3 marks: slurs as curves from note to note in their voice
  (above for stem-down and below for stem-up notes, nested ones further out, open ends
  continued at system edges); `hairpinText` as italic words below with a dashed line to
  the hairpin's end (continued over system breaks); new dynamics as their letters;
  tremolo slashes on the stem (a pair: strokes between the two stems); ornament signs
  above, with their accidental, and a trill's wavy line; pizz. and arco as text above;
  8va/8vb brackets with notes drawn an octave lower/higher; mid-bar tempos above their
  event; `words` in italics above and `rehearsal` boxed above the staff. Pedal marks use Ped. and * at the event's onset (change shows both).
- **Schema 4 notation**: the score draws voices 5 to 8 as voices 3 and 4 (odd voices
  stem up, even ones down, when the staff has more than one voice); staccatissimo and
  marcato with their own signs; an arpeggio as a wavy line before the chord (VexFlow's
  `Stroke`: a plain line for `up`, a line ending in a downward arrowhead for `down`;
  nothing for a single pitch); and a `pedalAt` mark under the staff at the x of its time,
  interpolated between the staff's neighbouring note starts (any voice), or the bar's
  end, as the playback cursor is. A notes track whose preset is a drum voice
  (`DRUM_PRESETS`) has a percussion staff: percussion clef, no key
  signature or accidentals, every note at its preset's place on the kit staff (One
  score) with the kit's notehead, a chord as one stroke. A bar longer than its time
  signature (a long `partial`) is laid out and filled by its own length.
  The score draws repeat barlines, volta brackets, segno, coda and jump texts.
- **Bravura** is `bravura.woff2` from `@vexflow-fonts/bravura` (SIL OFL 1.1), bundled as a
  hashed asset of our own origin and loaded only when the music editor opens. VexFlow's
  `Font.HOST_URL` (jsDelivr by default) is pointed at our origin before any render, and
  the font is loaded with an explicit URL, so nothing is requested from a third party.
- **Selection and keys** (in full: Note entry and editing): click a notehead to select
  that note (in a chord, that pitch only), click the stem to select the whole chord,
  Shift-click to extend to a range. ↑/↓ move the selected notes a step in the key; with
  Ctrl/⌘ an octave, with Shift a semitone. Number keys set the duration with **MuseScore's real defaults: 3 = 16th,
  4 = eighth, 5 = quarter, 6 = half, 7 = whole** (owner, 2026-10-23, through try-0a: the
  brief's list was one off). 1 = 64th and 2 = 32nd.
  `.` toggles one dot (including on 16ths and 32nds); a 64th refuses the dot and asks
  for a longer value. Imported double dots remain visible. `0` and Delete make a rest.
  S, < and > add a slur or hairpin (Editing marks). Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Ctrl+Y) undo and redo.
  The score is in the Tab order, then the chord symbols as one tab stop and the bar
  numbers as one tab stop (a roving tabindex: the stop is the last one focused, else the
  first selected bar, else the first; ←/→ and ↑/↓ move along the group, Home and End
  go to its ends, Enter or Space opens the chord or selects the bar), so a long score
  does not put hundreds of stops before the panel. Test
  (`apps/music/tests/editor.test.ts`): `chord symbols and bar numbers are one tab stop
  each and arrows move along them`. Alt+↑/↓ switches notes tracks at the same musical
  position, and ←/→ starts or moves note selection across bars. Shortcuts run only on
  the score surface or editor body; native controls keep Space and Enter activation. A
  pointer click (mouse, pen or touch) on a toolbar or palette button gives focus back to
  the score unless the button moved focus itself (a menu, a popover, the chord editor),
  so the note keys and Space work right after picking a value with the mouse; a button
  pressed with the keyboard keeps focus, so keyboard users tab on through the palette.
  Test (`apps/music/tests/editor.test.ts`): `a pointer click on a palette button gives
  focus back to the score, a keyboard press keeps it`.
- **Insert**: clicking a rest on the staff writes a note of the palette's value at the
  clicked pitch (the key signature's accidental applies) and selects the next event
  (Note entry and editing). N, which inserted a copy of the selected note, is retired.
- **Chords**: clicking above a bar opens its chord editor at that beat, with the diatonic
  chords of the key as suggestions; an unknown symbol is refused with a message.
  The toolbar's Add/Edit chord button and K open the selected bar and beat (beat 1
  for a bar selection); Escape closes the editor and returns focus to the score.
- **Bars and sections**: add, duplicate and delete from the toolbar and the bar's context
  menu; add, rename and delete sections; edit the form. The bar menu opens from a
  right-click on the staff or on the bar-number strip, and from a 500 ms touch press on
  the strip; it focuses its first item, ↑/↓ move through the items (wrapping), Home and
  End go to the first and last, Escape closes it and gives focus back to the score.
  The palette's "Shorter notes" menu (•••) closes on Escape and on a press outside it.
  Tests (`apps/music/tests/editor.test.ts`): `the bar menu takes arrow keys, Home, End
  and Escape, and opens from the bar-number strip and a touch press`, `Shorter notes
  closes on Escape and on a press outside`.
- **No native tooltip on the score**: the score surface carries the keyboard summary
  (`keyboardShortcuts`) as its accessible description (`aria-describedby`), not as a
  `title`, so no tooltip covers the staff while notes are placed. Test
  (`apps/music/tests/editor.test.ts`): `the score has no tooltip and describes its keys
  to assistive technology`.
  Bar toolbar actions use the explicitly selected bars and are disabled without one;
  with a range of bars selected each acts on the whole range, as one undo step: Add bar
  adds as many empty bars after it, Duplicate copies it as a block after it
  (`duplicate_bar` with `toBar`; a range across sections copies each section's part),
  Delete removes every bar of it. The selection is kept: after Add bar or Duplicate it
  is the new bars, after Delete the bar that took the range's place (the last bar when
  the range ended the score). With bars selected, Delete, Backspace, 0 and the palette's
  rest button clear them as Ctrl/⌘+X does (`clear_bars` with the chord symbols, every
  notes track), without copying. Tests (`apps/music/tests/editor.test.ts`): `the toolbar's
  bar commands act on the whole selected range and keep a selection`, `Delete clears the
  selected bars as cut does, without copying`.
- **Toolbar on narrow screens**: at 760 px and below the toolbar hides its text labels,
  so every toolbar button also carries an icon (16 px inline SVG, like the rest of the
  toolbar). A button whose label is hidden keeps its translated label as its accessible
  name (`aria-label`) and its translated tooltip.
- **Panel**: per track the preset, every preset parameter (sliders), gain, pan, reverb send,
  mute and solo, as compact mixer rows with the rest behind Track settings, and a section's
  level and mute through Mix for (Tracks in the panel); the master (reverb, drive, gain, limiter, and "Gentle compression" with
  its amount, a slider shown while it is on; turning it off stores 0, turning it on
  stores the default 1); song settings (title,
  composer, key, time signature, pickup, Show tempo on the score, the changes at the
  selected bar); the Marks tab (Editing marks). The Tracks tab adds, deletes, copies and
  reorders tracks (Tracks in the panel).
- **Transport**: a Play/Pause toggle, a separate Stop button, loop, a position scrubber, the metronome and count-in
  (Metronome in the transport), the tempo (a BPM field). A score that makes no sound
  (no note in any notes track, and no accompaniment: no drum track and no chord symbol)
  neither plays nor exports audio: Play and the audio exports (WAV, MP3, Ogg, M4A, FLAC)
  say "There are no notes to play yet." (`nothingToPlay`) in the status line instead of
  running seconds of silence. Tests: `an empty score says so instead of playing silence`
  (`apps/music/tests/editor.test.ts`), `an empty score exports no silent audio`
  (`apps/music/tests/import-export.test.ts`). Playback renders in a
  module Worker (same origin, `worker-src 'self'`) and plays through
  `AudioBufferSourceNode`s (Progressive playback below). After an edit the next render
  replaces the audio; playing continues from the same place, in the loop too. Render and Worker failures stop playback, clear the busy state, reject pending
  sample requests and WAV exports, and show a message explaining how to retry; out-of-range
  numeric settings block synthesis while the score stays open for correction.
  Play and Space toggle playback and pause. The toggle's icon, tooltip and accessible
  name change between Play and Pause. Pause silences every current and scheduled source
  and metronome click, keeps the exact position, and leaves the cursor visible and
  draggable; Play resumes from that cursor. Stop returns to the song's start, or the
  active loop's start, and leaves the cursor visible and draggable there too.
  Pause, Stop and disposal cancel Play even while it awaits audio activation or the first render.
  Tests (`apps/music/tests/player-progressive.test.ts`): `music player pauses at its
position and resumes without overlapping sources`, `music player pause cancels pending
playback and count-in`; (`apps/music/tests/player.test.ts`): `music player cancels Play
waiting for audio activation (pause)`. Browser tests (`e2e/web/music.spec.ts`): `music Play and Space
pause and resume from the visible draggable cursor`, `music Stop leaves a draggable
cursor at the song or loop start`.
- **Selecting bars**: a strip of bar numbers runs above each system. A click on a bar
  number, or on a bar's empty area (away from every staff), selects that bar;
  Shift-click extends to a range; dragging along the strip selects the bars it crosses.
  Selected notes count as their bars. Notes and bars are never selected at once (owner,
  2026-10-25): selecting a note clears the bar selection, and selecting bars clears
  the note selection.
- **Clearing the selection** (owner, 2026-10-25): Escape, a press on an empty part of
  the page (outside every bar: the margins, the title, the space beside the systems)
  and a second plain click on a bar that is already selected clear the note and bar
  selection.
- **Loop**: a toggle in the transport (tooltip: loop the selected bars, or the whole song
  when no bar is selected). The loop range is its own state, not the selection (owner,
  2026-10-25): turning Loop on takes the selected bars (selected notes count as their
  bars), or the whole song when nothing is selected. Afterwards clearing the selection
  or selecting notes leaves the loop where it is; a new bar selection while Loop is on
  moves the loop to those bars; an edit keeps it playing where it is (the same bars, the
  whole song growing with it). Turning Loop off removes the loop and its band. The
  looped bars show a band in the loop colour (`--music-loop`) along the top of the
  bar-number strip, above the staff, with rounded ends at the loop's first and last
  bar and a tooltip naming the bars; the selection keeps its own highlight. The score
  shows the form as written (One score), so a bar plays where the form first has it,
  and a range ends at its last bar's first time after that.
  Tests (`apps/music/tests/loop.test.ts`): `loops the selected written bars where the
form first plays them`, `loops the whole song when no bars are selected`, `wraps
playback inside the loop`, `maps a playing time to the written bar of the current pass`;
  (`apps/music/tests/editor.test.ts`) `the loop keeps its bars when the selection is
cleared and follows a new bar selection`, `a note click clears the bar selection and a
second click on a selected bar clears it`.
- **Playback cursor**: a line at the current position once Play, Pause, Stop or a seek
  establishes it, including while paused or stopped at zero. A newly opened score
  keeps the initial note-entry surface clear until the transport is used.
  Seconds map through `beatAt` and
  each expanded bar's `start` and `beats`; loop endpoints map back through `secondsAt`,
  including tempo ramps, fermatas, pickups and meter changes. VexFlow lines the staves' notes up by
  time, so every staff's note starts make the bar's time grid; a whole-bar rest is drawn
  centred and is left out of it; beat 1 of a bar with no note is where the notes start.
  Playback expands repeats; the cursor stands on the written bar of the current pass.
  During the sound tail it stays at the end of the last bar, including when paused.
  Tests: `at beat 1 of every bar the cursor is at the bar first note`,
  `keeps the cursor at the last bar during the sound tail`.
  Initial note-entry regression (`e2e/web/music-entry.spec.ts`): `writes a melody by
clicking, drags a note, adds a chord note, deletes and undoes`.
- **Check**: issues are listed under the score and their bars are marked. The status
  line's issue count is a button whose accessible description is the full list (the
  same text as its tooltip), so keyboard and screen-reader users reach it; a pitch
  outside an instrument's range is written as a note name ("Pitch E9 is outside
  Electric piano’s range A0–C8."), sharps for black keys. Test
  (`apps/music/tests/editor.test.ts`): `the issue count is a button that describes
  every issue, with note names`.
- **Problems list** (owner decision #26, M-N7, 2026-11-14): the count opens a list
  (a popover above the status line, `aria-expanded` on the count) with one row per
  issue in the same words. A row with a place goes there and closes the list: an issue
  that names a note selects that note (switching to its track), one that names a bar
  selects the bar, and the score scrolls it into view; an instrument or mix setting out
  of range opens the panel's Tracks tab, a master or reverb setting its Master tab.
  Escape and a press outside close the list. Test (`apps/music/tests/editor.test.ts`):
  `the problems list opens from the count and a row selects its note or bar`.
  Issues carry structured code parameters and keep English fallback text for agent
  callers; both issue tooltips use the current dictionary, including locations and
  numeric ranges. Existing warnings, chord errors and full-score hints also follow
  live language changes. Overlays clamp to an 8 px viewport margin, flip above their
  anchor when needed and scroll internally when taller than the viewport.
- **Theme and language**: chrome takes the tokens and `--kind-music*`; 21 languages, live.
  Selection, cursor, loop, bar-number, issue and chord-hover feedback use semantic
  light/dark tokens; the paper, notation ink and paper edge stay fixed.
- **AI**: the toolbar entry opens the shell's shared agent dock through the music
  agent surface (see Agent surface).

### Progressive playback

Opening a long piece (the library's Canon: 4.5 minutes, six tracks) or changing a
track's instrument used to mean seconds of silence after Play: the Worker rendered the
whole piece before the first sample played. Now:

- **Preloading.** The player asks the Worker for the data files of the score's presets
  (`loadDataFor`) as soon as the score opens and as soon as a preset changes, before the
  render's debounce and before Play.
- **Quick or progressive.** The Worker renders at once (`MusicRenderer.update`) when
  that is little work: at most 20 s of new segments, and a patch of the last render or a
  piece of at most 20 s. Anything bigger renders progressively
  (`MusicRenderer.progressive`): chunks in time order, the first one 1 s long, doubling
  up to 8 s, each posted as soon as it is ready. The Worker takes up newer requests
  between chunks, so an edit or a seek does not wait for a whole render.
- **Exact chunks.** A progressive render from the start adds the segments in the same
  order as the full rebuild (by start, then track order), runs the reverb on from its
  state and the compressor on from its detector state, so every chunk equals the same
  slice of `update`'s output to the bit. After its last chunk the renderer holds the
  same state as after `update`, so later edits patch it (Incremental rendering).
- **From the play position.** When playback wants sound later in the piece (Play after
  a seek, an edit while playing), the Worker first renders from there: the reverb and
  the compressor start at rest 1.5 × the reverb's tail plus 1 s earlier, which matches
  the full render to below −90 dB, like an incremental edit. It then renders the whole
  piece exactly from the start, which replaces those samples; WAV and the other exports
  always wait for the exact render. Within that warm-up of the start, it renders from the
  start.
- **Playing chunks.** The player plays as soon as the render covers 0.5 s from the play
  position (with a loop: the whole loop), one node per chunk, scheduled back to back on
  the context's sample clock (the `AudioContext` runs at the render's 44.1 kHz, so they
  join sample for sample). A finished render plays from one buffer. A new render takes
  over from the old audio at the same place once it covers the playhead; until then the
  old audio plays on.
- **Feedback.** While Play is on and there is no audio at the play position yet (the
  first render, an instrument change, a seek far ahead, a render that falls behind),
  the Play button shows a busy state: a spinner, `aria-busy`, and the label and name
  “Preparing sound…”. Sound starts by itself when it is ready; pressing the button
  again pauses at the pending position. Play is never silent without this indication.
- **Targets.** From Play to sound under 300 ms with the data files cached, and under
  about 1 s on first use (Performance).

### Seeking

- **Scrubber.** The transport has a position slider (`role=slider`, name “Playback
  position”, `aria-valuetext` “m:ss of m:ss”) next to the clock, which shows the elapsed
  and the total time. Clicking or dragging it seeks; Left and Right (or Down and Up)
  step 1 s, Page Down and Page Up 10 s, Home and End go to the start and the end.
- **Dragging the cursor.** In the score the playback cursor line has a grab handle a
  few pixels wide; dragging it along a system moves the position to the bar and beat
  under the pointer (the inverse of the cursor's grid, `tickAtX`), and the seek happens
  on release. The bar-number strip, where a click selects bars, is above the staves and
  keeps its rules. A bar the form plays more than once seeks to the
  time it plays nearest to the current position.
  While dragging, a small translated label near the pointer shows the destination's
  written bar number and whole beat (1-based, in that bar's meter), for example
  “Bar 12 · beat 3”. It follows the same time mapping and loop clamp as the released
  seek, updates as the pointer moves and disappears on release. The grab handle stays
  13 px wide with its existing height. Browser test (`e2e/web/music.spec.ts`):
  `music cursor drag shows the destination bar and beat near the pointer`.
- **Seeking while playing** continues from the new place; **seeking while stopped** sets
  where Play starts, and the cursor shows there. Stop still returns to the start (or
  the loop's start), keeping the cursor visible and draggable. Inside an active loop
  a seek is clamped to the loop.
  A seek stops and disconnects every source of the previous playback, including
  chunks scheduled ahead and sources awaiting a render handover. Repeated seeks and
  late render replies keep only the latest position playing; Stop silences all
  current and scheduled sources. Finished sources are disconnected and released.
  Tests (`apps/music/tests/player-progressive.test.ts`): `music player seeks without
overlapping sources after rendering ahead`, `music player keeps only the latest seek
while a render is pending`, `music player cancels every source during a render
handover (stop)`, `music player releases each chunk only after it ends`, `music player
keeps count-in and loop clicks audible and silences them on seek and stop`.
  Browser test (`e2e/web/music.spec.ts`): `music scrubber replaces all previous audio
and Stop silences every source`.
- **Rendering.** A seek to a place the render does not cover yet asks the Worker to
  render from there first (Progressive playback), so sound starts there about as fast as
  from the start.

### Note entry and editing

Writing a melody is as direct as in Flat (owner, 2026-10-25): pick a value, click the
staff, and the next place is ready for the next note. Every action is one batch of existing ops
(`set_note`, `delete_note`, `transpose`, `add_tuplet`, `remove_tuplet`, `add_bar`), so it is one
undoable step in the history the agent shares (`apps/music/src/entry.ts` builds the
batches; each op is tried on a scratch copy so the next op addresses what the previous
one left).

- **Note palette**: a strip under the toolbar, always visible : the voice (1 or 2), whole, half, quarter, eighth and 16th notes, a small
  overflow menu with the 32nd and the 64th, the dot, the rest, the tie, the triplet and
  a speaker toggle for play on entry. Every button has a translated name and a tooltip
  with its key, and sharp and flat buttons. The palette holds the **input value** (a
  quarter at the start); selecting a note shows its value.
- **Palette buttons act on the selection** (owner, 2026-10-25): a value button with
  notes selected changes every selected note to that value by the bar-integrity rules
  below (a range is written again from its first event, each event with the new value:
  shorter leaves rests where the range was, longer consumes what follows, a note
  crossing the bar line is split and tied); with a rest selected it splits the rest
  (Rest + value); with nothing selected it only sets the input value for the next
  entry. The dot, rest, sharp and flat buttons likewise act on the selection when there
  is one (the dot toggles on the first selected event's value and applies it to all).
- **Rest + value**: with a rest selected, picking a value splits the rest into rests of
  that value, in the meter's beat groups: a beat in simple meters, a dotted quarter in
  6/8, 9/8 and 12/8. A value shorter than a group fills each group and leaves its
  remainder as the largest rests (a quarter in 6/8: quarter, eighth, quarter, eighth); a
  longer value starts on a group. A value as long as the rest (or longer) leaves it: a
  whole rest with a whole note stays one whole rest.
- **Ghost note**: with a rest selected (input mode), hovering over the staff at a rest
  of the edited voice (or, with a note selected, at that note away from its heads) shows a translucent note of the input value at
  the line or space under the pointer, with ledger lines as needed and a small pitch
  label ("E5"). The key signature's accidental applies.
- **Click to write**: the first click on a rest selects it (input mode, as in Flat);
  with a rest selected, a click at a rest writes a note of the input value there, at
  the ghost's pitch. On touch the first tap on a rest selects it and a second tap on
  that selected rest writes (owner decision #8, M-D19, 2026-11-14): a tap on any other
  rest only selects that one, so a stray tap while scrolling or browsing a piece never
  writes a note; after a note is written the next rest is selected (auto-advance), so
  a tap there writes the next note. What is left of the rest becomes rests of the input value in the
  meter's groups, and the next event is selected (**auto-advance**), normally a rest of
  the same value, so the user clicks note after note. Shift-click extends the selection
  instead.
- **Chord note**: with a note selected, a click above or below it (not on a head) adds
  that pitch to its chord. Shift+A–G does the same with the letter nearest above the
  note. On touch, a long press (500 ms) at a note's column adds the chord note.
- **Drag to change pitch**: any written note can be dragged up or down without being
  selected first; a ghost with the pitch label follows, and the drop moves the note by
  diatonic steps in the key with `move_notes {steps}`, so a chromatic note keeps its
  offset from the key signature. Dragging a notehead of a chord moves that pitch only
  (`move_notes` with the ref's `pitch`); dragging its stem, or a head while the whole
  chord is selected, moves the whole chord.
- **Single notes in chords** (owner, 2026-10-25): a click on a notehead of a chord
  selects that note (pitch) only; a click on the stem selects the whole chord; the
  rubber band and Shift-click select whole events, as before. On touch a tap on a head
  selects that note, and a second tap on the same head widens the selection to the
  whole chord. With one chord note selected: Delete, Backspace and 0 remove only that
  pitch (`delete_note {pitch}`; the last pitch left becomes a rest as before); ↑/↓ (and
  Shift, Ctrl/⌘, the accidental keys) and dragging move only that pitch (`move_notes`
  with `pitch`; a key move steps over the chord's other pitches instead of landing on
  them); copy and cut take that pitch as a one-note clip (a cut removes only that
  pitch). With the whole chord selected, Delete makes a rest and the moves transpose the
  chord, as before. Alt+Shift+↑/↓ moves the selection to the next higher or lower note
  of the same chord (from the whole chord: its top or bottom note). Ctrl/⌘+↑/↓ already
  moves the selection an octave (MuseScore's binding) and Alt+↑/↓ switches tracks, so
  the chord walk takes Alt+Shift. The status line names the selected pitch. Every edit
  is one undo step. A move (keys, the accidental buttons, a drag) that would take a note
  from inside its instrument's range (the preset's `range`) to outside it is refused with
  "That note would be outside the playable range." (`pitchOutOfRange`) and changes
  nothing; a note already outside may still be moved, so it can be brought back. Test
  (`apps/music/tests/editor.test.ts`): `a move out of the instrument's range is refused
  with a message`.
- **Bars always stay full** (Bar integrity): Delete, Backspace and 0 turn the selected
  notes into rests of the same length. A shorter value leaves rests (in the meter's
  groups); a longer one consumes the following notes and rests. A note that would cross
  the bar line is split there and tied into the next bar, as many bars as it needs.
  Writing or lengthening past the last bar of the last section adds a bar, in the same
  step.
- **Keyboard** (the score focused; a key with Ctrl/⌘ or Alt is left to the browser
  unless listed):

  | Key                              | Action                                                                                                                                                                                   |
  | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | 1–7                              | input value, MuseScore's numbers: 1 = 64th, 2 = 32nd, 3 = 16th, 4 = eighth, 5 = quarter, 6 = half, 7 = whole                                                                             |
  | .                                | dot on / off                                                                                                                                                                             |
  | A–G                              | write that note at the selection (a rest: the input value; a note: its pitch only), in the octave nearest the previous note, then advance                                                |
  | Shift+A–G                        | add that letter's pitch to the selected note's chord, the nearest above its top note (MuseScore)                                                                                         |
  | ↑ / ↓                            | move the selected notes a step, diatonic in the key (owner, 2026-10-25; MuseScore's ↑/↓ move a semitone, here that is Shift+↑/↓); Ctrl/⌘ an octave; the new pitch sounds (play on entry) |
  | # (or + or =) / -                | sharpen / flatten by a semitone. MuseScore's `b` is not used: B is a note name here, so - flattens                                                                                       |
  | ← / →                            | select the previous / next note or rest, across bar lines; Shift extends the selection                                                                                                   |
  | Alt+Shift+↑ / ↓                  | select the next higher / lower note of the same chord (from the whole chord: its top / bottom note)                                                                                      |
  | 0, Delete, Backspace             | rests of the same length; with one chord note selected, only that pitch goes                                                                                                             |
  | T                                | tie to the next note (a rest there takes the pitch; a different pitch is refused); again unties                                                                                          |
  | Ctrl/⌘+3, R                      | triplet from the selected event, as in MuseScore; inside a triplet, back to plain notes. Browsers may keep Ctrl+3 for their tabs, so R does the same                                     |
  | V                                | switch the voice (1 / 2)                                                                                                                                                                 |
  | L                                | write lyrics from the selected note (Lyrics entry)                                                                                                                                       |
  | K                                | add or edit the chord symbol at the selected beat (MuseScore: Ctrl/⌘+K, which browsers keep; C, the app's old key, is now a note name)                                                   |
  | S, <, >                          | slur, crescendo, diminuendo (Editing marks)                                                                                                                                              |
  | Ctrl/⌘+Z, Ctrl/⌘+Shift+Z, Ctrl+Y | undo, redo                                                                                                                                                                               |
  | Ctrl/⌘+=, Ctrl/⌘+−, Ctrl/⌘+0     | zoom in, zoom out, fit width & height; Ctrl/⌘+Alt+1 100 % (Zoom and system spacing)                                                                                                      |
  | Space                            | play / stop                                                                                                                                                                              |
  | Escape                           | clear the note and bar selection                                                                                                                                                         |
  | Ctrl/⌘+A                         | select every bar (never the page's text)                                                                                                                                                 |

  The keys follow MuseScore's conventions without an input mode (owner, 2026-10-25);
  mouse and touch stay Flat-style and modeless. With nothing selected, → and A–G start
  at the first event of the track.
  The view follows the selection: whenever the selected event changes (a click, ←/→, an
  entry advancing to the next event) or a bar selection starts, the score scrolls just
  enough (`block: 'nearest'`, smooth unless reduced motion) to show the selected event
  (for bars, the first selected bar). The playback cursor scrolls only when it reaches
  another system, so the two never fight over the same moment. Test (`apps/music/tests/ui2.test.ts`):
  `the score scrolls the selected event into view when the selection moves`.
  Undo and redo (Ctrl/⌘+Z; Ctrl+Y, Ctrl/⌘+Shift+Z) work wherever focus is in the
  editor, not only on the score: after a toolbar or panel button, a menu or a click on
  an empty part of the page, as the Undo and Redo buttons do (owner report, 2026-11-11).
  A text field (a track name, the chord symbol) keeps them for its own text. Test for
  Ctrl/⌘+A (`apps/music/tests/editor.test.ts`): `Ctrl or Command A selects every bar`.
  N (insert a copy) is retired: auto-advance and A–G cover it.
  **Keyboard shortcuts help** (owner decision #26, M-N9, 2026-11-14): a "?" button at
  the end of the toolbar ("Keyboard shortcuts") opens a popover that lists the keys, one
  row per entry of the `keyboardShortcuts` summary (the text the score gives assistive
  technology, split at its semicolons, Latin, CJK or Arabic), so the keys are reachable
  by keyboard and touch; Escape and a press outside close it. Test
  (`apps/music/tests/editor.test.ts`): `the toolbar's ? button lists the keyboard
  shortcuts`.

- **Selection**: click a note, Shift-click to extend, or drag a box over the staff
  (rubber band, mouse and pen) to select the notes of one voice it touches. The
  selection can be deleted and transposed. Ctrl/⌘+C, X and V copy, cut and paste
  (Clipboard): a copy writes the JSON clip (`application/vnd.gladoffice.music-clip+json`,
  also as plain text) and its MusicXML (`application/vnd.recordare.musicxml+xml`); a
  cut is the copy and `delete_notes` in one step; a paste reads our JSON, else MusicXML
  from another application, else the editor's last copy, and runs `paste` at the
  selected event (a bars clip at its bar). Selected bars without notes copy as a bars
  clip of every notes track. A paste that runs past the end of the section keeps what
  fits and says so in the status line: "The paste stopped at the end of the section;
  the rest of the clip was left out." (`pasteCut`). Test
  (`apps/music/tests/editor.test.ts`): `a paste cut at the end of the section says what
  was left out`. These shortcuts reach the native clipboard in Chromium,
  Firefox and WebKit and return keyboard focus to the score after the operation.
  **Paste as new bars** (owner decision #26, M-N4, 2026-11-14): Ctrl/⌘+Shift+V and the
  bar menu's "Paste as new bars" insert the clip as new bars after the selected bar (the
  last bar of a bar range, the selected note's bar, the bar the menu opened on) instead
  of writing over what is there. As many empty bars as the clip needs are added (a bars
  clip: its bar count; a notes clip: its length over that bar's length, rounded up) and
  the clip is pasted into them from their first beat, as one undo step (`add_bar` ops,
  then `paste`); the new bars are selected. This is how "copy these bars to the end" is
  one step. The paste op's own `insert` mode is not used for it: it inserts before a
  bar and cuts a notes clip at the bar line. The menu item reads the system clipboard
  where the browser lets it (`navigator.clipboard.readText`), else the editor's last
  copy; with nothing to paste the status line says "Copy notes or bars first, then paste
  them." (`pasteNothing`). Test (`apps/music/tests/editor.test.ts`): `paste as new bars
  inserts the clip after the selected bar instead of overwriting`.
- **Second voice**: the palette's voice toggle (and V) edits voice 2 of the staff. A
  bar without voice 2 offers a full-bar rest there to write into; clicking a note of the
  other voice switches to it.
- **Play on entry**: a written, chorded, dragged or moved note sounds for 0.6 s with the
  track's instrument (rendered in a separate render Worker from a one-beat score). The
  speaker toggle turns it off; the choice is kept per browser in
  `localStorage['gladoffice-music-play-on-entry']` (`on` / `off`, wrapped in try/catch).
- **Phone layout**: at 760 px and below the side panel is a bottom sheet that starts
  collapsed to its tab strip, so the score gets most of the screen; a tab, its handle
  (an expand button with `aria-expanded`) or the Marks button opens it, up to 60 % of
  the height, and the handle collapses it again.
- **Desktop: select first, kept** (owner decision #8, M-N12, "try first, then pick with
  evidence", 2026-11-14). Both rules were tried against the review's observations
  (the Alpha music usability review of 2026-11-13, findings 1.2, 1.6 and 8.3) as
  scenarios on the one rule
  function the score uses (`restClickWrites`, `apps/music/src/entry.ts`):
  - writing a first melody of n notes by mouse: "first click writes" takes n clicks,
    "select first" n + 1 (one click more, once, and the status line names the selected
    rest at once);
  - selecting a rest to split it (Rest + value), to paste at it, to set its chord beat
    or to start a Shift-click range: "first click writes" cannot select a rest with the
    mouse at all (every click writes), "select first" takes one click;
  - a click on a library piece only to look at it or start playback there: "first click
    writes" changes the piece (the edit 8.3 saw on touch), "select first" does not;
  - the second note landing at the wrong pitch (1.2) came from the banner moving the
    staff, fixed by the overlay banners, not from the rule.
  So the desktop keeps "the first click selects, a click at a rest then writes": one
  extra click per melody against a mouse that can never select a rest and accidental
  edits. Test (`apps/music/tests/entry.test.ts`): `a click at a rest writes only once a
  rest is selected; on touch only a second tap on the selected rest writes`.
- **Touch**: tap to select, tap the selected rest again to write, drag a note to move it (the page does not scroll
  while a note is dragged), long press for a chord note. The palette wraps on narrow
  screens and its buttons keep at least the control height.
- **Hit areas**: on a desktop pointer every control is at least 24 px in its smaller
  dimension and the standard ones 28 px: the bar-number strip 24 px high with 11 px
  numbers, chord symbols at least 24 × 24, track names, the play-order chips' remove
  buttons, sliders and the scrubber 24 px, Mute and Solo 28 × 28, the drum steps 24 px
  high, chord and expression chips, the Sound disclosure and checkbox and radio rows
  28 px, the playback cursor's handle 24 px wide. Every select in the editor, the
  Transpose popover's Interval included, has the panel's select style (28 px). On a
  coarse pointer (`@media (pointer: coarse)`, one block at the end of `music.css`)
  the toolbar and palette tools, panel tabs, toggles, chips, steps, selects, fields,
  menu rows and the bar-number strip grow to 44 px. Test
  (`apps/music/tests/theme.test.ts`): `music controls meet the desktop hit-area sizes
  and grow to 44 px on touch`.

Tests (`apps/music/tests/entry.test.ts`): `splits a rest into rests of the picked value
by the meter's beat groups`, `a value as long as the rest leaves it`, `writes a note
and selects the next rest of the same value`, `adds a bar when writing past the last
bar`, `adds a chord note above or below the selected note`, `steps through the notes of
a chord`, `a shorter value leaves
rests and a longer one consumes what follows`, `writes into voice 2 of a bar that has
none yet`, `a value for a selected range rewrites
each event with it, bars staying full`, `a note crossing the bar line is split
and tied`, `drags a note by diatonic steps in the key`, `ties to the next note and
fills a rest after it`, `maps keys to entry actions`, `picks the octave nearest the
previous note`; (`apps/music/tests/editor.test.ts`) `keyboard-only entry writes a
melody end to end and every action is one undo step`, `arrows move the selected note
and the selection, palette buttons act on the selection`, `copies, cuts and pastes the
selection through both clipboard types`, `a single chord note is deleted, moved and
copied alone, the whole chord as before`, `the palette has labelled
buttons and remembers play on entry`; (`e2e/web/music-entry.spec.ts`) `writes a melody
by clicking, drags a note, adds a chord note, deletes and undoes`, `music Ctrl+Z and
Ctrl+Y undo and redo wherever focus is in the editor, except in a text field`
(`e2e/web/music-track-names.spec.ts`), `a click on a chord's
head selects that note, the stem the chord; an empty click clears; the loop band
stays`.

### One score

The score has one view, always editable (owner, 2026-10-25; it replaces the Full and
Melody score toggle). It shows the form as written, with repeat signs, voltas and
jumps; repeats are not written out, and playback still expands them.

- **Notes tracks** are drawn and edited as described in Note entry and editing.
- **Accompaniment** (auto tracks: pad, arpeggio, bass and drums) is drawn in the same
  score from the arranger's events (`arrange()`): each written bar shows what the form
  plays the first time it reaches that bar; a bar the form never plays is rests.
  Simultaneous notes are one chord; a note lasts until the next one starts, the bar line
  splits it with a tie (kept only into the bar that follows in the written score), and
  lengths that are not one note value are written as tied notes. A staff whose notes go
  both well below and well above middle C (lowest under G3 and highest over E4,
  spanning more than two octaves) is a grand staff, split at middle C; otherwise the
  clef follows the range. The drum tracks merge onto one percussion staff, labelled
  Drums, with a percussion clef and no key signature: kick on the bottom space (F4),
  snare on the third space (C5), hi-hat above the top line (G5) with an x notehead, ride
  on the top line (F5) and crash above the staff (A5) with x noteheads; another drum
  preset sits on E5.
- Accompaniment staves use a lighter **document ink** (`#5c5c5c`, fixed, not a chrome
  token), so the score and its exports look the same in both themes.
- Changing chords, patterns or the form redraws the accompaniment at once.
- Clicking an accompaniment note selects its bar and shows a hint: "Generated from the
  chords and pattern. Change the chords or the pattern, or convert this track to notes to
  edit it." The hint offers **Convert to notes**, which runs the core `freeze_track` op
  (the drum kit freezes every drum track), one undo step.
- **Show accompaniment tracks**: a toolbar toggle, on by default, hides or shows the
  accompaniment staves. It is remembered per document in this browser
  (`localStorage['gladoffice-music-accompaniment:<file id>']`, `on` / `off`, wrapped so a
  blocked storage only loses the memory); the old `gladoffice-music-view:<file id>` key
  is no longer read. The editor exposes the state (`EditorHandle.showAccompaniment()`)
  for the PDF and image export.
- A score with only auto tracks just shows them.
- Systems break by the page width and never run past the page.
- Tests (`apps/music/tests/full-score.test.ts`): `music score draws auto tracks with the
arranger's pitches at each written bar's first pass`, `music score merges drums onto one
percussion staff`, `music score respects silenced bars and ties held chords`, `music score
fits every system in the page`, `music score hides accompaniment when the toggle is off`;
  `music editor shows accompaniment by default and remembers the toggle per document`
  (`apps/music/tests/mount.test.ts`).

### New song

New Score opens a starter, not an empty page (owner, 2026-10-23): eight bars in C major,
4/4, chords C – G – Am – F twice, the default pad, arpeggio, bass and drum tracks
playing, and an empty melody track, so Play makes music at once and only the melody is
left to write (`apps/music/src/starter.ts`). While no notes track has a note, a banner
says so and offers **Open the example song** and **Music library…**. This banner and
the Suggest chords banner lie over the top edge of the score area instead of taking a
row above it, so the staff never moves under the pointer when one appears or goes (the
first note written removes the empty-melody banner). Tests: `starts a
new song from a starter that plays: chords and accompaniment, no melody`
(`apps/music/tests/mount.test.ts`), `the melody and suggestion banners overlay the score
instead of pushing it down` (`apps/music/tests/ui2.test.ts`).

- **One name** (owner decision #38, 2026-11-14): a new document is "Untitled song" in
  the tab (the shell's `untitled_music`), the page title and the saved file
  (`untitledTitle`); "score" is not used for it. A song not yet saved as a file of its
  own (a new song, an import, a library piece, the example song) reports its tab name
  without the extension, as a new document in the other editors is named ("Canon in D",
  "tune"); an opened or saved `.gladmusic` file keeps its file name, extension included
  (shell.md, Tabs › Names). Saving still writes `<name>.gladmusic`. Test
  (`apps/music/tests/mount.test.ts`): `an unsaved song's tab name has no extension, an
  opened file keeps its file name`.
- **The example song** is Pachelbel's Canon from the music library (owner, 2026-10-25;
  `classical-pachelbel-canon`, fetched through `@gladoffice/music-library/files` from our
  own origin when asked for, never bundled). It opens in its own tab named after its
  title, unsaved; a failed fetch says so and leaves the editor as it was. New documents
  still start from the C major starter. The File menu keeps **Open the example song**.
- **Music library**: the toolbar has a library button (label "Library", tooltip "Open a
  piece from the music library") beside the File menu, which asks the shell for the
  library view as File › Music library… does. Home's Music card opens that view
  through its piece-count button (music-library.md, Shell). The toolbar icon lives
  beside its only user in `apps/music/src/music-library-icon.ts`.

### Tracks in the panel

The Tracks tab manages the tracks with the core track ops (Tracks), each one undoable
step (owner, 2026-10-25):

- **Add**: at the top of the tab, above the tracks (owner, 2026-11-14, #27: a long track
  list no longer hides it at the bottom), "New track" (Notes, or an accompaniment role: Pad,
  Arpeggio, Bass line, Kick, Snare, Hi-hat) and "Instrument" (Default instrument, or any
  preset) and **Add track** run `add_track` (`kind`, `role`, `drum`, `preset`). A new
  Notes track gets the next free numbered name ("Melody 2", "Melody 3": the stored
  English name, shown translated with its number), becomes the edited track with its
  first event selected, so the score scrolls to its staff. Typing a letter on a track
  whose instrument's range centres below middle C (cello, bass instruments) starts near
  that centre rather than in the treble octave. Test (`apps/music/tests/ui2.test.ts`):
  `a new notes track gets a numbered name, is selected and starts in its instrument's
  octave`. Test (`apps/music/tests/ui2.test.ts`): `Add track sits at the top of the
  Tracks tab, above the tracks`.
- **Mixer rows** (owner, 2026-11-14, #27, M-N5: every setting of every track open made
  the tab about 1700 px long for the starter's seven tracks). Each track is one compact
  mixer row of two 28 px lines in the 300 px panel (one line cannot hold six usable
  controls at that width): the grip, the name, Mute (M), Solo (S) and a **Track settings**
  disclosure (aria-expanded); under them the instrument (a select), the level and the pan
  (sliders named Level and Pan, their value in the tooltip). The disclosure opens the
  rest: Move up, Move down, Duplicate, Delete, the Name field, the reverb send, the
  accompaniment pattern (drum steps, arpeggio speed, lowest note) and the Sound
  parameters; every track starts closed. Tests (`apps/music/tests/ui2.test.ts`): `each
  track is a compact mixer row: name, instrument, level, pan, mute and solo, the rest
  behind Track settings`.
- **Mix for** (owner, 2026-11-14, #28): a select above the rows, Whole song (the default)
  or a section by name. With a section chosen, each row's Level and M are that track's
  level and mute in that section (`set_section_mix`; the level reads from −24 to +12 dB,
  0 = the track's own level); the instrument, pan, solo and the settings stay the song's,
  as solo is song-wide (Score model, Section mix). A deleted section falls back to Whole
  song. Test (`apps/music/tests/ui2.test.ts`): `Mix for a section sets that section's level
  and mute, one undoable step each`.
- **Delete**, **Duplicate**, **Move up** and **Move down** buttons on every track run
  `delete_track` (refused for the last track; the status bar says that undo brings it
  back), `duplicate_track` and `move_track`. A grip (⠿) drags a track onto another
  one's header to put it there; the buttons are the keyboard way.
- **Convert to notes** (`freeze_track`) stays on the accompaniment hint (One score).
- **Clef** (owner decision #5, 2026-11-14): a notes track's settings have a **Clef**
  choice under its Name: Automatic (chosen from the notes or the instrument,
  Tracks › Clef), Treble, Bass, Alto and Tenor (`set_track_clef`, one undo step). A
  drum voice's track has none.
- **Mute and Solo** show M and S but are named Mute and Solo for assistive technology
  (`aria-label`); a muted track's name on the score is dimmed (opacity, no colour of
  its own). An accompaniment track's **Lowest note** shows the note's name ("A3")
  beside its number. Test (`apps/music/tests/ui2.test.ts`): `mute and solo are named in
  full, a muted staff is dimmed and the lowest note shows its name`.
- **Rename** (owner, 2026-11-02): double-clicking a track's name in its header, or
  pressing Enter or F2 on the focused name, turns it into a text field holding the name
  as shown; the track's settings also have a **Name** field under its buttons. Enter or
  leaving the field commits `set_track_name` (one undoable step; an unchanged or blank
  name commits nothing), Escape restores the name and commits nothing.
- **Track names** shown (`trackName`, `apps/music/src/names.ts`): a stored name is shown
  as stored, except the default names of new scores (Melody, Low melody, Pad, Arpeggio,
  Bass, Kick, Snare, Hat) and a curated list of standard part names the library uses
  (Violin, Viola, Cello, Double bass, Flute, Piccolo, Oboe, English horn, Clarinet,
  Bass clarinet, Bassoon, Contrabassoon, Horn, Trumpet, Trombone, Bass trombone, Tuba,
  Timpani, Percussion, Triangle, Cymbals, Bass drum, Snare drum, Harp, Celesta, Piano,
  Harpsichord, Organ, Guitar, Continuo, Solo violin, Solo cello, Right hand, Left hand,
  Pedal, Voice, Soprano, Alto, Tenor, Bass on a choir preset, Soprano and alto, Tenor
  and bass, Chords, Primo right hand, Primo left hand, Secondo right hand, Secondo left
  hand) and the instrument names library tracks are renamed to after re-orchestration
  (music-library.md, Track names after re-orchestration: a preset's own label, such as
  Electric piano, Marimba, Choir, Cajón, Congas, Shaker, String section, shown as that
  preset's label), which show in the interface language; such a name followed by part numbers
  ("Violin II", "Horn 3", "Flute 1, 2", "Right hand 2") shows the translated part with
  the same numbers. A name someone typed is shown as typed when it is not on the list;
  typing a listed name ("Violin") gives the listed name's translation, as for the
  default names.

### Accompaniment styles

(Owner, 2026-11-14, #34, M-N11.) A style sets the band's patterns at once: the arpeggio,
the bass line and the drum rows, as `set_track_pattern` ops on the tracks' defaults, one
undoable step. `ACCOMPANIMENT_STYLES` and `accompanimentStyleOps(doc, style)` live in
`packages/music-core/src/styles.ts`, so the editor and outside agents share them.

- **Styles**: Pop (the starter band's own patterns, `defaultTracks()`), Ballad, Rock,
  Disco and Bossa nova, written for four quarter beats, and Waltz for three. A style is
  offered when the song counts quarter notes and its beats divide the style's or the
  style's divide them (Pop … Bossa nova in 2/4 and 4/4, Waltz in 3/4 and 6/4); with no style
  that fits (6/8, 5/4) the control is hidden.
- **What changes**: every auto track's default pattern by its role (arpeggio order, rate and
  accents; bass hits; pad patterns have nothing but their register and stay), drum rows by
  the drum track's part (its preset `kick`, `snare` or `hat`; other drum voices keep
  theirs). Registers (`low`, `rootLow`) and a drum row's `pitch` stay as they were. A drum
  row is the style's row repeated or cut to the bar's 16ths (`barSteps`). Section and bar
  overrides, instruments and the mix are kept.
- **Tracks tab**: an **Accompaniment style** select (`accompanimentStyle`) above Mix for,
  its first option "Choose a style…" (`chooseStyle`), then the styles that fit
  (`style_<id>`); choosing one
  runs the ops and the select goes back to its first option. It is hidden while the score
  has no auto track.
- Tests (`packages/music-core/tests/styles.test.ts`): `every accompaniment style sets the
  band's patterns, keeping registers, overrides and other drum voices`, `styles are offered
  by meter and their drum rows fit the bar`; (`apps/music/tests/ui2.test.ts`): `an
  accompaniment style sets the band's patterns in one undoable step`.

### Suggest chords

The toolbar's **Suggest chords** button (tooltip: "Suggest chords from the melody, for the
selected bars or the whole song") runs the harmonizer, rule-based, no AI (owner,
2026-10-25; `apps/music/src/suggest.ts`). It is shown whenever the score has a notes
track, with or without an auto (accompaniment) track: an imported melody (MusicXML,
MIDI, ABC) has none, and the chord symbols it writes need none (owner decision #26,
M-P12, 2026-11-14).

- **Scope**: the selected bars (bars picked on the strip, or the bars of the selected
  notes), one `harmonize` op per section span; with nothing selected, the whole piece:
  per section, one `harmonize` from the first to the last bar where the edited notes
  track has a note, so bars before and after the melody (and sections without one) keep
  their chords.
- **Preview**: the suggested chords replace the bars' chord symbols on the score in the
  selection colour (chrome feedback, never exported), and a banner says "The suggested
  chords are shown in colour." with **Accept** and **Cancel**. Nothing changes until
  Accept, which applies the ops as one undo step; the accompaniment follows the new
  chords at once (it is drawn and played from them). Any edit or Cancel drops the
  preview; with no melody to work from the status bar says so.

### Metronome in the transport

The transport has a **Metronome** toggle and a **Count-in** menu (No count-in, 1 bar,
2 bars) (owner, 2026-10-25). Both are this browser's preferences
(`localStorage['gladoffice-music-metronome']` `on`/`off` and
`['gladoffice-music-count-in']` `0`/`1`/`2`, wrapped in try/catch), never the document's
(Metronome and count-in).

- The player takes the clicks from the core (`metronomeClicks` over `arrange()`, the
  click sound `clickSamples`) and schedules them under the playing audio a quarter
  second ahead, so they follow tempo changes, loops and seeks, and turning the metronome
  on or off while playing takes effect at once. It does not keep a whole-piece click
  buffer (`renderMetronome` stays for exports that ask for the click): for a long piece
  that buffer would double the audio memory.
- **Count-in**: Play (not a seek or an edit) first plays the count-in's clicks, in the
  first bar's meter at the opening tempo, then starts the score; the cursor waits at
  the play position meanwhile. The count-in plays whether the metronome is on or not.
  Seeking cancels any pending count-in and starts directly at the new position;
  Stop cancels both the score and all clicks.
- Tests: `music metronome counts in before the score and clicks each beat while
playing`, `music metronome schedules clicks inside a loop as it wraps`
  (`apps/music/tests/player.test.ts`).

### Piano keyboard

The palette's **Piano keyboard** toggle (`aria-expanded`) shows a keyboard under the
score, C2 to C7, scrolled so middle C is near its start; it scrolls sideways on narrow
screens, where its keys are larger (40 px white keys). The choice is kept per browser
(`localStorage['gladoffice-music-piano']`). A key writes its pitch at the cursor with the
note-entry model: on a rest the palette's input value, on a note its pitch only, then
auto-advance, and play on entry sounds it; with nothing selected it starts at the
track's first event. Shift+click adds the pitch to the selected note's chord. Keys are
buttons named by their pitch as the key spells it ("C#4"), C keys labelled. Chrome
tokens only.

### Transpose

The toolbar's **Transpose** button opens a small dialog: **Whole song** or
**Selection** (the default when notes or bars are selected) and an interval, "Up: minor
second" to "Up: octave" and "Down: minor second" to "Down: octave". **Apply** is one
step: the whole song runs `transpose_piece` (notes, chord symbols and keys); selected
notes run `transpose {semitones}` over their range; selected bars run `transpose` over
those bars of every notes track (chords and keys stay).

### Song settings: key, time, pickup and tempo

- **Tempo lives in the transport** (owner, 2026-10-25): the BPM field there is the
  song's tempo (`set_global {bpm}`); the Song tab has no tempo field. A value outside
  20–300 (`BPM_RANGE`), or none, is refused: the field shows the song's tempo again and
  the status line says "Tempo must be between 20 and 300." (`tempoRange`). Test
  (`apps/music/tests/editor.test.ts`): `the tempo field refuses a value out of range,
  names the limits and shows the tempo in use`. The score shows no
  opening tempo mark unless **Show tempo on the score** (Song tab, off by default) is
  on; tempo changes written in bars (`tempo`, ramps, mid-bar tempos) always show. The
  choice is remembered per document in this browser
  (`localStorage['gladoffice-music-tempo-mark:<file id>']`) and the PDF and image
  exports follow it (`ScoreExportOptions.tempo`, default off; the CLI's `music render`
  too).
- **The title in place** (owner decision #26, M-N8, 2026-11-14): a double click on the
  score's title opens a text field in its place, as large and bold as the title; Enter
  or leaving it sets the title (`set_meta {title}`, one undo step), Escape keeps the old
  one, and an empty or blank title keeps the old one. The Song tab's Title field stays.
  Test (`apps/music/tests/editor.test.ts`): `a double click on the title renames the
  song in place`.
- **Key and time signature** of the song stay in the Song tab (`set_global`). A time
  signature change (here or at a bar) that leaves fewer notes, because they no longer
  fit the shorter bars (Bar integrity), says so in the status line: "Notes that no
  longer fit the new time signature were removed: 6. Undo brings them back."
  (`timeSigRemoved`). Test (`apps/music/tests/ui2.test.ts`): `a time signature change
  that removes notes says how many`.
- **Pickup (anacrusis)**: None, or 1 to n−1 beats of the time signature ("1/4", "2/4",
  …) for the first bar of the first played section (`set_bar {partial}`).
- **Changes at bar N**: with a bar selected, its key change, time signature change
  (each "No change" or a value) and tempo change (empty is none), through `set_bar`;
  and its repeat signs (owner decision #5, M-N2, 2026-11-14): **Start repeat** (a check
  box, `repeatStart`), **End repeat** ("None", or the times the passage plays, 2 to 4:
  `repeatEnd`) and **Ending** (the volta: the passes that play the bar, typed as "1" or
  "1, 2"; empty is none: `ending`). A volta that is not a list of pass numbers 1 to 16
  is refused with "Write the passes as numbers, such as 1 or 1, 2." (`endingInvalid`)
  and the field shows the bar's ending again. Every change is one undo step, and the
  score, playback and the exports follow (they already draw, play, import and export
  repeats). Test (`apps/music/tests/ui2.test.ts`): `music song tab writes repeat signs
  and voltas at the selected bar`.

Tests (`apps/music/tests/ui2.test.ts`): `music tracks: add, duplicate, reorder and
delete as undoable steps`, `music suggest chords previews in colour and accepts as one
undo step`, `music suggest chords covers the selected bars only and shows for a melody
without auto tracks`, `music transpose: the whole song by an interval, or the selection`,
`music piano keyboard writes notes at the cursor and adds chord notes with Shift`,
`music song tab sets the pickup, changes at a bar and the tempo mark toggle`, `music
score hides the tempo mark unless Show tempo is on`, `music Open example opens
Canon in D from the library`.

### Editing marks

The schema 3 marks (Schema 3: performance marks) can be edited by hand, not only by the
AI tool (owner, 2026-10-24). The panel has a fourth tab, **Marks**, next to Tracks,
Master and Song; the toolbar's **Marks** button opens it. Its icon is an accent `>`
over a staccato dot (owner, 2026-10-25), not an arc, so it is not mistaken for the
Tie button's arc. It works on the melody
score's note selection, so it moves to the bottom with the panel on narrow screens and
takes the chrome tokens in both themes.

Every control builds `set_expression` ops (`apps/music/src/marks.ts`), the same op the
AI tool uses, and applies them as one undoable step. A refused or empty change explains
itself in the status bar. The controls show the marks of the first selected event, so
selecting a marked note and choosing another value (or None) changes or removes it;
there is no separate hit-testing of marks.

- **On the selected notes** (one voice, the first to the last selected event):
  - **Slur**: Add slur starts a slur on the first note and ends it on the last, with the
    lowest number 1–16 the track does not use (else one not open over the selection);
    it needs two events. Remove slur removes every slur that starts or ends on a
    selected event, both of its ends, and open starts there.
  - **Dynamic**: None, pppp–ffff on the first event; an accent (sf, sfz, sffz, fz, rf,
    rfz, fp, sfp, sfpp, fzp) on every selected note.
  - **Hairpin**: None, crescendo or diminuendo wedge, or the words cresc. / dim. with a
    dashed line, from the first event to the last (`hairpin: 'end'` there unless the
    last carries a dynamic). None clears hairpins in the selection.
  - **Ornament**: None, trill, trill with wavy line, turn, delayed turn, inverted turn,
    delayed inverted turn, mordent, inverted mordent on every selected note; the
    auxiliaries come from the key, as `set_expression` does.
  - **Tremolo**: None, 1–3 slashes, or unmeasured (three slashes, `unmeasured`) on every
    selected note.
  - **pizz. / arco**: None, pizz. or arco from the first event on.
  - **Octave line**: None, 8va or 8vb from the first event, with `end` on the voice's
    next event (none at the end of the score); marks inside the new bracket are
    removed. None removes the marks in the selection and the `end` after it.
- **At the position** (the first selected event, or the first event of a selected bar):
  - **Expression text**: free text (at most 120 characters) or a preset (dolce,
    espressivo, cantabile, marcato, solo, morendo, written in Italian in every
    language) added to the event's `words` once; × on a word removes it.
  - **Rehearsal mark**: the typed text, or the next letter after the track's last
    rehearsal letter (A, B, …, Z, AA); Remove clears it.
- **Keys** (MuseScore's defaults, no clash with the keys above): **S**
  adds a slur over the selection, or removes it when exactly that slur is there; **<**
  and **>** add a crescendo or diminuendo hairpin over it.

Tests (`apps/music/tests/marks.test.ts`): `music marks: a slur runs from the first
selected note to the last with a free number`, `music marks: remove slur takes both ends
of every slur touching the selection`, `music marks: S toggles the slur over exactly the
selection`, `music marks: tremolo and ornaments go on every selected note, rests
skipped`, `music marks: a level dynamic marks the first note, an accent every selected
note`, `music marks: pizz. and arco mark the first selected note`, `music marks: 8va
spans the selection and ends on the next event`, `music marks: a hairpin or text
crescendo spans the selection`, `music marks: expression words and rehearsal marks at
the first selected note`; `music marks tab edits the selection through undoable ops`
(`apps/music/tests/editing.test.ts`); browser: `music marks: slur, trill and pizz. are
saved and undone` (`e2e/web/music-marks.spec.ts`).

### Lyrics entry

Owner decision, 2026-11-13 (Alpha; report M-B2, M-N1): the user writes lyrics by hand,
note by note, as in MuseScore. Lyrics already live in the model (Lyrics and blended
chords): every syllable is one `set_lyric` op through `controller.apply`, so it is one
undo step in the history the agent shares, it is saved, exported and drawn by the score
exactly as the lyrics the AI writes or MusicXML brings. The pure logic (where the field
goes next, which `syllabic` a syllable gets, the op) is in `apps/music/src/lyrics.ts`;
the field (`LyricsField.svelte`) is part of the score view, placed at the lyric line
the drawn staff reports (`DrawnStaff.lyrics`).

- **Starting**: with a note selected, **L** (no modifier) or **Lyrics** in the Marks tab
  (a button, under the marks "At the position") opens the lyrics field at that note, in
  verse 1 (or the verse last edited in this session). With a rest, a grace note or the
  continuation of a tie selected, or nothing selected, it opens at the next note that can
  take a syllable (a sung note: not a rest, not a grace note, not tied from the note
  before) in the edited voice, from the selection (a selected bar: its first event) or
  from the start of the track, and at the track's last sung note when none follows. A
  track without such a note says so in the status bar ("No notes to put words under.",
  `lyricsNoNotes`).
- **The field** is a single-line text input on the score, centred under the note at its
  verse's lyric line (the line `drawLyrics` uses, so the typed word sits where it will be
  drawn), in the score's serif at the lyric size, scaled with the zoom. It shows the
  note's current syllable of that verse, selected, so typing replaces it. The note it is
  on is shown selected, and the score scrolls to keep it in view. Its accessible name says
  where it is: "Lyrics, verse 1, bar 3, note 2" (`lyricField`), so a screen reader
  announces each move; the status line shows the same place. Selecting a note with the
  mouse or a tap while the field is open moves the field there. When the systems break
  again while it is open (a resize, a zoom, Fit width & height), the field follows its
  note to its new system and keeps what was typed and the caret.
- **Keys in the field**:

  | Key                | Action                                                                                                         |
  | ------------------ | -------------------------------------------------------------------------------------------------------------- |
  | Space              | write the syllable as the end of its word and go to the next sung note                                         |
  | - (hyphen)         | write the syllable as a part of a word (a dashed link to the next syllable) and go to the next sung note       |
  | _ (underscore)     | write the syllable holding over the next note (`extend`, a melisma line) and go to the note after that         |
  | Tab / Shift+Tab    | write the syllable and go to the first sung note of the next / previous bar                                    |
  | Shift+Space        | write the syllable and go back to the previous sung note                                                       |
  | ↓ / ↑              | write the syllable and go to the next / previous verse of the same note (verses 1–8)                           |
  | Enter, Escape      | write the syllable and leave; the note stays selected and the score has focus again                            |

  "Write the syllable" means one `set_lyric {section, bar, note, track, voice, verse,
  text, syllabic, extend}` when the syllable changed (its text, `syllabic` or `extend`),
  and nothing when it did not. An empty
  field removes the note's syllable of that verse (`text: null`). `syllabic` follows from
  how the user ends the syllable and from the syllable before it in the verse: a hyphen
  makes it `begin`, or `middle` when the previous sung note's syllable of the verse is
  `begin` or `middle`; Space, Tab, Enter or Escape make it `end` after a `begin` or
  `middle`, otherwise a whole word (no `syllabic`). A syllable written over one with a
  hyphen keeps its hyphen (and a held one its `extend`) when it is left with ↓ / ↑, Tab,
  Shift+Tab, Shift+Space, Enter or Escape. Space,
  hyphen or underscore at the very start of an empty field only moves on (a hyphen or
  underscore marks the previous syllable: a hyphen makes it `begin`/`middle`, so a word's
  last syllable (`end`) becomes `middle` again, an underscore sets its `extend`; "previous" is the nearest earlier sung note with a
  syllable in the verse). Moving on past the last sung note of the track, or Shift+Tab
  in its first bar, stays on that note. Text longer than 40 characters is cut to 40 (the
  model's limit).
  The keys that pick an input method candidate (Chinese, Japanese, Korean) only pick it:
  while composing, and Safari's commit key after it (`isComposing` false, `keyCode` 229),
  Enter and Space neither end the syllable nor move the field.
  Enter, Escape and a press outside the score close the field even when the syllable
  cannot be written (its note has become a rest meanwhile, as an agent's edit through the
  live surface can do); other keys that are refused keep the field where it is.
- **Touch and the on-screen keyboard**: the field is a real `<input>` (`inputmode="text"`,
  `enterkeyhint="next"`, autocapitalise and autocorrect off), so a phone's keyboard opens
  for it and its Enter key leaves. On-screen keyboards often send no key codes for Space
  and hyphen (`key` "Unidentified"), so the field also acts on its `input` events: a
  space, hyphen or underscore typed or pasted into it ends the syllable as the key would,
  and a pasted phrase ("Twin-kle twin-kle") is written over the following notes as
  `set_lyrics` does, in one undo step (its first syllable ends or continues an open word
  before it; syllables past the track's last sung note are left out). Tapping a note
  while the field is open moves the field there (writing what was typed); tapping a rest
  or an empty part of the score, or pressing anywhere outside the score, writes the
  syllable and leaves.
- **Undo**: each written syllable is one undo step. Ctrl/⌘+Z inside the field undoes the
  field's own typing, as in every text field; once the field is closed it undoes the
  syllables, last first.
- **Verses**: up to 8, as in the model; ↓ from a verse with no syllables after it on the
  score opens the next verse anyway, and an empty new verse is not stored until a
  syllable is written.
- **Not in scope**: lyrics on rests or grace notes (the model refuses them), lyrics of
  the auto tracks, and editing several syllables at once (a selection of many notes
  starts at its first).

Tests (`apps/music/tests/lyrics.test.ts`): `music lyrics entry: space ends a word and
moves to the next sung note, skipping rests, grace notes and tied notes`, `music lyrics
entry: hyphens make begin, middle and end syllables`, `music lyrics a hyphen on an empty
field after a word's last syllable makes it middle`, `music lyrics entry: underscore
holds the syllable over the next note`, `music lyrics entry: tab goes to the next bar's
first sung note, shift+tab to the previous bar's`, `music lyrics entry: an empty field
removes the syllable and an unchanged one writes nothing`, `music lyrics entry: a pasted
phrase fills the following notes in one step`, `music lyrics entry: verses move with the
arrow keys`, `music lyrics entry: the keys that pick an input method candidate neither end
nor move`; (`apps/music/tests/editor.test.ts`) `L opens the lyrics field at the
selected note and every syllable is one undo step`, `the lyrics field is named by its
verse, bar and note and Escape returns focus to the score`, `the lyrics field acts on
input events without key codes (on-screen keyboards)`, `Enter, Escape and a press
outside close the field when its note has become a rest`, `typed letters survive a
re-break of systems while the lyrics field is open`; browser
(`e2e/web/music-lyrics.spec.ts`, Chromium): `music lyrics: type words under a melody
with space, hyphen and tab, see them drawn, undo and redo`, `music lyrics: the Marks tab
button opens the field on a phone-sized window`.

### Zoom and system spacing

Owner decision, 2026-11-13 (Alpha; report M-B3, M-D3, M-N3).

- **Spacing from the content**: the editor no longer puts every staff 152 px from the
  next with 144 px above the first and 152 px below the last. The layout gives each
  staff of a system the room its own content needs, from the data, before drawing (the
  pure `staffSpacing` in `apps/music/src/layout.ts`, so it costs no second drawing):
  - above a staff: its highest note, stem and the marks above it (articulations,
    ornaments, words, tempo, 8va, voltas and rehearsal marks), plus the chord symbols and
    a section's name over the first staff and the staff's name in a multi-staff system;
  - below it: its lowest note and stem, its dynamics and hairpins, its pedal marks, and
    one line per lyric verse (the lyric lines of Lyrics on the score);
  - at least the room to write two ledger lines above and below the staff (where the
    ghost note can go), and 14 px clear between one staff's lowest mark and the next
    one's highest, as print spacing keeps.
  A staff of notes inside the staff with no marks then takes about a third less height
  than before, and a staff with high notes, several verses or many marks takes more, so
  staves never overlap. The system's height follows (`SystemSpec.staffTops` and
  `height`, which print spacing already uses). Print spacing (Score PDF and image) keeps
  its measured second drawing; the editor's estimate is its first drawing.
- **Zoom**: the score zooms from 50 % to 200 %. Zooming scales the drawn music (CSS
  `zoom` on the page, so the notation, its overlays and the lyrics field scale together
  and pointer positions are divided by the zoom) and lays the systems out again for the
  page's width divided by the zoom, so at any zoom the systems fill the width and never
  run past it: zooming in puts fewer bars on a line, zooming out more. The zoom is view
  state: not saved in the file and not an undo step.
- **Controls**: the status bar ends with the shared zoom group
  (`@gladoffice/ui/svelte/ZoomGroup.svelte`, as in Docs, Sheets, PDF and the artboard
  editors): Zoom out, the slider (50 % at the left end, 100 % at the centre tick, 200 %
  at the right), Zoom in, the editable percentage (clamped to 50–200 %) and **Fit width &
  height**, the one fit: since the systems always fill the width, there is no Fit width
  button. Zoom out and Zoom in step ten points. Below 640 px the slider is hidden, as in
  the other editors.
- **Fit width & height** zooms so the score's tallest system fits the visible height of
  the score area (never above 100 % and never below 50 %). It shows pressed while it
  holds, and it holds while the window resizes and the score changes (an added track
  shrinks the zoom); any other zoom releases it. A score opens fitted, so a melody opens
  at 100 % as before and a twelve-track score opens small enough to show a whole system
  where it can.
- **Keys** (wherever focus is in the editor, except in a text field, which keeps them):
  Ctrl/⌘+= (or +) zooms in, Ctrl/⌘+− zooms out, Ctrl/⌘+0 fits width & height, and
  Ctrl/⌘+Alt+1 zooms to 100 % (by key code `Digit1`), as in the artboard and PDF editors.
  They match the key codes too (`Equal`, `Minus`, `NumpadAdd`, `NumpadSubtract`,
  `Digit0`, `Numpad0`), so they work on any layout, and they keep the browser from
  zooming the whole page. Plain +, = and − stay the sharpen and flatten keys.
- **Wheel and pinch**: Ctrl/⌘+wheel over the score zooms in steps (a mouse notch is one
  step) and a trackpad pinch (Chromium's ctrl+wheel with small fractional deltas) zooms
  smoothly, with the shared `createZoomWheelClassifier`. On touch, two fingers pinching on
  the score zoom it (the browser's own page zoom is not used: `touch-action: pan-x pan-y`
  on the score), around the point between the fingers. A one-finger drag still scrolls,
  writes or drags notes as before. A pinch never edits: the first finger's press is
  dropped when the second lands, and no finger of the pinch writes a note at a rest, drags
  a notehead or adds a chord note by a long press (a press follows only its own pointer).
- **Keeping the place**: a zoom keeps the selected note in view, or else the point under
  the pointer or between the fingers, or else the top of the view.

Tests (`apps/music/tests/layout.test.ts`): `music spacing: a staff is as far from the
next as its notes, lyrics and marks need`, `music spacing: high notes, verses and dynamics
push the next staff down so nothing overlaps`, `music spacing: a twelve-staff system of
plain notes is at least a third shorter than with fixed spacing`; (`apps/music/tests/zoom.test.ts`)
`music zoom steps ten points within 50–200 %`, `music zoom lays systems out for the width
divided by the zoom`, `music fit width & height fits the tallest system, at most 100 %`,
`music zoom keys: Ctrl+=, Ctrl+−, Ctrl+0 and Ctrl+Alt+1 by key code, not in a text
field, plain +/− still sharpen and flatten`; (`apps/music/tests/editor.test.ts`) `music
status bar zoom group reads zoom out, slider, zoom in, percentage and fit width & height`,
`music pinch: a second finger writes, adds or drags no note`;
browser (`e2e/web/music-zoom.spec.ts`, Chromium): `music zoom: the status bar and
Ctrl+wheel zoom the score, clicks still write at the right pitch`, `music zoom: a
twelve-track score opens fitted with a whole system in view`, `music zoom: two-finger
pinch zooms the score on touch`.

### Phone listen layout

(Owner, 2026-11-14, #33, M-N10: on a phone the editor's chrome left one and a half staves,
and a stray tap on a rest wrote a note into a piece the user only wanted to hear.)

- **When**: a window at most 639 px wide when the editor opens (the phone width of the
  other editors' layouts) opens a score that has notes in the listen layout. A new song (no
  notes yet) and wider windows open in the editing layout as before; resizing the window
  later does not switch layouts.
- **What shows**: the toolbar's File menu and Library button, the transport (Play/Pause,
  Stop, Loop, the scrubber, the clock and the metronome) and an **Edit** button
  (`editScore`), and the score, fitted as every score opens (Zoom, Fit width & height), with
  the status bar. Hidden: the score-view toggle, the tempo field, the marks, bar and chord
  commands, the note palette, the panel and the piano keyboard (the root element has the
  class `listening`; CSS hides them, so nothing is mounted twice).
- **No accidental edits**: taps and clicks on the staff, the chord area and the bar numbers
  write nothing, move nothing and open neither the chord editor nor the bar menu; of the
  editor's keys only Space (play and pause) works; pasting does nothing.
- **Edit** switches to the editing layout for the rest of the session: one control, no way
  back short of reopening (owner: "one control to switch to editing").
- Tests (`apps/music/tests/ui2.test.ts`): `a phone-sized window opens a score in the listen
  layout, which cannot edit it until Edit`, `a new song on a phone opens for editing`.
  E2E (`e2e/web/music-phone-listen.spec.ts`): `music phone opens a score to listen, Edit
  switches to editing`.

### Agent surface

The toolbar has an **AI** button with the shared assistant icon and the tooltip
**Open AI assistant**. It is hidden until the shell calls `setAi(true)` after a provider
is configured, and hidden again by `setAi(false)`. It also requires the mount's
`agentSessionId` and `agentHost`. Clicking sends an `AgentLaunchRequest` with a fresh
`requestId`, this mount's `sessionId` and `intent: 'compose'`; selected notes are captured
on the existing surface and attached as `selectionId`. The shell opens and focuses its
shared dock/composer for this tab. Opening it sends no provider request and changes no
score. All edits still use the existing `music_apply` tool below.

Acceptance (`apps/music/tests/mount.test.ts`): `music AI button follows provider
availability`, `music AI button opens the shared composer for its mount session`,
`music AI button captures selected notes for the shared composer`, `music AI button
requires a mount session and agent host`. The batch undo test is `music surface applies
ops as one undoable step` (`apps/music/tests/surface.test.ts`). Mocked-provider browser
acceptance: `music toolbar opens the shared dock and answers with music tools`
(`e2e/web/music.spec.ts`).

Created with `createAgentSurface` only when `context.agentSessionId` is present, domain
`music`:

- `music_read {section?}`: the score as compact text (meta, global, form, tracks with
  their settings, each section's bar changes, chords and notes) plus the check issues.
  Notes use `C4/8 t3:2`, `C4+E4+G4/4`, `v2`, `(D5)/8 acciaccatura`, duration dots
  (`4..`), ties and named expression marks (schema 3: `slur=(1`, `slur=1)`,
  `trem=3`, `orn=trill:D5`, `tech=pizz`, `ottava=8va`, `words="dolce"`, `rehearsal=A`,
  and `hairpinText="cresc."`; schema 4: `lyric="Twin"-` per verse, `lyric2=…` for verse 2,
  `-` after a syllable that a hyphen follows and `_` after a melisma, and `blend`).
  Pitch spelling follows the bar's key.
  The prompt describes 32/64, double dots, voices and the new op groups; the catalog
  remains the single source for op fields.
- `music_apply {ops}`: one batch of `applyMusicOps`, one undo step. Every op of the
  catalog: notes, expression marks, lyrics, clipboard (`paste`, `delete_notes`,
  `clear_bars`), harmony, structure, tracks (add, delete, copy, move, freeze), sound
  (instruments, mix, patterns, master) and song. Its step summary in the dock says what
  changed, in the interface language, from the score before and after: "Added 2 bar(s)",
  "Deleted 1 bar(s)", "Wrote 4 bar(s) in Melody" (or "in 2 tracks"), "Changed the chords
  in 1 bar(s)", else "Changed the score"; never op names (`music step summaries say what
changed in plain words, in the interface language`).
  While bars are left to write, its result also lists `emptyBars`: for the notes tracks
  whose notes the batch changed, the most bars after a track's last note, to the end of the
  score (the score's sections in order). The run budget treats such an edit as still
  composing, as a deck with empty pages (ai.md, Run budget; owner, 2026-11-14, #21).
  Acceptance (`apps/music/tests/surface.test.ts`): `music_apply lists the bars still to
  write after the written notes`.
- `music_check {}`: the checker's findings as JSON (`code`, `severity`, section, bar,
  note, track, message), the same list `music_check` gives outside agents.
- `music_harmonize {section, bar?, toBar?, track?, voice?}`: chord suggestions from the
  melody with their degree, score and alternatives, without changing the score; the
  `harmonize` or `set_chord` ops apply them.
- `guide {topic}`: the op groups' fields and rules.
- The workspace control's `music_library_search` and `music_library_open` are in the same
  dock (music-library.md › Agent tools); the prompt names them for "find a piece" requests.
- `scoreText` lives in `music-core` (`score-text.ts`), so the CLI's `music_read` gives the
  same text. A section's line names its id as such (`Section id "a", name "Verse" (8
  bars)`): models used the name where ops take the id.
  A track's line ends with its clef when one is set (`; clef tenor`), so a model sees the
  clef `set_track_clef` set (owner decision #5, 2026-11-14). Test
  (`apps/music/tests/agent-read.test.ts`): `a track's line names its clef when one is set`.
- The prompt (real-model review, 2026-11-05) also says: at most 4 bars per `music_apply`
  call, then the next call; the whole song's tempo is `set_global` (a `set_bar` tempo only
  for a change mid-song the user asked for); sections by id, never by name. The selection
  chip reads `Melody, Verse (section "a"): bar 1, notes 1–4` (or `bars 1–3, 9 notes`).
  Acceptance (`apps/music/tests/agent-read.test.ts`): `the score text names each section by
id so the model uses the id`, `the prompt keeps batches short and the tempo global`, `a
selection reads as track, section and bars, once`.
- The mix per section (real-model review, 2026-11-13: asked for a louder pad in one
  section, models raised it for the whole song; owner, 2026-11-14, #28): the prompt and the
  `set_track_mix` guide note say that op applies to the whole song, and that for one section
  `set_section_mix` lowers, raises or mutes a track there. `music_read` lists a section's
  mix under its line (`  mix in this section: kick muted, pad +4 dB`). Acceptance
  (`apps/music/tests/agent-read.test.ts`): `the prompt and the guide point one section's mix
  to set_section_mix`; (`packages/music-core/tests/ops.test.ts`): `the score text lists a
  section's mix`.
- Acceptance: `music surface checks the score and suggests chords without
editing` (`apps/music/tests/surface.test.ts`).
- Run undo undoes a run's batches while they are still the latest changes, and answers
  `not-latest` after a later edit, as Code & Text does.

### Shell

Kind `music`: `EditorKind`, `editorKinds`, `editors` (`gladmusic`), Home's card, `NEW_KINDS`,
the in-page loader, `editorSources`, prefetch, the tile glyph, the AI instruction editors,
the PWA `file_handlers`, the desktop `fileAssociations`, the MIME table and the kind
colours (decided by the agent, change if you disagree: a magenta, base `#C2185B`, accent
`#AD1457` / hover `#880E4F` light, `#F06292` / `#F48FB1` dark).

## Command line and MCP (phase 2)

Outside agents (Claude Code, Codex, any MCP client) get music the way they get documents
and designs: a `music` command in `packages/cli` and one MCP tool per verb, every one
running in the CLI process on the same `music-core` the editor uses. Nothing is sent
anywhere. The loop is the other domains' loop: read → guide → apply → check → render.

| MCP tool               | Command                                                                                                                                       | What                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `music_read`           | `music read <file> [--section id]`                                                                                                            | A one-line summary (title, tempo, key, meter, sections, bars, tracks, seconds, issues) and the score text the in-app AI reads (`scoreText`, now in `music-core`)                                                                                                                                                                                                                                  |
| `music_apply`          | `music apply <file> --ops <file\|-> [--dry-run] [--out p] [--force]`                                                                          | One atomic batch of `applyMusicOps`: every op of the catalog; a rejected op answers the other `*_apply` tools' envelope (`op N (name) rejected: …`, `detail.failures`, `detail.batch`, `reason`, `suggestion`); `detail.check` counts the checker's findings after the batch                                                                                                                      |
| `music_check`          | `music check <file>`                                                                                                                          | `checkScore` as the shared check envelope (`issues[]` with `code`, `level`, `path` "section a bar 3", `message`; `counts`; `checks`); a file that does not parse is one `parse` error                                                                                                                                                                                                             |
| `create_music`         | `music create --out <p> [--title t] [--key k] [--bpm n] [--meter n/d] [--chords "C G \| Am F"] [--style s] [--abc f]`                         | A new song from the editor's starter (`apps/music/src/starter.ts`): eight bars C–G–Am–F twice, or the given chords (one bar per chord, or bars split by `\|` with their chords spread over the beats); key, tempo and meter through `set_global`; `style` is `pop` (the starter's band), `ballad`, `ambient` or `piano`, each an op batch on the starter; or the song from ABC notation (`--abc`) |
| `music_render`         | `music render <file> --out <p> [--format f] [--bits 16\|24] [--start s] [--end s]`                                                            | Audio rendered with the editor's synthesizer and master: WAV 16/24-bit, MP3 (the editor's `rusty_mp3` WASM, stereo CBR 192 kbit/s), FLAC 24-bit (16 with `--bits 16`), and the score as PDF, SVG or PNG (Score PDF and image; `--no-accompaniment` leaves the auto tracks out). `detail` has seconds, sample rate, peak and RMS in dBFS for audio, pages for a PDF                                |
| `music_harmonize`      | `music harmonize <file> --section id [--bar n] [--to-bar n] [--track id] [--voice n]`                                                         | `suggestChords`: one chord per slot with its degree, score and up to three alternatives; nothing is written (`harmonize` and `set_chord` ops apply them)                                                                                                                                                                                                                                          |
| `music_library_search` | `music search [query] [--style l] [--mood l] [--use l] [--instrument l] [--place l] [--tempo l] [--length l] [--loop] [--limit n] [--lang x]` | The library view's search and filters (`queryLibrary`, music-library.md › Agent tools): lists are comma-separated, a piece matching any value of each                                                                                                                                                                                                                                             |
| `music_library_open`   | `music open <id> --out <p> [--force]`                                                                                                         | Copies a library piece into a new `.gladmusic`                                                                                                                                                                                                                                                                                                                                                    |
| `convert`              | `convert <file> --to musicxml\|mid\|abc\|gladmusic`                                                                                           | `.gladmusic` → MusicXML (`.musicxml`), MIDI (`.mid`) or ABC (`.abc`); `.musicxml`, `.mxl`, `.xml`, `.mid`, `.midi`, `.abc` → `.gladmusic`. The import or export report is `detail.report` and a `music_deviations` warning                                                                                                                                                                        |
| `guide`                | `guide music [group\|op]`                                                                                                                     | The op groups (notes, expression, lyrics, clipboard, harmony, structure, tracks, sound, song) and each op's typed fields, generated from the zod schemas `applyMusicOps` validates with                                                                                                                                                                                                           |

- `info` on a `.gladmusic` gives the `music read` summary (title, tempo, key, meter,
  sections, bars, tracks, issues), as for the other formats (2026-10-28).
- `music_apply` advertises its ops by name only (`opNamesArray`), as `design_apply` does; the
  fields are in `guide music <group>` and the resource `gladoffice://guide/music`.
  `GuideDomain` lists `music`.
- The MCP server's instructions name music and its loop: `music_read`, `guide("music",
<group>)`, `music_apply`, `music_check`, `music_render`; a new song is `create_music`
  or `music_library_search` + `music_library_open`.
- **Render formats.** Ogg Opus needs WebCodecs `AudioEncoder`, which Node does not
  have: `--format ogg` answers `unsupported` with the reason and points to MP3 or WAV.
  FLAC is `music-core`'s encoder (`@gladoffice/music-core/flac`), as in the editor. PDF
  and SVG are the editor's score export (`@gladoffice/music/score-export`) run in the
  CLI's jsdom: jsdom has no canvas, so music glyphs are measured from Bravura's outlines
  and words with the Times metrics (Score PDF and image, Command line and MCP), the Bravura bytes are read from
  `dist/bravura.woff2` or the checkout, and the PDF's words are in the standard Times
  faces (not embedded; characters outside WinAnsi are left out), since the CLI does not
  ship the GladOffice fonts. PNG is that SVG drawn at 2× in a local Chrome, Chromium or
  Edge (the diagram renderer's headless page); without one it answers `unsupported`
  with the reason and points to SVG or PDF. The format comes from `--format`, else from
  the output's extension.
- **Data files.** The synthesizer's data files (`packages/music-core/models/`) are read
  from the checkout, or from `dist/music-models/` beside the npm bundle, which
  `build.mjs` copies with `rusty_mp3.wasm`. The library (57 MB) is not in the npm
  package: it is read from the checkout (`packages/music-library/library`) or from
  `GLADOFFICE_MUSIC_LIBRARY`; without either, the library tools answer `file_not_found`
  with that suggestion. The bundle replaces Vite's `import.meta.glob` and
  `import.meta.env` so the library's labels fall back to English there.
- **ABC notation** (`interchange/abc.ts`): `convert` takes `.abc` both ways (the first
  tune; its title, else the file name), and `music create --abc <file.abc>` (MCP
  `create_music` with `abc`, the notation inline) makes the new song from it instead of
  the starter, a handy way for agents to write melodies. With `--abc` only `--title`
  applies; `--key`, `--bpm`, `--meter`, `--chords` and `--style` are refused (the ABC
  header sets them). The import report is `detail.report` and a `music_deviations`
  warning, as for `convert`.
- LilyPond is an external GPL program that only the import tool runs; the CLI does not
  convert `.ly`.
- **Live mode** needs no music code: `live_connect` mirrors the workspace control, so an
  outside agent already has `live_music_library_search`, `live_music_library_open`,
  `live_document_new {kind: "music"}`, and `live_tab_inspect` / `live_tab_execute` with the
  music editor's own tools (`music_read`, `music_apply`, `music_check`,
  `music_harmonize`, `guide`). Each `music_apply` there is one undoable step of the open
  editor, as the in-app AI's.

Acceptance (`packages/cli/tests/music.test.ts` unless named):

- `music create writes the starter song, which renders to sound`
- `music create takes key, tempo, meter, chords and style`
- `music create refuses an unknown key, chord, meter or style`
- `music read gives the summary and the score text the in-app AI reads`
- `music apply runs every op group in one atomic batch`
- `music apply rejects an op with its index, reason and usage and writes nothing`
- `music check lists the checker findings`
- `music render writes a non-silent WAV and an MP3`
- `music render refuses ogg with the reason`
- `music render writes FLAC, a PDF score and an SVG score`
- `music render draws a PNG score in a local browser or says it needs one`
- `convert turns gladmusic into MusicXML and MIDI and back`
- `convert takes ABC notation both ways`
- `music create builds a song from ABC notation`
- `music harmonize suggests chords with alternatives and writes nothing`
- `music search finds library pieces by words and facets`
- `music open copies a library piece into a new file`
- `guide music lists the op groups and one group's fields`
- `mcp music tools: create, apply, check, render and convert over the protocol`
  (`packages/cli/tests/mcp.test.ts`)
- `the MCP server lists the same tools as the in-app catalog`
  (`packages/cli/tests/agent-catalog-parity.test.ts`, now with music)

## Performance (measured)

Targets: first full render of the sample under 3 s in the Worker, a one-bar edit under
300 ms before playback can start, no main-thread task over 50 ms while rendering, the lazy
bundle about 100 KiB Brotli without the font.

Measured 2026-10-23 on this machine (a shared laptop CPU that was scaling between 0.4 and
1.5 GHz; load average about 2.5 for these numbers, 10-20 earlier in the day), in
Chromium on the production preview (a Playwright script: open the sample, edit three bars,
play):

| What                                                      | Measured                                                                                                 |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| First full render of the sample (71.2 s of audio), Worker | 690-760 ms (3.7 s under load 15, before the voice cache)                                                 |
| Opening the file until playback can start                 | 1.6-1.7 s                                                                                                |
| One-bar edit: key press until the new audio is ready      | 190-300 ms, the 60 ms debounce included (Worker 56-197 ms)                                               |
| Main-thread tasks over 50 ms                              | none while editing or playing; three while opening (66-113 ms: loading the chunks and the first systems) |
| Same render in Node (`bun scripts/bench.ts`), under load  | full render 1.4-9 s, one-bar edit 250-660 ms                                                             |

Idle-machine re-run, **2026-10-26**, branch `fix/release-perf`. Lighthouse finished
before the synth measurements began; no build or other test ran alongside them.
One-minute load was 0.78 before the single-worker speed tests, 0.36–0.41 at the
three score-benchmark starts, and 0.25 before the browser playback measurements
(0.73 after playback).

- Existing voice speed checks, sequential files and one Vitest worker:
  `bun run --filter @gladoffice/music-core test tests/instruments -t 'renders within'
--maxWorkers=1 --no-file-parallelism`. All **82 checks passed** (including the two
  reference voices in the harness), within their unchanged 20–40 ms per note-second
  family limits; 18 files passed and one file had no matching test.
- Existing real-file benchmark, `bun packages/music-core/scripts/bench.ts`, three
  fresh processes using `fixtures/music/morning-light.gladmusic` (71.18 s of audio):

| What                              | Three-run range | Median | Earlier loaded-machine result / reference target |
| --------------------------------- | --------------: | -----: | ------------------------------------------------ |
| `renderScore`, full               |      584–602 ms | 592 ms | 1.4–9 s in Node; full-render target 3 s          |
| `MusicRenderer`, first update     |      344–354 ms | 354 ms | No separate earlier Node figure                  |
| One-bar edit, nine edits in total |        32–44 ms |  37 ms | 250–660 ms in Node; edit target 300 ms           |

Every edit rendered exactly one segment. These Node/Bun timings exclude browser
Worker startup, model downloads and the UI's 60 ms debounce; they do not replace
the older browser full-render and edit timings above.

Production Chromium playback on port 4291, same converter-bearing build as the
Lighthouse check: `e2e/web/music-playback.spec.ts`, three sequential repetitions.
`music Canon plays within a second, shows preparing, and seeks to 1:00` passed all
three. Play to the first native audio node was **38 / 33 / 26 ms**, median **33 ms**
(previous production preview: 159–161 ms under load 12–32; first-use target about
1 s). Seeking while playing to 1:00 and from stopped to 1:30 both kept playing from
the requested position. No synth regression was found; synthesis code, cache keys
and speed limits are unchanged.

Bundle (Brotli, `dist/gladoffice-build.json`): the editor with music-core and tonal
39.5 KiB; VexFlow (`vexflow/core`, the notation chunk, loaded by `import()` after the
editor) 76.9 KiB; the render Worker 11.9 KiB; CSS 1.8 KiB; together 130.1 KiB for music
alone. zod (18.2 KiB) is shared with Code & Text, and the Svelte runtime and platform
chunks with every in-page editor. Bravura is 241 KiB (WOFF2, not compressed further).
The initial shell JavaScript went from 81,719 to 81,975 bytes Brotli (+256 bytes: the
Music card's four strings, its tile glyph, the kind's registration and the control tool's wording; no music code).

What made it fast enough: segments cached per track × bar; repeated notes and drum hits
rendered once (a voice cache keyed by content); wavetable lookups instead of `Math.sin`
per sample; an unrolled feedback-delay-network reverb instead of the first FFT
convolution (5 s for the sample); after an edit, only the changed span's reverb
difference is computed (the reverb is linear), cut 1.5 × the decay after it ends.

Playback latency (Progressive playback), measured 2026-10-25 on the library's Canon (4:32,
six tracks) in headless Chromium, on this shared machine under a load average of 12-32
(other agents' builds and OMR runs), from the click on Play to the first
`AudioBufferSourceNode.start`, clicking as soon as the score is drawn:

| What                                           | Before (one full render) | After (progressive) |
| ---------------------------------------------- | ------------------------ | ------------------- |
| Open the Canon, press Play, production preview | 29.3-30.5 s              | 159-161 ms          |
| Piano → violin on a track, press Play, preview | 21.8-25.0 s              | 342-385 ms          |
| Open the Canon, press Play, dev server         | 36.6 s                   | 139-366 ms          |
| Piano → violin, press Play, dev server         | 22.4 s                   | 200-492 ms          |
| Seek to 1:00 right after an instrument change  | (no seeking)             | 147-1,360 ms        |

The four data files the Canon needs take 70-670 ms to fetch the first time (in parallel,
before Play since they are preloaded); the whole render still takes 18-49 s here (the
spectral strings), but it now runs behind playback. The e2e test logs the latency
(`music Canon plays within a second, shows preparing, and seeks to 1:00`).

## Out of scope for phase 1

Ties across bars in the UI, AI composing beyond the generic ops,
SoundFont instruments, Firefox and WebKit E2E.

## Beta release

Decided by the owner, not built yet:

- **Singing voice** (Beta release; 2026-10-24/25). The choir sings vowels only today;
  the paused work is on `feat/music-voice`. First a small, licence-clean "retro robot"
  singer: formant or articulatory synthesis, lyrics turned into phonemes by a dictionary
  plus rules, no AI. English uses a permissively licensed pronunciation dictionary
  (CMUdict-style); Chinese uses pinyin rules. Dictionaries under CC-BY-SA, such as
  CC-CEDICT, are not usable, and neither is anything CC-BY (2026-10-24). A
  natural-sounding singer needs an AI model or a sung corpus with clean licences, and is
  built only if such data is found. Imported lyrics are kept already (schema 4);
  singing them waits for this voice.
- **MuseScore `.mscz`** (Beta release; 2026-10-25). `.mscz` is a zip holding `.mscx` XML,
  undocumented and different between MuseScore 3.x and 4.x. MuseScore Studio is GPL
  (version 3 for MuseScore 4) and GladOffice is Apache-2.0: its code is never copied or
  adapted. The reader and writer are written clean-room, from files MuseScore saves and
  from public third-party descriptions, never from its source. Import comes first, for
  the common content (notes, voices, key and time, dynamics, ties, slurs, lyrics), with
  the rest reported as deviations. Until then users export MusicXML from MuseScore.

## Acceptance (test names)

- `music ops add_track adds notes and auto tracks with their role's defaults`
- `music ops add_track and duplicate_track respect the track limit`
- `music ops delete_track removes its notes and overrides and keeps one track`
- `music ops duplicate_track copies notes, overrides, instrument and mix`
- `music ops move_track reorders the tracks`
- `music ops set_track_name renames a track, trims the name and rejects a blank one`
- `music ops set_track_name is one undoable step and keeps the track's id, notes and sound`
- `set_track_clef sets, clears and rejects a clef`
- `a track without a clef takes it from its notes or its instrument's range`
- `MusicXML writes and reads each track's clef`
- `ABC writes and reads a voice's clef`
- `set_chord writes the root and the bass in upper case`
- `music names translate default and standard part names with their numbers and keep typed names`
- `music names translate the instrument names of renamed library tracks`
- `music e2e renames a track in its header and its settings, with undo, redo, save and reload`
- `music e2e a renamed track exports its name to MIDI and MusicXML`
- `music ops freeze_track writes the arranger's events and renders bit-identically`
- `music ops freeze_track rejects off-grid events and bars that differ between passes`
- `music arrange plays a blended chord as one event`
- `music arrange arpeggio never plays the same pitch twice in its pool`
- `music file writes schema 4 for lyrics and blended chords and refuses them in schema 3`
- `music parse refuses a lyric on a rest, a repeated verse and a blend without a chord`
- `music clipboard copies a notes range across bars and pastes it over another bar`
- `music clipboard insert pushes later notes and cuts at the bar line`
- `music clipboard copies whole bars across tracks and pastes or inserts them`
- `music clipboard cut is a copy and a delete in one undoable batch`
- `music clipboard payload is versioned JSON and rejects other payloads`
- `music clipboard writes and reads a MusicXML fragment`
- `music ops move_notes moves pitches diatonically and chromatically, spelled in the key`
- `music ops move_notes moves an onset within the bar`
- `music ops delete_note with a pitch removes one pitch of a chord`
- `music ops move_notes with a pitch moves one pitch of a chord`
- `music lyrics split a phrase on spaces, hyphens and melismas`
- `music ops set_lyric and set_lyrics write verses and skip rests and tied notes`
- `musicxml imports and exports lyrics with verses, syllabic and extend`
- `music harmonizer gives Twinkle Twinkle I, IV-I, IV-I, V-I`
- `music harmonizer ends Ode to Joy with a half cadence and an authentic cadence`
- `music harmonizer harmonizes a minor tune with i, iv, V and i`
- `music harmonizer is deterministic and scores its alternatives`
- `music ops harmonize replaces the chords of the range in one step`
- `music ops transpose_piece moves every note, chord symbol and key`
- `music ops transpose_piece spells the new key with the fewest accidentals`
- `music ops transpose_piece leaves drum-voice notes tracks and rejects pitches out of range`
- `music metronome clicks each beat, accents beat 1 and follows tempo changes`
- `music metronome counts in one or two bars at the opening tempo and meter`
- `music metronome clicks dotted quarters in 6/8 and counts a pickup back from its end`
- `music render adds the metronome only when asked`
- `music ops for editing are undoable and round-trip through the file`
- `music surface reads lyrics and blended chords`
- `music MIDI maps every preset and GM family deterministically`
- `music MIDI reads running status, sysex and type 0 channels`
- `music MIDI splits type 1 tracks by source track and channel`
- `music MIDI refuses type 2, SMPTE and malformed files clearly`
- `music MIDI imports tempo, meter, key changes and explicit pickups`
- `music MIDI quantizes early and late notes and reports moved endpoints`
- `music MIDI detects triplets and closes every tuplet group`
- `music MIDI combines chords, fills eight voices and drops the shortest ninth overlap`
- `music MIDI imports drum hits as per-bar auto patterns`
- `music MIDI attaches pedal and reports dropped controllers once per track`
- `music MIDI keeps pedal and mid-bar tempo times exactly`
- `music MIDI round-trips grid notes, tempo, meter and keys`
- `music MIDI exports the unchanged morning-light file as a valid SMF`
- `music MIDI exports arranged repeats, expressions, pedal and stepped tempo`
- `music MIDI reports format losses (lyrics too) and refuses exhausted melodic channels`
- `music ABC reads header fields, keys with modes and explicit accidentals`
- `music ABC reads lengths, broken rhythm, rests, ties, slurs and chords`
- `music ABC reads triplets and general tuplets and flattens the rest`
- `music ABC maps chord symbols, annotations and decorations`
- `music ABC reads repeats, endings, inline fields and partial bars`
- `music ABC reads voices, overlays, instruments and parts`
- `music ABC aligns lyrics with verses, hyphens, holds and skips`
- `music ABC picks a tune by X number and reports the others`
- `music ABC reports what it cannot keep and never invents notes`
- `music ABC round-trips feature fixtures deep-equal`
- `music ABC exports the Canon and reads back every note`
- `music ABC exports the starter and reads back every note`
- `music ABC exports chord symbols between notes on spacers`
- `music ABC reports export losses`
- `music ABC to MusicXML keeps the notes`
- `music MIDI preserves partial triplet beats and completing bars`
- `music MIDI handles silent files, collapsed notes and missing offs`
- `music MIDI retains the longer overlap and keeps chord velocities`
- `music MIDI shares sustain across source tracks and exports the final lift`
- `music MIDI allocates all fifteen melodic channels around percussion`
- `music MIDI plays tremolos, ornaments, accents and pizzicato`
- `music file writes schema 3 only for a schema 3 mark and round-trips every one`
- `music file writes schema 4 only for a schema 4 field and round-trips every one`
- `music parse refuses a schema 4 field in a schema 3 file and a chordVel of the wrong length`
- `music arrange rolls arpeggios, shortens staccatissimo and accents marcato`
- `music arrange plays chord velocities and pedal marks inside an event`
- `music import explains only harmless deviations by rule`
- `musicxml keeps more than four voices per staff and numbers voices per measure`
- `musicxml imports unpitched percussion as drum tracks with General MIDI keys`
- `musicxml lengthens an overfull measure instead of dropping notes`
- `musicxml silences a notehead-less placeholder and gives its turn to the sounding note`
- `musicxml keeps a measure that ends early in every part short`
- `musicxml completes cross-staff tuplets with rests`
- `musicxml keeps arpeggios, staccatissimo, marcato and chord-member velocities`
- `musicxml applies the pedal to every staff at its exact time and merges stop-start into change`
- `musicxml keeps the level when a level and an accent dynamic meet`
- `music notation draws voices 5 to 8 like voices 3 and 4`
- `music notation ties voices 5 to 8 across a bar line`
- `music notation rolls a chord with a wavy line before it`
- `music notation draws a pedal mark inside an event at its time`
- `music notation draws a drum-voice notes track on a percussion staff`
- `music notation lays out a bar longer than its time signature`
- `music parse refuses a schema 3 mark in a schema 2 file`
- `music file writes several sources and a repair record as schema 3`
- `music file writes a corrected OMR reading as schema 3`
- `music parse refuses an ornament without its auxiliary and stray tremolo pairs`
- `music arrange plays extreme dynamics and accents with a recovery`
- `music arrange connects slurred notes and leaves the last one alone`
- `music arrange ramps a text crescendo like a hairpin`
- `music arrange splits measured, unmeasured and paired tremolos`
- `music arrange realises trills, turns and mordents from stored auxiliaries`
- `music arrange switches pizzicato and arco in play order`
- `music arrange places mid-bar tempo changes`
- `music arrange raises espressivo and accents marcato until the next dynamic or 8 bars`
- `music check reports an open slur`
- `music ops set_expression sets and clears schema 3 marks`
- `music ops transpose moves ornament auxiliaries`
- `music synth plays pizzicato short and plucked`
- `music synth enters slurred string notes without a new attack`
- `music synth lets an accent fall back to the level after it`
- `musicxml keeps slurs, nested and across bars, and exports them`
- `musicxml keeps text crescendos with dashes and real wedges apart`
- `musicxml keeps extreme and accent dynamics and cross-checks sound dynamics`
- `musicxml keeps tremolos, ornaments with accidentals and wavy lines`
- `musicxml keeps pizz., arco, octave shifts, words, rehearsal marks and mid-bar tempos`
- `music notation draws slurs, nested and across systems`
- `music notation draws text crescendos with dashes and keeps wedges`
- `music notation draws tremolos, ornaments, techniques, ottavas, words and rehearsal marks`
- `music surface reads schema 3 marks`
- `music notation draws short notes, rests and double dots`
- `music notation draws a bracketed triplet numbered 3`
- `music notation draws grace groups before the main note`
- `music notation leaves a dangling grace to the check warning`
- `music notation draws a chord on one stem with per-key accidentals`
- `music notation aligns voices with opposite stems across staves`
- `music notation draws key and time changes and sizes bars by length`
- `music notation draws a narrower pickup without a new time signature`
- `music notation draws voltas and repeat barlines`
- `music score keeps schema 2 notation in a repeated bar written once`
- `music notation draws dynamics, hairpins, articulations and pedal marks`
- `music notation continues hairpins and tempo ramps across systems`
- `music score splits auto tracks at changing bar lengths`
- `music cursor and loop follow a tempo change and a 3/4 bar`
- `maps loop bands back through a tempo ramp and a pickup`
- `keeps the sounding length of a centred 3/4 measure rest`
- `music editor edits 64ths, 32nds and dotted 16ths with MuseScore keys`
- `music surface reads schema 2 notes, voices and bar changes`

- `music audio exports only supported compressed formats`
- `music ogg writes CRC, packet lacing, continued pages and EOS granules`
- `music opus resampling preserves stereo pitch and rejects images`
- `music opus uses encoder pre-skip and trims the final granule`
- `music mp3 encodes stereo audio into decodable CBR frames`
- `music compressed export runs in a worker without detaching playback`
- `music imports notation into a new gladmusic tab and shows its report`
- `music direct imports save gladmusic under the source basename with a fresh id`
- `music export menu writes every format through the shell`
- `music flac writes a valid STREAMINFO with the PCM's MD5`
- `music flac quantizes like the WAV export`
- `music flac decodes bit-exactly in FFmpeg`
- `music flac compresses tonal audio and stays near the PCM size for noise`
- `music score PDF lays the systems out on pages with title and page numbers`
- `music score PDF uses Letter where the locale does and A4 elsewhere`
- `music score PDF packs systems with print spacing`
- `music score exports lay the score out as written, with or without accompaniment`
- `music score PDF opens in pdf.js with its title in the text layer`
- `music score image draws music glyphs as paths on white paper`
- `music score PDF turns SVG paths, colours and transforms into PDF geometry`
- `music import cancellation and failure preserve the current score`
- `music kinds route notation files and keep generic XML as text`

- `music progressive render chunks equal the full render to the bit`
- `music progressive render from the start leaves the renderer ready to patch an edit`
- `music progressive render from a later place matches the full render below -90 dB`
- `music progressive render with the compressor off equals the full render`
- `music player preloads data files on open and on a preset change`
- `music player plays the first chunk and schedules later chunks back to back`
- `music player shows preparing until audio arrives and then plays by itself`
- `music player seeks while playing and sets the start while stopped`
- `music player clamps a seek to the active loop`
- `music player asks the worker to render from a seek first`
- `music render worker streams chunks for a long score and patches a small edit`
- `music layout maps a cursor x back to its tick`
- `music Canon plays within a second, shows preparing, and seeks to 1:00`
- `music MIME types are available to file dialogs and MusicXML cannot be renamed as text`
- `desktop music associations register each notation MIME type`

- `musicxml imports staves, voices, chords, grace, ties and tuplets losslessly`
- `musicxml preserves bar changes, expression, navigation and harmony`
- `musicxml reports unsupported semantics with source part and measure`
- `musicxml fills and reports unwritable timing mechanically`
- `musicxml reads timewise scores and guarded MXL containers`
- `musicxml refuses malformed XML and forged zip bombs`
- `musicxml exports auto tracks as quantized notes with barline ties`
- `musicxml spells pitches from the key signature: flats in flat keys, sharps in sharp keys`
- `musicxml batch writes native files and JSON line reports`
- `musicxml round-trips unedited CC0 OpenScore scores with every source note: lc6019054.mxl`
- `musicxml round-trips unedited CC0 OpenScore scores with every source note: lc6486443.mxl`
- `musicxml preserves short rests, dotted values, forward gaps and bar-end directions`
- `musicxml reads text crescendos as hairpins and lets a new hairpin end the last`
- `musicxml reports ninth voices, nested tuplets and ambiguous ramps, and keeps partial chord ties`

- `worker render errors reject pending samples and playback without leaving rendering busy`
- `the real render worker reports a zero-tempo failure and renders the corrected score`
- `worker error and messageerror events reject pending consumers and allow a later render (error)`
- `worker error and messageerror events reject pending consumers and allow a later render (messageerror)`
- `invalid numeric settings block synthesis and recover after correction`
- `WAV export rejects for a zero-tempo file while the score stays open for correction`
- `render errors follow the current dictionary and clear after correcting settings`
- `stop cancels Play waiting for its first render`
- `stop and disposal cancel Play waiting for audio activation (stop)`
- `stop and disposal cancel Play waiting for audio activation (dispose)`
- `disposal rejects pending render consumers`
- `auto-only scores have a finite empty melody layout`
- `auto-only scores show their accompaniment staves`
- `transposes selected notes by an octave with Ctrl or Command arrows`
- `bar toolbar actions use the selected bar and disable without a selection`
- `toolbar buttons keep an icon and a name when narrow screens hide their labels`
- `music toolbar buttons are never blank at 390 px` (`e2e/web/music.spec.ts`)
- `keyboard users switch tracks and add or edit a chord at the selected beat`
- `native controls keep Space and Enter while score Space toggles playback`
- `chord editors and context menus flip and clamp inside the viewport`
- `music check exposes structured issue values, ranges and locations`
- `issue tooltips format codes and locations using the current dictionary`
- `existing warnings, chord errors and full-score hints follow live language changes`
- `music feedback overlays use shared light and dark tokens while paper stays fixed`
- `music file round-trips the sample score byte-identically`
- `music file writes schema 1 unless a schema 2 feature is used`
- `music parse refuses a schema 2 field in a schema 1 file`
- `music parse rejects a tuplet group that does not close`
- `music file round-trips every schema 2 feature`
- `music ops keep every voice of every bar exactly full`
- `music ops make and remove a triplet`
- `music ops change a duration inside a tuplet within the group`
- `music ops insert and delete a grace note without bar time`
- `music ops set_bar changes the time signature and re-fills the bars it governs`
- `music ops set_expression sets and clears marks`
- `music check reports a voice that is not full, a dangling grace note and an open hairpin`
- `music arrange plays a triplet in the time of two`
- `music arrange expands repeats and voltas`
- `music arrange follows D.C. al Fine and D.S. al Coda`
- `music arrange plays chords on one stem and ties each pitch`
- `music arrange shortens a pickup bar`
- `music arrange follows time-signature changes within a section`
- `music arrange maps tempo changes, ramps and fermatas to seconds`
- `music arrange scales velocities by dynamics and hairpins`
- `music arrange shortens staccato, raises accents and holds notes under the pedal`
- `music arrange plays grace notes before their main note`
- `music arrange plays two voices and joins ties within a voice`
- `music synth places notes through the tempo map`
- `music parse rejects unknown schema versions and malformed bars`
- `music parse rejects duplicate chord beats with the bar path`
- `music schema file matches the zod schema`
- `music ops keep every bar exactly full`
- `music ops transpose diatonically within the key`
- `music ops reject an unknown chord symbol with the op index and usage`
- `music ops are atomic`
- `music ops enforce bar limits atomically and round-trip at capacity`
- `music ops enforce section limits atomically and round-trip at capacity`
- `music ops enforce implicit form growth atomically and round-trip at capacity`
- `music ops enforce the form limit atomically and round-trip at capacity`
- `music ops allow adding a section with the maximum bar count`
- `music check reports underfull bars, unknown chords and notes out of range`
- `music arrange expands auto tracks from chords and patterns`
- `music arrange preserves harmony changes from unsorted chord entries`
- `music arrange joins tied notes across a bar line`
- `music arrange drops a tie across an underfull bar without moving the next note`
- `music arrange keeps the sample bass events unchanged`
- `music arrange preserves bass hits from earlier repetitions and mid-bar chords`
- `music arrange traverses bass patterns linearly for a long sustained chord`
- `music sample has 27 bars and lasts the reference length within a beat`
- `music synth renders deterministically for the same score and seed`
- `music master compression brings a quiet solo opening within 3 to 5 dB of a loud ensemble`
- `music master compression never clips with the limiter and keeps loud peaks`
- `music master compression renders deterministically and equals partial and incremental renders`
- `music master compression off is bit-identical to the schema 3 chain`
- `music file writes schema 4 only for a stored compression and refuses it in schema 3`
- `music ops set_master stores compression only when it is not the default`
- `music import mix spreads a string quartet like the stage`
- `music import mix keeps a solo piano centred and voice with piano close`
- `music import mix seats mixed ensembles, lowers inner voices and the bass`
- `music import mix never changes notes and is reported as information`
- `music MIDI import gets the default mix per source track`
- `the master tab turns gentle compression off and on and sets its amount`
- `music synth partial render equals the matching slice of a full render`
- `music synth keeps the sample's peak below 0 dBFS`
- `music renderer re-renders only the changed track and bar`
- `every preset is in exactly one menu family`
- `every preset declares whether it is monophonic`
- `every preset has an author`
- `every preset parses with its parameters and rejects unknown ones`
- `check reports a preset parameter outside its range`
- `the schema file lists every preset`
- `a family voice renders through renderVoice as its family tests render it`
- per voice: `<preset> renders deterministically`, `<preset> is in tune within 10 cents
over its range`, `<preset> has a common level at velocity 1`, `<preset> has no DC
offset`, `<preset> starts and ends without a click`, `<preset> decays after the attack`
  / `sustains while held` / `dies away`, `<preset> renders within <budget> ms per note-second`
- `every preset, preset family and parameter has an English label`
- `music wav encodes 16-bit and 24-bit headers correctly`
- `music surface applies ops as one undoable step`
- `music surface undoes a run only while it is the latest change`
- `music editor opens the sample, plays, edits a note and exports wav and mp3` (E2E, Chromium)
- `music editor exports FLAC, a PDF score and score images` (E2E, Chromium)
- `music editor makes no third-party requests` (E2E: no jsDelivr font fetch)
- `check-web-build keeps music out of the initial shell bundle`
- `music marks: a slur runs from the first selected note to the last with a free number`
- `music marks: remove slur takes both ends of every slur touching the selection`
- `music marks: S toggles the slur over exactly the selection`
- `music marks: tremolo and ornaments go on every selected note, rests skipped`
- `music marks: a level dynamic marks the first note, an accent every selected note`
- `music marks: pizz. and arco mark the first selected note`
- `music marks: 8va spans the selection and ends on the next event`
- `music marks: a hairpin or text crescendo spans the selection`
- `music marks: expression words and rehearsal marks at the first selected note`
- `music marks tab edits the selection through undoable ops`
- `music marks: slur, trill and pizz. are saved and undone`
