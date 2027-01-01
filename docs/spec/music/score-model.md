<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: packages and score model

Part of [music.md](../music.md).

## Packages

| Path                  | What                                                                                       | License    |
| --------------------- | ------------------------------------------------------------------------------------------ | ---------- |
| `packages/music-core` | DOM-free score model, file format and JSON Schema, op catalog, check, arranger, synth, WAV | Apache-2.0 |
| `apps/music`          | The Svelte 5 editor, mounted in the shell page like Code & Text                            | Apache-2.0 |

`music-core` runs in the browser, in a Worker and in Node (Vitest, and the phase 2 CLI). It
imports no DOM API and no Web Audio. Its only dependencies are `zod` (the op and file
schemas, as the text catalog does) and tonal's sub-packages (`@tonaljs/chord`,
`@tonaljs/key`, `@tonaljs/note`).

## Score model

```ts
interface MusicDoc {
  format: 'gladmusic'
  schema: 1 // the file format's version (format-ops.md, File format)
  meta: MusicMeta // the common metadata (title required) and transcription?: format-ops.md, Song metadata
  global: { bpm: number; key: string; timeSig: [number, number]; fills?: true } // key: "D major", "B minor"; fills, 2.2: Accompaniment styles › Drum fills
  seed: number // every random value of a render derives from it
  sections: Section[] // in the order the score shows them
  form: string[] // section ids in play order; a section may repeat
  tracks: Track[]
  master: Master
  extensions?: Record<string, unknown> // any JSON object, kept verbatim (format-ops.md, File format)
}
interface Section {
  id: string
  name: string
  bars: Bar[]
  patterns?: Record<string, AutoPattern | null> // per auto track: an override, null = silent
  mix?: Record<string, { gainDb?: number; mute?: true }> // schema 4: per track, this section only
  extensions?: Record<string, unknown> // any JSON object, kept verbatim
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
  ramp?: { bpm: number; bars: number; at?: number } // rit. or accel.: reach bpm over this many bars (at: Played tempo and loudness)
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
  // as the file wrote it: an unknown preset or parameter name is kept, not played
  // (format-ops.md, File format › Renamed and removed instruments)
  instrument: { preset: InstrumentPreset; params: Record<string, number> }
  mix: { gainDb: number; pan: number; reverbSend: number; mute: boolean; solo: boolean }
  clef?: 'treble' | 'bass' | 'alto' | 'tenor' // schema 4, notes tracks: none = chosen (Tracks › Clef)
  transpose?: number // 2.2, notes tracks: semitones it sounds from where it is written (Tracks › Written key)
  extensions?: Record<string, unknown> // any JSON object, kept verbatim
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
  exports do not carry it (they have no per-section mix).
- **Curves** (2026-12-30). A track's volume and pan can move over time: `Bar.curves` holds, for
  a track, points `{at, value}` in ticks from the bar's start, so they stay with their bar when
  bars are added, copied, moved or deleted. The dynamics of a note scale its velocity where it
  starts, so they reach neither a held note, nor an accompaniment track, nor the pan; a curve
  does. Volume points are dB added to the track's level and its section mix (−60 to 12, −60 is
  silence); pan points stand in place of the track's pan. Played, a repeat's points again each
  time, they make one curve, straight over time between points, holding before the first and after
  the last (`playedCurve`, `packages/music-core/src/curves.ts`; the same `CurvePoint` as Audio's,
  `@gladoffice/gladformat/curve`). Freezing and duplicating a track keep them, deleting it drops
  them, a bar made shorter drops the points past its end, `stretchRhythm` moves them with the
  notes. The renderer shapes the track's segments before they are mixed (Synthesizer), so the
  reverb send follows the volume; a song without curves is rendered as before, to the bit. MIDI,
  MusicXML and ABC exports leave them out and say so. Tests: `packages/music-core/tests/curves.test.ts`.
- **Clef changes** (2026-12-31). `Bar.clefs` names, for a notes track, the clef its staff is read in
  from that bar's start to the track's next change (format-ops.md, Tracks › Clef changes).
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
`setGlobal` does (a tuplet group that no longer fits becomes rests).

### Schema 2: classical notation

Everything here is optional and additive. "Schema 2", "Schema 3" and "Schema 4" name the
feature groups as development added them; the file has one version (format-ops.md, File
format), so a group's name says nothing about how a score is written.

- **Tuplets.** `tuplet: {n, m, unit}` on the first event of a group: n notes of `unit`
  in the time of m (a triplet of eighths is `{n: 3, m: 2, unit: 8}`). The group is that
  event and the following events of its voice (grace notes aside) whose written
  durations add up to exactly `n × unit`; each sounds for `written × m / n`. The group
  lasts `m × unit` ticks, always a whole number. Groups do not nest and stay in their
  bar; a group that does not close exactly is a parse error. `2 ≤ n ≤ 16`,
  `1 ≤ m ≤ 16`, `n ≠ m`.
- **Grace notes.** `grace` marks a note that takes no bar time (`dur` is how it is
  written). It belongs to the next non-grace note of its voice in the bar. An acciaccatura
  plays a 32nd (or half the main note when that is shorter) on the beat and delays the
  main note by as much; an appoggiatura takes its written length (at most half the main
  note) from the main note. Grace notes with no note after them in their voice and bar
  (the bar ends, or a rest comes next) are **after-graces** (2026-12-12; MusicXML and
  MuseScore write a trill's written ending, the Nachschlag, so): they belong to the
  voice's note before them and take their lengths, figured the same way, from its end,
  so the note ends early and they finish at its written end. A grace note with no
  sounding note on either side (after a rest, or alone) is a check warning
  (`grace-dangling`) and is not played. Grace notes are never rests, tied or in a
  tuplet's count.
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
  start (after its `tempo`, if any; from its `at`, Played tempo and loudness) to `bpm` over `bars` bars (cut at the section's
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
  that ends the passage, and `ending: [passes]` on the bars of a volta (a bar is skipped
  on passes it does not list). The arranger writes them out (`playOrder`, the one unfold
  every player, export and view uses): `|: 1 2 [3 e1 :|] [4 e2]` plays 1 2 3 1 2 4.
  Repeats nest (owner, 2026-12-11), with the same fields: a `repeatStart` opens a repeat,
  a `repeatEnd` closes the innermost open one, so `|: 1 |: 2 :| 3 :|` plays 1 2 2 3 1 2
  2 3. Each pass of an outer repeat takes its inner repeats again, from their first
  pass. A repeat end with no open start goes back to the section's first bar, or to the
  bar after the previous outermost repeat end and its voltas. A bar's pass is that of
  the innermost open repeat (1 outside every repeat), and so are its voltas.
- **Where a repeat ends.** A repeat ends when its end bar is played on its last pass
  (`repeatEnd` reached). A repeat with voltas also ends at the first bar after its volta
  group: a bar with no `ending`, a bar whose `ending` lists pass 1 after one that does
  not (the next group), or a bar that starts a repeat. Until then every `repeatEnd` in
  the group is that repeat's own: it goes back while the pass is below its count and
  plays on otherwise, so `|: 1 [2 e1 :|] [3 e2 :|] [4 e3] 5` with counts 2 and 3 plays
  1 2 1 3 1 4 5, and a stray `:|` on the last volta (`|: 1 [2 e1 :|] [3 e2 :|] 4`)
  plays 1 2 1 3 4. A volta bar that also starts the next repeat ends the volta group's
  repeat and plays as its last volta on that pass (Mendelssohn's Wedding March, bar 18);
  its ending is not a volta of the repeat it opens, so that repeat plays it on every pass.
  So an outer volta right after a closed inner repeat follows the outer repeat:
  `|: 1 |: 2 :| [3 e1 :|] [4 e2 :|] 5` plays 1 2 2 3 1 2 2 4 5. One bar holds one start
  and one end, so two repeats cannot start (or end) on the same bar.
- **D.C., D.S., Fine and Coda** inside a section: `jump: 'dc' | 'ds'` on a bar goes, at
  its end and once (after the bar's own repeat), back to the section's first bar or to
  the bar with `segno`. From there no repeat is taken, outer or inner (common practice:
  repeats are not played again after a D.C. or D.S. unless marked, and the model has no
  such mark), and each volta group plays only its own last ending; play stops after a bar with
  `fine`, or goes on at the next bar with `coda` after a bar with `toCoda`.
- Tests:
  - `music arrange expands repeats and voltas`
  - `music arrange follows D.C. al Fine and D.S. al Coda`
  - `music arrange unfolds nested repeats`
  - `after D.C. each volta group plays its own last ending`
  - `music arrange gives a volta group with more than one repeat end to its own repeat`

### Schema 3: performance marks

The marks classical sources write that change how notes are played or drawn
(owner, 2026-10-24: they were dropped by the first MusicXML importer). Like schema 2,
everything is optional and additive.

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
  (`slur-open`) and is not drawn (unless it pairs on the other staff of its grand staff, editor.md,
  Bar context; check pairs it the same way when the two tracks name the same `part`: a
  start left over in its track takes the next free, later end of its number in the
  neighbouring track of that part, at most twelve bars on, 2026-12-12); an end with no
  start is ignored for playback and not drawn. In playback, every note of the slur's voice from its first to its last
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
(Score model, Section mix; 2026-11-14).

#### Import fidelity

What the classical imports lost in their second review (2026-10-24): marks and timings
that sound, which schema 3 could not hold. As before, everything is optional and
additive.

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
  the whole spread at most half of the event's sounding length, or of its shortest pitch's
  when a tie or the pedal holds others on (`a rolled chord whose first note is tied on leaves
its short notes half their length`); each pitch still ends at the event's end. A chord of one pitch is not rolled. The score draws a wavy line
  before the chord (ending in a downward arrowhead at the bottom for `down`).
- **Chord velocities** (`chordVel`): the velocity of each pitch in `chord`, in the same
  order and of the same length; `vel` stays the velocity of `pitch`. A MIDI chord whose
  notes have different velocities keeps them here instead of the highest one.
- **Pedal inside an event** (`pedalAt`): a sustain pedal mark that falls inside an event
  (`0 < at <` the event's sounding length, in ticks from its start, increasing) instead
  of at an event's start, so a mark that no event starts with keeps its exact time. It
  plays as `pedal` does at that time and is drawn at that place under the staff.
- **Larger tuplets.** `n` and `m` go up to 64 (schema 2: 16; 32 until 2026-12-12), as
  Liszt's 17:12 runs and the 59:16 and 63:16 cadenzas of his Hungarian Rhapsody No. 2.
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

#### Played tempo and loudness

Owner decision, 2026-12-11: imported classical pieces play their tempo changes and
loudness as written, not approximated. Mid-bar tempos (`tempoAt`) and hairpins were
already in the model; two optional fields complete it, so every older file opens and plays
as before.

```ts
interface Bar {
  ramp?: { bpm: number; bars: number; at?: number } // at: the ramp starts at this tick of the bar
}
interface NoteEvent {
  soundLevel?: number // 0-1.3: a dynamic level that is heard and not printed
}
```

- **A ramp may start inside its bar.** `ramp.at` (`0 < at <` the bar's ticks, a whole
  number) starts the rit. or accel. at that tick; before it the bar plays at the tempo
  before. The ramp still ends at the end of its `bars`-th bar (counting its own), so
  `bars: 1` ramps over the rest of the bar. Inside one bar, changes apply in time order:
  a `tempoAt` before `at` sets the tempo the ramp starts from, one after it ends the
  ramp, as before. A ramp starts from the tempo playing at its start, also when another
  ramp is still running there (it replaces that one).
- **Ramps follow the play order.** A ramp runs, and its target holds, only through the
  bars played after it in a row. Where playback jumps (a repeat, a volta, D.C. or D.S., a
  section of the form), it goes on at the tempo the section's marks give before that bar in
  written order, leaving out the bars of other endings: a rit. in a first ending never
  slows the second, and after endings left behind the one played last counts.
- **Default amount.** The model stores a ramp's target, so it plays the same everywhere.
  Where a source writes rit., rall. or accel. without a tempo to reach, the importer
  stores the default amount: rit. and rall. reach 0.75 × the tempo last written before
  them (a tempo mark, a restored tempo or a target, never a default an earlier ramp
  reached, so rit. after rit. does not compound), accel. 1.33 ×, rounded to a whole BPM
  and kept inside the tempo range (Interchange, MusicXML).
- **Sound-only dynamics.** `soundLevel` sets the track's dynamic level from this event
  on, as a level dynamic (`dyn`) with that velocity scale does: it holds until the next
  mark, a running hairpin ends at it with this level as its target, and a hairpin may
  start at it. It is never drawn. An event with a `dyn` ignores it. The importer writes it
  for MusicXML's `<sound dynamics>` where no dynamic is written (Interchange, MusicXML).
- **Editing.** The editor has no control for either field: they come from imports, the
  score draws a ramp's rit. or accel. from its `at`, and agents, the CLI and MCP set them
  with `setBar {ramp: {bpm, bars, at}}` and `setExpression {soundLevel}` (format-ops.md, Op
  catalog). The file text writes them as `ramp=BPM:BARS:AT` and `soundLevel=0.55`.

Tests (`packages/music-core/tests/played-tempo.test.ts`): `music plays a rit. over N bars
as a linear tempo ramp`, `music plays a ramp that starts mid-bar from its tick`, `music
plays a mid-bar tempo change at its tick`, `music plays a ramp only on the bars that follow
it in play order`, `music plays a sound-only dynamic at its level`,
`music file round-trips ramp at and soundLevel`, `music refuses a ramp at outside its
bar`, `music ops setBar and setExpression set ramp at and soundLevel`, `music score draws a
mid-bar ramp from its tick`.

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
  it differs from 1 (`setMaster` with 1 removes it), so a score that keeps the default
  is written exactly as before. Amounts outside 0-2 open, and `check` reports them.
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
  Re-balanced 2026-10-25 ([music-library.md](../music-library.md) → Re-balance for the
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
  slice of a full render; the editor's renderer, for an edit or from a later place, starts
  the detector at rest a second before the reverb's warm-up and matches a full render to below
  −90 dBFS (Incremental rendering).

#### Lyrics and blended chords

Owner, 2026-10-25 (pre-launch editing, part 1): sung text under the notes, and a notes
track that can play a chord the way an auto pad does, so an auto track can be frozen
into notes without changing its sound (Tracks › Freeze). Like the rest of schema 4,
both are optional and additive.

```ts
interface NoteEvent {
  // … schemas 1 to 4 …
  lyric?: Lyric[] // one syllable per version and verse: versions in the song's order, verses increasing
  blend?: true // the event's pitches sound as one voice of the instrument
}
interface MusicDoc {
  // … 2.1: the song's lyric versions (owner decision, 2026-12-03; format-ops.md, Lyric versions)
  lyrics?: { default: string; versions: Record<string, { lang: string; name?: string }> }
}
interface Lyric {
  text: string // 1-40 characters
  version: string // the lyric version it belongs to, one of the song's `lyrics.versions`
  verse?: number // 1-8; 1 when omitted
  syllabic?: 'begin' | 'middle' | 'end' // where the syllable sits in its word; omitted: a whole word
  extend?: true // the syllable holds over the following notes (a melisma line)
}
```

- **Lyrics** belong to notes, not rests (a rest with a lyric is a parse error), and to
  one voice. A syllable with `begin` or `middle` is followed by a hyphen in the next
  syllable of its verse; `extend` draws the melisma line to the last note before the
  verse's next syllable. Lyrics sound only on a
  track whose instrument sings ([singer.md](singer.md)). `setLyric` and `setLyrics` write them
  (Op catalog); MusicXML keeps them both ways (Interchange › MusicXML). The notation
  layer is in `apps/music`; core keeps no layout data.
- **Lyrics on the score** (2026-10-28, MCP test pass): the score (editor, PDF, images)
  draws the default lyric version (the one the editor's Lyrics menu shows) and nothing of the
  others; it draws each verse of it as a line of serif words under its staff, below the staff's lowest
  note, and below its dynamics and hairpins (and pedal marks) when the staff has them.
  Each syllable is centred on its notehead; a hyphen sits between a `begin` or `middle`
  syllable and the next one of its verse (after the syllable at the end of a line); an
  `extend` syllable draws its melisma line to the last note before the verse's next
  syllable. Verses stack in increasing order.
- **Room for lyrics** (owner, 2026-12-03, Alpha): syllables never touch or overlap, in
  any script. Before the bars are justified, each sung note's column is at least as wide
  as its widest syllable over all verses (as drawn, tatweels included), plus a gap of
  8 px, and a hyphen after it adds its own width and a little room (a beat that several
  voices or staves sing needs its widest syllable's room once): the bar's natural
  width counts this room beat by beat over all its staves and voices (each beat as wide
  as its widest note or syllable there), and the drawing gives each note that room on both sides of its
  notehead (VexFlow spaces notes by their modifiers' widths), so short notes under long
  syllables spread out. Systems break on these widths. A single bar whose syllables need
  more than a whole system gets the room scaled down to the bar, after a notehead's room
  for every beat without words (of any voice, sung or not) and VexFlow's padding of every
  column: its notes stay inside the barlines, and only then may its words touch. Tests:
  `music notation spaces short notes so no two syllables of a verse touch, in any script`,
  `music notation keeps each staff’s syllables apart when the staves sing different words on
the same beats`, `music notation keeps every note inside its bar when a bar of long
syllables cannot fit the system`.
- **Two voices' words**: a verse is one line under the staff, whichever voice sings. When two
  voices of a staff sing different words of a verse on the same beat somewhere in a system, that
  verse takes a line for each voice there, the lower voice number above, and the next staff moves
  down for it (`lyricRows`). Voices that take turns, or sing the same word, share the line. The
  lyrics field writes on the voice's own line. Tests: `music lyrics: two voices with different
words on a beat have a line each`, `music lyrics: voices that take turns or sing the same word
share the line`.
- **Right-to-left interface**: the score's systems, with the names, chords and bar numbers
  over them, and the piano keyboard are laid out left to right in every interface language.
  Test: `the score and the piano run left to right in the Arabic interface`
  (`e2e/web/rtl-time.spec.ts`).
- **Right-to-left lyrics** (owner request, 2026-12-03, Alpha): Hebrew, Arabic, Persian and
  other right-to-left lyrics follow the engraving of right-to-left vocal scores in Western
  notation. Time still runs left to right, so syllables stay under their notes in score
  order; only each syllable's own text runs right to left. A syllable whose first strong
  letter is right-to-left is drawn with `direction="rtl"`, centred on its notehead
  (`text-anchor="middle"`), so its punctuation lands on the correct side; the editor, the
  SVG and PNG images and the PDF draw the same text. The PDF shapes these words in the
  GladOffice fonts of their scripts: each character goes to the face slice that has it
  (marks, tatweels and spaces with the character before them, else their own script's; a
  character of no script, such as U+061F, its own family's, else the letter's before it;
  U+3000 and CJK punctuation beside Latin letters, Noto Sans SC's; a tab or a line break is a
  space), each piece of one slice is
  shaped, and the pieces are laid out in visual order, kept as real text. The CLI
  (`music render`) does the same with the fonts read from disk (the checkout's or
  `GLADOFFICE_FONTS_DIR`'s, else the script fallbacks its package carries, fonts.md, Script
  fallback);
  its other words stay in the standard Times faces, and a word those cannot draw (CJK)
  goes the shaped way too. It spaces the lyrics by the same faces' widths (`music render spaces
Hebrew and Arabic lyrics by the faces the PDF draws them in`), and a release build of the
  package refuses to leave one of its font files out (`a release build names the font file a
partial asset checkout lacks`). Words of both kinds are written in score order, so a verse that
  mixes directions reads back in order, and digits inside an Arabic syllable keep theirs; a
  joiner stays in one run with the letters beside it (`music score PDF shapes Arabic letters
around a joiner in one run`, `music
score PDF reads a verse of both directions back in score order`, `music score PDF reads
Arabic-Indic digits inside a syllable back in their order`). Nothing is left out silently: a
  character no font draws, a space among them (U+205F), is listed (the editor's export report; the CLI refuses, code `unsupported` naming the
  characters, unless
  `--allow-missing-fonts`, then `detail.missing`), and the CLI's `detail.warnings` says
  that the extraction order of mixed-direction text is approximate: a syllable that itself
  holds several words or both directions. No hyphen
  follows a right-to-left syllable. An Arabic-script word split over notes keeps its
  joined letters: when a
  syllable continues (`begin` or `middle`) into the next and its last letter joins on to
  the next letter (a dual-joining letter, such as س or ل, not ا, د, ر or و; `arabic-joining.ts`, generated from Unicode's ArabicShaping.txt by
  `tools/gen-arabic-joining.mjs`) and the next
  syllable starts with an Arabic-script letter, the drawn syllable ends with a tatweel
  (U+0640) and the next one starts with one (سـ ـنة), so the letters take their medial
  and final forms. The tatweels are added at drawing time only: the stored text stays as
  typed, a tatweel already typed at that edge is not doubled, and a Latin, Hebrew or
  other syllable next to an Arabic one gets none. Joining is decided over each voice's
  whole verse in score order (the layout settles it before drawing), so a word split across
  a system break, or with another voice's syllable between, joins as it reads. Extender
  lines run to the right, as in every score. Tests: `music lyrics join a split Arabic word
with tatweels after a dual-joining letter`, `music lyrics: a word split across a system
break joins as its whole verse reads`, `music notation joins a voice’s syllables among
themselves and across a system break`, `music score PDF keeps every character a
GladOffice face draws, spaces and second faces too`, `music score PDF keeps Arabic
punctuation, digits and marks that only the script’s face draws`, `music score PDF names the
characters no font can draw instead of dropping them silently`, `music score PDF names a mark or
a space the face lacks after a Latin letter`, `music score PDF takes a tab or a line break in a
title as a space`, `music render PDF
refuses to leave out characters no font draws, unless told to`.
- **Blended chords** (`blend`): a note with a `chord` whose pitches the arranger plays as
  one event of all its pitches (`pitch` first, then `chord`) at the event's velocity, as
  an auto pad's chord is: the synthesizer renders it as one voice, dividing the chord by
  its size, instead of one sound per pitch. A blended note ties to the voice's next
  event when every pitch is tied and the next event has the same pitches. Ornaments are
  not realised on a blended note, a tremolo repeats the whole chord, and `arp` does not
  roll it. `blend` on a rest, a grace note, a single pitch or with `chordVel` is a parse
  error. MusicXML and MIDI have no such sound setting: MusicXML export reports it as
  dropped; MIDI writes the pitches as notes.

### Kept MusicXML elements

Owner decision, 2026-12-11: a score keeps, as written, every MusicXML notation element the
model does not hold, even though the editor and the player ignore it, so that a MusicXML
import exported again gives it back (interchange.md, MusicXML › Kept elements). Both fields
are optional and additive (format 2.1, before Alpha): a score without them is unchanged.

```ts
interface NoteEvent {
  /** MusicXML elements of this note the model does not hold, as written */
  extra?: { xml: string; pitch?: number }[]
}
interface Bar {
  /** MusicXML elements of this bar the model does not hold, as written: per track, at a tick */
  extra?: { track: string; at: number; xml: string }[]
}
```

- **One element each.** `xml` is one well-formed MusicXML element (at most 4,000
  characters); its root says what it is and where an export writes it. A note entry's root
  is a child of `<notations>` (`technical`, `articulations`, `ornaments`, `dynamics`,
  `glissando`, `slide`, `non-arpeggiate`, `other-notation`, …) or one of the note's own
  `cue`, `lyric`, `play`, `listen`. A note entry of a chord's other pitch names that pitch
  in `pitch`. A bar entry's root is a child of `<measure>`: `direction`, `attributes`,
  `barline`, `sound`, `figured-bass`, `grouping`, `link`, `bookmark`, `listening`; it
  belongs to the notes track `track` at `at` ticks from the bar's start (a whole number;
  past the bar's end it is written at the end). Its place is the model's own: the fragment
  holds no `<offset>` and no `<staff>` (the track is the staff, `at` the time), and a
  direction's `<voice>` is its voice in the score.
- **Edits.** A note entry belongs to its event: it moves with it, and goes when the event
  is deleted or made a rest (deleteNote, setNote with no pitch); a note split into tied
  pieces (stretchRhythm) keeps it on the first piece. Changing a pitch keeps it: a chord pitch's entry follows that
  pitch when it moves (moveNotes, transpose, transposePiece) and goes when that pitch is
  removed from the chord (deleteNote with `pitch`); an entry whose `pitch` the event no
  longer has is written on the chord's first note. A bar entry belongs to its bar and
  track: it moves, is copied and goes with the bar, goes when its track is deleted, and is
  copied with the track by duplicateTrack (as many as the bar's cap leaves room for, so the
  score still saves). Clearing a bar's notes keeps its bar entries; stretchRhythm drops the
  bar entries of the bars it rewrites (their ticks are in the old bars). Tests: `music kept
MusicXML: a note's entry goes with its note and stays when its pitch changes`, `music
kept MusicXML: a bar's entry goes with its bar and its track`, `music kept MusicXML: a
note made a rest, or a stretched bar, drops what it kept`.
- **Never shown or played.** No render, playback, check or editor control reads an entry,
  and none writes one other than as above; the MusicXML import writes them and the MusicXML
  export reads them. The file's notation is one notation everywhere, so `music read` prints
  an event's `xml=` marks and setBarNotes takes them back as written (a bar rewritten
  without them drops them). MIDI, ABC and audio do not carry them.
- **Data only** (architecture.md, Outside content). A fragment is never parsed into a page
  or drawn as markup. The file reader checks its length and the counts (at most 16 per
  event, 256 per bar) and that a bar entry's track is a track of the score; the MusicXML
  export writes only an entry that parses as one element with an allowed root for its
  level and no declaration, DOCTYPE, entity, comment or CDATA, and reports any other as
  dropped (`kept MusicXML element not written: <root>`), so a crafted file fails safely.
  Kept text that holds `|` is braced in the file, since setBarNotes reads `|` as a bar line.
