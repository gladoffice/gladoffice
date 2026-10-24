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
  schema: 1
  meta: { title: string; composer?: string }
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
}
interface Bar {
  chords?: { beat: number; symbol: string }[] // beat: 1-based, whole beats of the bar
  notes: Record<string, NoteEvent[]> // per notes track; a missing track is a full-bar rest
  patterns?: Record<string, AutoPattern | null> // per auto track, over the section's
}
interface NoteEvent {
  pitch: number | null // MIDI 0-127; null is a rest
  dur: { base: 1 | 2 | 4 | 8 | 16; dots?: 1 } // whole … 16th; a dot on bases 1 to 8 only
  tie?: true // tied to the next event of the track (the next bar's first one at a bar end)
  vel?: number // 0-1, linear amplitude; 1 when omitted
}
interface Track {
  id: string
  name: string
  kind: 'notes' | 'auto'
  role?: 'pad' | 'arp' | 'bass' | 'drums' // auto tracks only
  pattern?: AutoPattern // auto tracks only: the default for every bar
  instrument: { preset: InstrumentPreset; params: Record<string, number> }
  mix: { gainDb: number; pan: number; reverbSend: number; mute: boolean; solo: boolean }
}
interface Master {
  reverb: { decay: number; preDelayMs: number; damping: number; wet: number }
  driveDb: number
  gainDb: number
  limiter: boolean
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
- **Drums are three tracks** (Kick, Snare, Hat), each an auto track with role `drums`, a
  drum preset and a row of 16th-note steps, so each has its own level, pan and reverb send.
- **Durations stop at the 16th** in phase 1, and a dot is allowed on whole to eighth
  notes only. Every duration is then a whole number of 16ths (a "tick"), so whatever a
  shorter note leaves behind is always expressible as rests. Time signatures have 2, 4 or
  8 as the lower number; a bar is `upper × 16 / lower` ticks.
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

Rests that fill a gap are the largest durations that fit, in order (a 7-tick gap is a
dotted quarter then a 16th).

## File format

`.gladmusic`, MIME `application/vnd.gladoffice.music+json`. UTF-8 JSON with
`"format": "gladmusic"` and `"schema": 1`. It is not a `.glad` kind: `.glad` belongs to
the artboard. It is in `textFormats` (`packages/platform/src/platform.ts`), so it is never
offered as plain text to rename.

- `serialize(doc)` writes keys in a fixed order, two-space indented, with every object or
  array that fits in 96 characters on one line (each note event on one line), and a final
  newline. `parseMusicFile` then `serialize` gives the same bytes.
- `parseMusicFile(bytes | text)` is the strict gate: unknown keys, wrong types, an
  unknown `format`, a `schema` other than 1, unknown track ids in `notes` or `patterns`,
  notes for an auto track, duplicate ids, `form` naming an unknown section, a duration
  outside the allowed set, a pattern that does not fit its role, or a parameter name the
  preset does not have, all throw `MusicFileError` with the JSON path. Values that are
  well-formed but questionable (a bar that is not full, a note out of an instrument's
  range, an unknown chord symbol, a parameter out of range) open, and `check` reports
  them.
- A score has at most 512 bars per section, 64 sections and 256 form entries;
  structural ops reject growth past these shared file limits atomically, including
  the form entry appended when a section is added or duplicated.
- The JSON Schema is generated from the same zod schema into
  `packages/music-core/schema/gladmusic-1.json` (`bun run --filter @gladoffice/music-core
schema`); a test fails when the committed file differs.

## Op catalog

`applyMusicOps(doc, ops) → { doc, summary } | { failure }` in `packages/music-core/src/ops.ts`
is the only way to change a score. The editor's UI, the in-app agent and the phase 2 CLI
and MCP server all call it. The batch is atomic: the first rejected op returns
`{ index, op, error, reason, usage? }` and the input is untouched. `musicOpCatalogBody()`
describes the ops for the agent's tool schema (`schemaOpsArray`) and the guide.

Addresses: `section` is a section id, `bar` and `note` are 1-based. `track` defaults to the
first notes track. A pitch is a MIDI number or a note name (`"F#5"`); a duration is
`{base, dots?}` or the short form `"4"`, `"8."`, `"16"`.

| Group     | Ops                                                                                                                          |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| notes     | `set_note`, `insert_note`, `delete_note`, `transpose`                                                                        |
| harmony   | `set_chord` (validated with tonal; `null` removes)                                                                           |
| structure | `add_bar`, `delete_bar`, `duplicate_bar`, `add_section`, `rename_section`, `delete_section`, `duplicate_section`, `set_form` |
| sound     | `set_track_instrument`, `set_track_mix`, `set_track_pattern`, `set_master`                                                   |
| song      | `set_global` (bpm, key, time signature), `set_meta`                                                                          |

- `transpose {section, bar?, note?, toBar?, toNote?, steps? | semitones?}` moves a range:
  `steps` moves diatonically in the key (the letter moves, the key signature's accidental
  applies, a chromatic note keeps its offset from the key), `semitones` chromatically.
- `set_global` with a new time signature re-fills every bar: events past the new bar
  length are cut, a shorter bar is padded with rests, drum steps are cut or padded.
  A new key does not move notes; `transpose` does.
- `set_track_instrument` with a new preset starts from that preset's defaults; `params`
  must name the preset's parameters, within their ranges.
- `set_track_pattern {track, pattern, section?, bar?}`: without `section` it sets the
  track's default; with it an override; `pattern: null` silences, `"inherit"` removes the
  override.

## Check

`checkScore(doc) → Issue[]` (`{ severity, code, message, section?, bar?, track?, note?,
beat?, value?, min?, max?, preset?, scope?, parameter? }`), for the
UI and phase 2's `music_check`: bars under- or over-full (`bar-underfull`,
`bar-overfull`), notes outside the instrument's range (`out-of-range`), unknown chord
symbols (`unknown-chord`), parameters out of range (`param-range`), a form that is empty.

## Arranger

`arrange(doc)` expands the form into a flat timeline (beats are quarter notes) and an
event list per track: `{ start, dur, pitches, vel, bar }` (`bar` is the bar's index in the
expanded form). Notes tracks follow their bars, joining tied notes of the same pitch
only when the previous event ends exactly at the next onset; an underfull gap drops
the pending tie and preserves the next note's onset and duration.
Auto tracks follow the chord timeline and their effective pattern in each bar:

- `pad {low}`: one event per chord span, every chord tone at its lowest MIDI pitch at or
  above `low` (the sample: A3 = 57); a span is cut where the pad is silenced.
- `arp {low, rootLow, order, rate, velocities}`: the tones are the root at or above
  `rootLow` and the chord tones at or above `low`; one step per `rate` note value, the
  order restarting at each chord.
- `bass {low, hits: [{beat, dur, interval}]}`: per chord span the root at or above `low`
  plus `interval` semitones, at `beat` within each bar-long stretch of the span, for hits
  that fall inside the span; each bar skips repetitions whose hits cannot reach it,
  so a long sustained chord does not cause quadratic pattern traversal.
- `drums {steps, pitch?}`: one 16th-note step per entry (a velocity, 0 is off), relative
  to the bar; `steps` has the bar's tick count.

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

- Oscillators use rotation recurrences and envelopes multiply per sample, so the sample
  renders in well under the budget; drums use `pitch`-independent voices.
- Every random value (a pad layer's phase, snare and hat noise) comes from a PRNG
  (`mulberry32`) seeded from the document seed and the event's own content (and a drum
  hit's place in its bar), never from render order; equal events render once. A bar renders the same wherever it sits, so a
  render of part of the piece equals the same slice of a full render.
- Mixing: constant-power pan, `gainDb`, a reverb send per track. Mute and solo as in a
  desk: with any track soloed only soloed tracks play.
- Reverb: a feedback delay network (eight lines, Householder mix, two input all-passes
  per channel, a lowpass per line for `damping`, `preDelayMs` before it), each line's
  feedback giving −60 dB at `decay` seconds, scaled so its impulse response has unit
  energy as the reference's noise impulse had. It is linear and deterministic; a partial
  render runs it from the start, so it equals the slice of a full render. (An FFT
  convolution with a seeded noise impulse was tried first and took 5 s for the sample.)
- Master: `× driveDb`, then `tanh` when `limiter` is on, then `× gainDb`. No normalizing,
  so partial renders match full ones.
- A render lasts until the last event's release ends plus the impulse length.
- `encodeWav(channels, sampleRate, bits: 16 | 24)`: RIFF/WAVE PCM, little-endian,
  clipped to ±1.

### Incremental rendering

`MusicRenderer` (in `music-core`, used by the editor's Worker) keeps rendered segments
per track × bar, keyed by their content (instrument, events relative to the bar, tempo,
seed). An update renders only new segments, applies the difference to the dry mix and
adds the reverb of the changed part of the send (the reverb is linear; the difference's
response is cut 1.5 × the decay after it ends, below −90 dB), then runs the master over
the changed span only. A change of tempo, length or reverb rebuilds the mix from the
cached segments.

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
- **Bravura** is `bravura.woff2` from `@vexflow-fonts/bravura` (SIL OFL 1.1), bundled as a
  hashed asset of our own origin and loaded only when the music editor opens. VexFlow's
  `Font.HOST_URL` (jsDelivr by default) is pointed at our origin before any render, and
  the font is loaded with an explicit URL, so nothing is requested from a third party.
- **Selection and keys**: click a note to select it, Shift-click to extend to a range.
  ↑/↓ move the selection a step in the key; with Ctrl/⌘ an octave, with Shift a
  semitone. Number keys set the duration with **MuseScore's real defaults: 3 = 16th,
  4 = eighth, 5 = quarter, 6 = half, 7 = whole** (owner, 2026-10-23, through try-0a: the
  brief's list was one off). 1 (64th) and 2 (32nd) are not in phase 1 and show a hint.
  `.` toggles the dot, `0` and Delete make a rest, N inserts a copy of the selected note
  after it and selects it. Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Ctrl+Y) undo and redo.
  The score is in the Tab order; Alt+↑/↓ switches notes tracks at the same musical
  position, and ←/→ starts or moves note selection across bars. Shortcuts run only on
  the score surface or editor body; native controls keep Space and Enter activation.
  N at a bar boundary inserts before the existing next bar's first event, using the
  same push/cut rule as insertion inside a bar.
- **Insert**: clicking a rest on the staff turns it into a note at the clicked pitch
  (the key signature's accidental applies); N steps on.
- **Chords**: clicking above a bar opens its chord editor at that beat, with the diatonic
  chords of the key as suggestions; an unknown symbol is refused with a message.
  The toolbar's Add/Edit chord button and C open the selected bar and beat (beat 1
  for a bar selection); Escape closes the editor and returns focus to the score.
- **Bars and sections**: add, duplicate and delete from the toolbar and the bar's context
  menu; add, rename and delete sections; edit the form.
  Bar toolbar actions use the explicitly selected bar in either view and are disabled
  without one; the full score remains read-only for notes and chords.
- **Panel**: per track the preset, every preset parameter (sliders), gain, pan, reverb send,
  mute and solo; the master (reverb, drive, gain, limiter); song settings (title,
  composer, tempo, key, time signature).
- **Transport**: play, stop, loop, tempo. Playback renders in a module Worker (same
  origin, `worker-src 'self'`) and plays through one `AudioBufferSourceNode`. After an
  edit the next render replaces the buffer; playing continues from the same place, in the
  loop too. Render and Worker failures stop playback, clear the busy state, reject pending
  sample requests and WAV exports, and show a message explaining how to retry; out-of-range
  numeric settings block synthesis while the score stays open for correction.
  Stop and disposal cancel Play even while it awaits audio activation or the first render.
- **Selecting bars** (both views): a strip of bar numbers runs above each system. A click
  on a bar number, or on a bar's empty area (away from every staff; in the full score
  anywhere in the bar), selects that bar; Shift-click extends to a range; dragging along
  the strip selects the bars it crosses. Escape clears. In the melody score, selected
  notes count as their bars.
- **Loop**: a toggle in the transport (tooltip: loop the selected bars, or the whole song
  when no bar is selected). On, it loops the selected bars, or the whole song; a new bar
  selection moves the loop; an edit keeps it playing where it is. The looped bars show a
  tinted band and a bracket on the bar-number strip. In the melody score a bar plays
  where the form first has it; in the full score bar n is the n-th bar played.
  Tests (`apps/music/tests/loop.test.ts`): `selects bars in the full score: a click picks
a bar, shift extends to a range`, `loops the selected bars of either view, the form
written out in the full score`, `loops the whole song when no bars are selected`, `wraps
playback inside the loop`.
- **Playback cursor**: a line at the playing time. VexFlow lines the staves' notes up by
  time, so every staff's note starts make the bar's time grid; a whole-bar rest is drawn
  centred and is left out of it; beat 1 of a bar with no note is where the notes start.
  Test: `at beat 1 of every bar the cursor is at the bar first note, in both views`.
- **Check**: issues are listed under the score and their bars are marked.
  Issues carry structured code parameters and keep English fallback text for agent
  callers; both issue tooltips use the current dictionary, including locations and
  numeric ranges. Existing warnings, chord errors and full-score hints also follow
  live language changes. Overlays clamp to an 8 px viewport margin, flip above their
  anchor when needed and scroll internally when taller than the viewport.
- **Theme and language**: chrome takes the tokens and `--kind-music*`; 21 languages, live.
  Selection, cursor, loop, bar-number, issue and chord-hover feedback use semantic
  light/dark tokens; the paper, notation ink and paper edge stay fixed.
- **AI**: phase 1 has no AI control of its own; the shell's agent dock reaches the editor
  through its agent surface. `setAi` is kept for the controls phase 2 adds.

### Full score

A toggle on the toolbar switches the score between **Full score** (every track,
read-only; the default, owner 2026-10-23) and **Melody score** (the notes tracks and the
chord symbols, editable). The choice is remembered per document in this browser
(`localStorage['gladoffice-music-view:<file id>']`, wrapped so a blocked storage only
loses the memory).

A score with only auto tracks has no melody systems; Melody score shows a short hint to
open Full score, and its empty layout contains no non-finite widths.

- Bars follow the form, repeats expanded (the arranger's timeline), so a section played
  twice is written twice; section names mark each pass.
- One staff per track, in track order, labelled with the track's name:
  - notes tracks as written;
  - pad, arpeggio and bass tracks from the arranger's events (`arrange()`), so the
    accompaniment shows as real notes, section and bar pattern overrides and silenced
    bars included. Simultaneous notes are one chord; a note lasts until the next one
    starts, the bar line splits it with a tie, and lengths that are not one note value
    are written as tied notes. A staff whose notes go both well below and well above
    middle C (lowest under G3 and highest over E4, spanning more than two octaves) is a
    grand staff, split at middle C; otherwise the clef follows the range (bass clef when
    most notes are below middle C);
  - the drum tracks merge onto one percussion staff, labelled Drums, with a percussion
    clef and no key signature: kick on the bottom space (F4), snare on the third space
    (C5), hi-hat above the top line (G5) with an x notehead; another drum-role preset
    sits on E5.
- Systems break by the page width, as in the melody view, and never run past the page.
- Read-only: a click selects the bar (see Selecting bars) and explains itself. On an auto track: the notes
  come from the chord symbols and the track's pattern, changed in the Tracks panel. On a
  notes track: switch to Melody score to edit. Keys do not edit.
- Tests (`apps/music/tests/full-score.test.ts`): `music full score expands auto tracks
into staves with the arranger's pitches`, `music full score merges drums onto one
percussion staff`, `music full score respects silenced bars and ties held chords`,
  `music full score fits every system in the page`; `music editor opens in the full score
and remembers the view per document` (`apps/music/tests/mount.test.ts`).

### New song

New Song opens a starter, not an empty page (owner, 2026-10-23): eight bars in C major,
4/4, chords C – G – Am – F twice, the default pad, arpeggio, bass and drum tracks
playing, and an empty melody track, so Play makes music at once and only the melody is
left to write (`apps/music/src/starter.ts`). While no notes track has a note, a banner
says so and offers **Open the example song** (and, once the music library is on this
branch, **Music library…**). Test: `starts a new song from a starter that plays: chords
and accompaniment, no melody` (`apps/music/tests/mount.test.ts`).

### Agent surface

Created with `createAgentSurface` only when `context.agentSessionId` is present, domain
`music`:

- `music_read {section?}`: the score as compact JSON (meta, global, form, tracks with
  their settings, each section's bars with chords and notes as `pitch-name/duration`)
  plus the check issues.
- `music_apply {ops}`: one batch of `applyMusicOps`, one undo step.
- `guide {topic}`: the op groups' fields and rules.
- Run undo undoes a run's batches while they are still the latest changes, and answers
  `not-latest` after a later edit, as Code & Text does.

### Shell

Kind `music`: `EditorKind`, `editorKinds`, `editors` (`gladmusic`), Home's card, `NEW_KINDS`,
the in-page loader, `editorSources`, prefetch, the tile glyph, the AI instruction editors,
the PWA `file_handlers`, the desktop `fileAssociations`, the MIME table and the kind
colours (decided by the agent, change if you disagree: a magenta, base `#C2185B`, accent
`#AD1457` / hover `#880E4F` light, `#F06292` / `#F48FB1` dark).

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

## Out of scope for phase 1

The multi-voice UI, ties across bars in the UI, tuplets, key or time changes mid-piece,
MIDI and MusicXML, the MCP/CLI `music` domain, AI composing beyond the generic ops,
SoundFont instruments, Firefox and WebKit E2E.

## Acceptance (test names)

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
- `auto-only melody view offers Full score instead of drawing missing staves`
- `transposes selected notes by an octave with Ctrl or Command arrows only in melody view`
- `inserts at the next bar boundary without overwriting its first note`
- `bar toolbar actions use the selected full-score bar and disable without a selection`
- `keyboard users switch tracks and add or edit a chord at the selected beat`
- `native controls keep Space and Enter while score Space toggles playback`
- `chord editors and context menus flip and clamp inside the viewport`
- `music check exposes structured issue values, ranges and locations`
- `issue tooltips format codes and locations using the current dictionary`
- `existing warnings, chord errors and full-score hints follow live language changes`
- `music feedback overlays use shared light and dark tokens while paper stays fixed`
- `music file round-trips the sample score byte-identically`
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
- `music synth partial render equals the matching slice of a full render`
- `music synth keeps the sample's peak below 0 dBFS`
- `music renderer re-renders only the changed track and bar`
- `music wav encodes 16-bit and 24-bit headers correctly`
- `music surface applies ops as one undoable step`
- `music surface undoes a run only while it is the latest change`
- `music editor opens the sample, plays, edits a note and exports wav` (E2E, Chromium)
- `music editor makes no third-party requests` (E2E: no jsDelivr font fetch)
- `check-web-build keeps music out of the initial shell bundle`
