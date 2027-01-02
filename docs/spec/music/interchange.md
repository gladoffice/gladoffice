<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: interchange

Part of [music.md](../music.md).

## Interchange

Other formats come in through File › Import and go out through File › Export, besides
the `.gladmusic` file. Importers and exporters live in `packages/music-core/src/interchange/`
(DOM-free, so the CLI and batch scripts use them too); compressed audio in
`apps/music/src/audio-encode.ts`. Every importer and exporter returns a **report**
(`InterchangeNote[]`: `{kind: 'dropped' | 'approximated', part?, measure?, what}`) of
everything it could not carry over exactly, by part and measure, so a converted piece
shows where it deviates. Exporters write auto tracks out as notes (the arranger's events).
The editor shows a report in its **Conversion report** dialog, grouped: notes of the same
kind, part and text are one line with their measures as runs (`groupReport`,
`measureRanges` in `interchange/report.ts`), so MIDI's chord symbols dropped bar by bar read
"Dropped — Verse, measures 1–28: chord symbols dropped"; a note with no measure stays a line
of its own beside the same note with measures. At most 50 lines, then "and N
more". The title is the dialog's own (`dialogs.alert(message, title)`), and a long body
scrolls between it and OK, which stay in view in a short window (the shell's confirm dialog);
a body that opens overflowing is a tab stop, so the keyboard can scroll it where the browser
does not make scrollers focusable (Safari). An app with no dialog (the hidden editor of
Batch convert, the CLI's office page) keeps the title and message as one note (their shared
`quietPlatform`, `@gladoffice/platform/quiet-platform`).
Acceptance: `groupReport puts one note per kind, part and what, with its measures`,
`groupReport keeps a note with no measure apart from the same note with measures`,
`measureRanges joins runs of measures` (`packages/music-core/tests/report-group.test.ts`);
`music conversion report groups a repeated note into one line with its measures, under its own
title` (`apps/music/tests/import-export.test.ts`); `shell: a long confirm message scrolls under
the title while the buttons stay in view`, `shell: a confirm message that opens overflowing is a
tab stop, and one that fits is not` (`apps/web/tests/components/dialog-frame.test.ts`); `quietPlatform writes nothing and
keeps an alert's title and message as one note` (`packages/platform/tests/quiet-platform.test.ts`).

| Function                                                 | Formats                                       |
| -------------------------------------------------------- | --------------------------------------------- |
| `importMusicXml(text or bytes, {title?, defaultMix?})`   | `.musicxml`, `.xml`, `.mxl`, `.mscz`, `.mscx` |
| `exportMusicXml(doc) → {text, report}`                   | `.musicxml`                                   |
| `importMidi(bytes, {title?, defaultMix?})`               | `.mid`, `.midi`                               |
| `exportMidi(doc) → {bytes, report}`                      | `.mid`, `.midi`                               |
| `importAbc(text or bytes, {title?, defaultMix?, tune?})` | `.abc`                                        |
| `exportAbc(doc) → {text, report}`                        | `.abc`                                        |
| `encodeAudio(rendered, 'mp3' or 'ogg')`                  | `.mp3`, `.ogg` (Opus)                         |
| `encodeAudio(rendered, 'flac')`                          | `.flac` (24-bit, lossless)                    |
| `encodeAudio(rendered, 'm4a')`                           | `.m4a` (AAC-LC), app only                     |
| `exportScore(doc, format, { accompaniment })`            | `.pdf`, `.svg`, `.png`                        |

A MusicXML file (or an `.mxl`'s root file) is read as UTF-8, or as UTF-8 or UTF-16 when it starts
with a byte order mark, as XML allows (2026-11-18, found by the test-depth corpus).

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
status; it shows no error, while a converter is still loading too (`Cancel stops a notation
export while its converter loads`, `apps/music/tests/export-cancel.test.ts`). Cancel terminates the encoder Worker and stops waiting for the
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

### Stems

File › Export › **Stems, one file per track…** (`exportStems`; decision 2026-12-23) opens a small
dialog, loaded on use (`StemsDialog.svelte`): the format, the audio export's own (WAV 16 or
24-bit, and MP3, Ogg, M4A and FLAC where the browser writes them); **Include muted tracks**, off;
and a line that says what is written: one file per track, all of the same length, without the
master compressor and limiter, so that they can be mixed again (synthesizer.md, Stems).
Export writes `<song>-stems.zip` with `01 Piano.wav`, `02 Bass.wav`, … (`numberedName`: the
place keeps two tracks of one name apart; the names are the editor's own, translated where the
tracks panel translates them), each with the song's tags. The reference recording and the
metronome are never in it.

Each track is rendered in a render Worker of its own, encoded and let go before the next, so
what stays in memory is the encoded files, and then their ZIP. When the stems written so far
show that all would take over 2 GB, the export stops and says how much they would take, that MP3
is smaller and that the CLI writes separate files. The status, its percentage over all tracks, Cancel
(which ends the Worker), the refusal to start a second export and the question before the tab
closes are those of every export. When a track was too loud for its file, a toast says by how
many dB all stems were lowered; the percentage then runs a second time. A song in which no track
sounds says so. Acceptance (`apps/music/tests/stems.test.ts`): `Export › Stems asks for the
format and writes a ZIP of a file per track`, `Cancel during the stems ends the Worker and writes
nothing`, `stems too big for one ZIP are refused after the first`, `stems lowered to fit their
files say so`; (`apps/music/tests/render-worker-stem.test.ts`)
`the render Worker renders one stem with its progress`; (E2E, `e2e/web/music-stems.spec.ts`)
`the Music editor exports its tracks as stems of one length`.

### Classical and public-domain imports

Owner policy (2026-10-24), binding on every agent and contributor:

- **Notes come only from programmatic conversion** of a machine-readable score (the
  MusicXML and MIDI importers here, or OMR of public-domain scans with automated
  checks). No AI arranging, no AI writing from memory, no AI "corrections": an AI may
  only run tools, check, and report differences. Importers apply documented mechanical
  rules and report every deviation; they never invent or fix notes.
- **Sources:** CC0 or public domain only: OpenScore, Mutopia entries marked Public
  Domain, or OMR of public-domain scans such as IMSLP. Never CC-BY or CC-BY-SA, not
  even with credit. The approved sources and their conditions are listed in
  [../assets-sources.md](../assets-sources.md).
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
  edition, year>)" in its title and `meta.transcription.edition`, passes the same checks, and its
  notes still come only from programmatic conversion or OMR.
- **Every imported piece** carries its source in `meta`: `source` (the URL), the licence
  (`license` `"CC0-1.0"` or `licenseText` `"Public domain"`) and `transcription` with
  `edition` and `deviations`, the importer's report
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
  Each override is a deviation of kind `corrected` (schema 3) in `meta.transcription.deviations`,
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
  `what` (a leading `[measure …]` label aside; an entry listed as dropped also matches the
  same element reported `kept`, 2026-12-11: Kept elements); `explainHarmless(report)` in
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

  Added by owner decision, 2026-12-11 (no blanket exception: only marks the importer drops
  that take no written time and change no written note; `explained` names this decision
  instead of the 2026-10-24 rule):
  - `up-bow`, `down-bow`: bowings;
  - `breath-mark`, `caesura`: a breath or a break that takes no written time;
  - `string`, `fret`, `pluck`: string, fret and plucking-finger numbers, fingering of
    another kind;
  - `figured-bass`: the figures over a continuo whose notes the score writes out;
  - `bracket`: a bracket line over notes;
  - `non-arpeggiate`: the bracket that asks for a chord as written;
  - `instrument restored to the original: <from> → harpsichord|piano|organ` (coordinator,
    2026-12-11, within the owner's rule): a work the composer wrote for keyboard that an
    encoding put on another instrument's staves (the Well-Tempered Clavier on two harp staves)
    plays on its keyboard again, harpsichord for Bach and earlier, piano from the classical era
    on. `restoreInstrument` (`interchange/musicxml-restore.ts`) changes the part's instrument
    in the MusicXML itself (so the pack file carries it) and reports this; no note changes.

  **Playback marks approximated, notes exact** (owner decision, 2026-12-11, after the bulk
  import held them): marks that change how loud or how fast a passage plays, never which note
  sounds, at which beat or for how many beats, are explained by rule too, with `explained`
  naming `owner decision, 2026-12-11: notes exact, playback marks approximated`. Each stays
  recorded in the deviations, and the MusicXML pack keeps the source's marks:
  - `colliding dyn|hairpin|hairpinText; last mark used`, `simultaneous dyn marks; last used`;
  - `level and accent dynamic at one event; level kept`;
  - `conflicting tempo; first part's value used`;
  - `rit./accel. in a bar that already has one`;
  - `unsupported metronome relation`;
  - `barline fermata`;
  - `direction after final voice event`;
  - `hairpin with no end closed at the part's last event` (coordinator, 2026-12-12): it played
    on to the end of the score and now reaches its level at the onset of the last note, so
    that note plays a little louder or softer.

  Added by the coordinator, 2026-12-12, under the 2026-10-24 rule (nothing that sounds
  changes): `cue note (silent in MusicXML) left out` (MusicXML defines a cue note as silent)
  and `slur start with no stop left out` (a slur with no end is neither drawn nor played).

  **Classical residue rules R2, R3 and R5** (owner decision, 2026-12-18; music-library.md,
  Classical residue; `explained` names `owner decision, 2026-12-18: classical residue rules R2,
R3 and R5`). R1 (`placeholder note without a notehead silenced`) and R4 (`harmonic`) are not on
  the list: they wait for the owner's listening.
  - R2, playback marks moved or approximated: `trill wavy line past its note's end drawn over
the note`, `technique mark moved to nearest following voice event`, `colliding tech; last
mark used`, `simultaneous hairpin marks; last used`, `niente hairpin uses the nearest
supported dynamic level`, `rit./accel. default amount limited to the tempo range`;
  - R3, marks the importer keeps on the note or bar but does not play, only when reported
    `kept` (one that had to be dropped is not covered): `soft-accent`, `other-articulation`,
    `other-notation`, `other-direction`, `open`, `slide`, `sound play`, `sound
instrument-change`, `accidental words without an ornament`, `second ornament <name>`,
    `second lyric of a verse`, `lyric on a rest or grace note`, `lyric without text`, `lyric
extend stop`;
  - R5, `hairpin on the part's last event left out` (Marks left open at the end).

  Still not on the list, because they can be wrong notes: `detached-legato` and other
  articulations the model lacks (but those R3 names, when kept), and every duration, onset,
  key or repeat approximation (`duration … disagrees with written value`, `overfull measure
lengthened`, `event timing rounded or clipped`, `two forward repeats on one bar; one is
lost`, …).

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
  - _voice_: the presets `choir`, `singer` and `singerHigh`, or a voice name (Voice, Vocal, Soprano, Mezzo, Alto,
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
  in English), apart from `report`, so it never enters `meta.transcription.deviations`. The
  editor shows it after the report's deviations under "Default mix"; the batch
  converter's `--report` prints it as JSON lines with `"mix"`.

### Song metadata

The song's metadata (`meta`: format-ops.md, Song metadata) goes into each target's own
fields by the mapping of docs/format/README.md (Common metadata, In other formats), and
import reads them back (owner decision, 2026-12-03). A field a target cannot hold is not
written; `transcription` goes into none.

- **MusicXML**: `<work-title>` the title; in `<identification>`, one `<creator type="ROLE">`
  an author, in order (`author` written as `type="author"`), `<rights>` the license, else the
  licence text, `<source>` the source, and `<miscellaneous-field name="description">` the
  description. Import reads a creator without `type` as `author`
  and `poet` as `lyricist` (another type is the role, a name from a growing list), `<rights>`
  as `license` when it is an SPDX expression and as `licenseText` otherwise, `<source>` and the
  description. The other fields (keywords, language) are reported as lost.
- **ABC**: `T:` the title as before, and one `C:` line a `composer` author; import reads
  every `C:` name (a line split at `;`) as a composer. The other authors and fields are
  reported as lost (`musicxml and abc report the metadata they cannot hold as lost`).
- **MIDI**: the title only, as before; every other field is reported as lost.
- **Audio** (WAV, MP3, FLAC, Ogg Opus; the editor's export and `music render`): the tags of
  the README's ID3v2.4, Vorbis comment and WAV `LIST INFO` rows, written by
  `writeSoundInfo` (`@gladoffice/audio-core/sound-write`, the one writer the Audio editor
  uses; docs/format/gladaudio.md, One save rule): the fields the format cannot hold
  (`SOUND_INFO_FIELDS`, the authors by `heldAuthors`) are left out and named, in the status
  line (`infoDropped`, once the file is written; a cancelled save says nothing), as an
  `info_dropped` warning of `music render` and as `infoDropped` in a live export's result,
  never refusing the render; every field it holds
  is read back. M4A gets none, as in the Audio editor. Acceptance
  (`packages/cli/tests/music-meta.test.ts`): `music render leaves out and names the song
fields the format cannot hold, never refusing`.
- **Score PDF and image**: the byline at the top right is the `composer` authors' names,
  else every author's, joined with `"; "`; the PDF's Author is every author's name. The PDF
  has no CreationDate or ModDate (`pdf-lib`'s `updateMetadata: false`; docs/format/README.md,
  Common metadata, no saved times): the same score exports to the same bytes.
- **Imported text**: a title (MusicXML's work or movement title, ABC's `T:`, a MIDI track
  name or the caller's title) and an ABC composer's name lose the characters XML cannot hold
  and are cut at a whole character to their limit, so the saved song reopens; a title with
  nothing left takes the importer's fallback (`Score`, MIDI `Untitled`). Acceptance:
  `an imported title or name XML cannot hold is cleaned, so the saved song reopens`.

Acceptance: `musicxml writes the song metadata and reads it back`, `musicxml reads a
creator without type as author and poet as lyricist`, `abc writes a C: line a composer and
reads them back` (`packages/music-core/tests/interchange-meta.test.ts`), `music render tags
the audio with the song metadata` (`packages/cli/tests/music-meta.test.ts`).

### MusicXML

The converter is deterministic: notes come exclusively from machine-readable scores.
Real-score fixtures are never edited. Partwise 3.x/4.0, timewise and MXL are read
without DOM APIs or network requests; zip-gate checks compressed inputs before
inflation. Internal DTD declarations and nonstandard XML entities are refused; character
references (`&#39;`, `&#x41;`) are read as their characters (2026-12-11: an exported
"Oboe d'amore" came back as `d&#39;amore`).

- Parts retain order; multiple staves become tracks named `<part> <staff>`, each with the
  part's id as its `part` (one grand staff). The parts our export wrote (below) in a
  `part-group` with a brace are one grand staff too: their tracks name the group's first
  part id (2026-12-18; another program's brace also joins a family, such as horns or
  strings, so it joins nothing). Voices
  are numbered per staff and per measure: a source voice keeps the number it had in
  the measures before when that is free (so ties and slurs stay in one voice), else
  takes the lowest free one, and numbers above 4 are used only when a measure has
  more than four voices on the staff (schema 4, up to 8; a ninth is dropped and
  reported). A part our export wrote (its first measure has the `other-direction`
  `gladoffice:export`, not printed) keeps its voice numbers 1 to 8 as written instead: its
  voices 1 and 3, or a voice 5 among four, come back as they were (2026-12-18; renumbering
  every file's voices instead changed 100+ library imports, whose cross-staff notes keep
  their staff's voice numbers). A voice that moves between staves (cross-staff notes) is a voice of each
  staff it writes on.
  A part's preset is its `instrument-name` when that is one of ours (our export writes
  it), else the choir when its `instrument-sound` is a voice (`voice.*`; MuseScore 4 writes
  an oboe's program for a sung part, 2026-12-11, `musicxml plays a sung part on the choir
whatever its MIDI program`), else the choir when its part or instrument name names a voice
  in English, German, Italian, French or Spanish, Renaissance part names included (the
  default mix's voice names, `VOICE` in `import-mix.ts`, and `SUNG` in `musicxml-parts.ts`:
  Voice, Soprano, Alto, Alt, Tenor, Bass, Basso, Singstimme, Gesang, Coro, Chœur, Voce,
  Cantus, Altus, Bassus, Superius, Baß, Baryton, Chant, Countertenor, Treble…; or a part name
  that is only a choir score's voice letters, "S", "A.", "T1", "T B", "B II"; 2026-12-18, from
  the rejected rows of the classical bulk import; also several letters on one staff, joined in
  score order or each with its number, "SATB", "TTBB", "T1 T2", "B1, B2", "S I/II", "S. 1 & 2",
  "A I + A II", but not letters out of order, "Tba", 2026-12-18), its part name names no instrument (one of our presets
  other than bass and choir, or `NOT_SUNG`: continuo, organo, cembalo, violoncello, double
  bass, sax, upright bass…), its `instrument-sound` does not repeat the name's voice word
  ("Alto" with `wind.reed.saxophone.alto` is the saxophone; "Singstimme" with
  `wind.flutes.recorder.soprano` is sung on a stand-in, as real files have it; 2026-12-22,
  `musicxml keeps an instrument named with a voice word off the choir, though it has words`),
  and the part's lyrics hold a word (two letters together; figured bass typed as
  lyrics, "6", "#", "b7", is not a word): sources often keep a sung part on a clarinet's,
  flute's, cello's or piano's program (2026-12-17, `musicxml plays a named voice part with
words on the choir whatever its MIDI program`; a "Bass" line or an orchestra's "Basso" without words, a "Basso" with
  figures and a continuo part with text cues, such as "Organo, Violoncello e Basso", keep
  their program), else its `midi-program` through `gm.ts`, else a preset its instrument or
  part name names as a word ("Piano", "Violin I"), else General MIDI's default program, the acoustic
  piano (2026-11-19: a two-staff "Piano" part without a MIDI program came in as an electric
  piano). A grand staff stays the model's form: one track per staff, both with the part's
  preset. Acceptance: `musicxml plays a piano grand staff without a MIDI program as one
piano, on two staves`. One section `score`, form
  `["score"]`; title comes from work-title, movement-title, supplied title or `Score`.
- Written type, dots and time-modification determine duration; duration is checked.
  Missing types use duration. Chords share a stem when timing agrees. Ties are kept
  per pitch: `tie: true` when every pitch is tied, else the list of tied pitches.
- Tuplets close by written duration, with normal-type (otherwise note type) as unit.
  A group whose notes are written partly on another staff (a cross-staff beam) is
  completed with rests of the group in each staff, so its notes keep their exact times:
  the group's span starts at the note marked `<tuplet type="start">`, else ends at the
  note marked `stop`, else starts at its first note and ends as soon as its notes fill a
  span of one of their values, so two triplets in a row without marks stay two
  (`musicxml ends a tuplet without marks where its notes fill a span`), or, where that note is off the grid
  (the marks are on the other staff), at the span boundary before it (the rests are
  reported as `voice gap filled with rests`). A gap in the group that is no written value
  of the group (a forward of 71 of 480 in a 63:16 run) takes the nearest one where that
  moves the notes after it by less than half a tick (reported as
  `event timing rounded or clipped to notation grid`), and a rest the source stacks over
  the group's notes in their own voice and inside its span, and carries no mark, is left out
  (reported as `rest over a tuplet's notes in one voice left out`; a marked rest, such as one
  with a fermata, is kept as before: `musicxml keeps a marked rest over a tuplet in one voice`).
  Grace notes before the group's first note stay right before it, after any rest that opens
  the group (`musicxml keeps a grace note before a cross-staff tuplet that opens with a rest`).
  So the cadenzas of Liszt's Hungarian Rhapsody No. 2 keep every note
  (`musicxml keeps a 59:16 run of 32nds note for note`,
  `musicxml keeps a 40:8 run of 32nds that alternates between the staves`,
  `musicxml keeps a cross-staff 63:16 run whose gap has no written value`,
  `musicxml keeps a tuplet whose voice stacks a rest over its notes`).
  A group that starts at a marked note closes at a
  marked `stop` or `start` only where its notes fill a whole span of one of their values
  (without `normal-type` each note counts in its own value, so a quarter and an eighth
  under 3:2 close a span of eighths); a mark before then does not cut it (a triplet
  marked start, stop, start keeps its third note). A gap or overlap of less than half a tick
  between a group's notes that is no written value of the group (a gap of one written value
  is a rest of the group however short: a 64th of 40:4 lasts 0.3 ticks) is the rounding of the
  source's divisions and does not break the
  group, at its end too, and its notes keep their written places (a backup or a forward of 2
  of 480 before a triplet's last note; half a tick either way breaks it:
  `musicxml keeps a triplet whose notes slip by less than half a tick, either way`,
  `musicxml keeps a written rest of a tuplet shorter than half a tick`). A group never covers a note of
  its voice that is not one of its own with a closing rest (a tuplet nested in its span flattens
  instead, keeping every note). Nested groups and groups that still cannot close
  flatten with a report, and so does a group whose written values do not fill its span (a
  1024th of 2 of 480, which has no written value, in the Emperor Concerto, II, bar 47). Unwritable timing rounds to the
  nearest 3-tick writable boundary outside supported tuplets; ties split durations,
  gaps become rests and overlaps are reported. A rest with no mark that the source writes
  back over its voice's notes, so that moved after the note before it it would leave a
  later sounding note of the voice (not a rest, not a silent cue) no time, is left out
  instead (Holst, Jupiter, bar 316; reported as `rest over notes in one voice left out`).
  A marked rest, and a rest written back over only rests or cues, is moved as before
  (`musicxml keeps the notes a rest is stacked over in one voice`,
  `musicxml moves a rest written back over a rest or a cue, as before`). Tuplets retain fractional internal
  offsets exactly when their group closes on the grid.
  Every voice fills its bar. Each part can extend the measure to the end of its last note or
  rest, including silence before it across cuts. Only a part without notes or rests uses
  its furthest forward (`musicxml keeps note times across forwards and cuts`,
  `musicxml ignores a stray forward after a full bar`,
  `musicxml does not split a bar for a forward backed up before a note`). A measure whose notes or counted forwards
  run past its time signature by a 64th or more in source `<duration>`s lasts as long as they do,
  even across a backup (`musicxml keeps the next measure on time after a long forward and backup`)
  (to the nearest 64th, at most 16 whole notes; less is the rounding of the source's
  divisions) (a long `partial`, schema 4; reported as
  `overfull measure lengthened …`), as MuseScore plays its irregular measures, so no
  note is cut or dropped. A measure longer than 16 whole notes
  (chant is often one measure) is split into bars of at most that, at the same times in every part
  and voice, counting `<forward>` and `<backup>` even when a forward ends at the cut
  (`musicxml keeps the silence before a cut in staggered parts`).
  Each cut falls at the last place where no note sounds and no tuplet is open in any of them
  (a rest is cut in two), before the grace notes that lead into the next note, the
  closing barline on the last (reported as
  `measure longer than 16 whole notes split into N bars`;
  `musicxml splits a measure longer than a bar can be, and no note is lost`,
  `musicxml splits one of tuplets, graces and chords only between them, every note read`,
  `musicxml splits one of several voices or parts at one time in all, every note read`,
  `musicxml cuts a rest that lasts over the cut, and starts each voice at its own time`); a silence of
  all parts longer than a bar is cut every 16 whole notes
  (`musicxml keeps the length of a rest longer than a bar in every part`).
  Where the voices leave no common cut, the split moves back from the limit until it
  crosses only plain notes on the notation grid (a stem, an accidental and words are allowed),
  tying them across the cut, with the words on the first piece only
  (`musicxml ties staggered voices at the bar limit without changing playback`,
  `musicxml ties sung notes with stems and accidentals over the cut, each word once`,
  `musicxml moves the cut before a marked note and ties the other voice`).
  A measure within the limit is never split, whatever ratio a tuplet in it is written with
  (`musicxml does not split a bar for a tuplet written longer than the bar`).
  Measures without such a cut and measures with changing divisions stay unsplit,
  and the report counts what is past the longest bar, chord notes too, parts of one name together
  (`N notes past the longest bar (16 whole notes) left out`;
  `musicxml counts what two parts of one name leave out together`). Cue notes (`<cue/>`) are silent in MusicXML (2026-12-12; until
  then they played as ordinary notes): a cue note becomes a rest of its length, a cue grace
  note or cue chord member is left out, and so are the graces that lead into a cue note in their
  staff and voice (MuseScore anchors a grace on a hidden cue note; with the note silent the grace would dangle) (reported once per measure: `cue note (silent in
MusicXML) left out`); the small notes themselves are not kept. Multiple-rest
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
  of the staff apply to each of its instruments; rests follow the voice's instrument. An
  ornament on an unpitched note has the note's key as its auxiliaries: the instrument has
  no note above or below, so a trill is a roll (2026-12-18; they were read from a pitch the
  note does not have, MIDI 14 in the triangle of Rossini's William Tell overture).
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
  keep the new one without a report (it ends the previous hairpin). A conflicting wedge
  replaces the earlier text hairpin together with its words (`music MusicXML keeps the
winning wedge when it replaces a text hairpin`, `music MusicXML keeps the winning wedge within one direction`). Part names
  collapse whitespace.
- Directions attach to the event of their voice (voice 1 unless they name one) at
  their time, else to an event of any voice of the staff that starts at that time,
  else to the voice's next event, or to the staff's next onset in another voice when the
  voice has none left in the bar (reported: `direction moved …`, or `pedal mark moved …`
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
  ff 112 fff 126, or for an accent not above mf's); without one it is a `soundLevel`
  (below).
  Staccatissimo is kept; strong-accent and marcato become `marcato` (schema 4).
  Arpeggiate becomes `arp` (`up`, or `down` from its direction) on the chord's event;
  non-arpeggiate is reported. The `dynamics` attribute of a chord member that differs
  from its chord's first note goes into `chordVel`.
- **Played tempo and loudness** (owner decision, 2026-12-11; score-model.md, Played tempo
  and loudness). Words rit., ritard., ritardando, rall., rallentando, accel. and
  accelerando become a ramp at their exact place (`ramp.at` when inside the bar), unless a
  tempo changes at that same place (then the change plays and the word is shown). In a part
  our export wrote (Parts above), such a word written with a `<sound tempo>` is shown and
  sets that tempo as a restoring word (below) does, only where it is not already playing:
  our export writes a word that is only shown so (2026-12-18; another program's rit. with a
  `<sound tempo>` stays a tempo change, as before). The ramp runs to the next of: a tempo change, an "a tempo" or "Tempo I" (below), the next
  rit. or accel., the stop of the dashes written with it; it ends at the last bar line at
  or before that place (at least its own bar), or at the score's end when none follows.
  Its target is the tempo change that ends it, when that change goes the ramp's way;
  otherwise the default amount (rit. and rall. 0.75 ×, accel. 1.33 ×, a whole BPM) of the
  tempo last written, leaving out the defaults of earlier ramps (Puccini's Crisantemi writes
  rit. after rit. with no "a tempo": compounded, they fell to 2 BPM); "a tempo" restores
  that tempo too. A default outside the tempo range (20–300) stops at its limit, reported
  (`rit./accel. default amount limited to the tempo range`). A
  second ramp starting in a bar that has one is reported (`rit./accel. in a bar that
already has one`). Words "a tempo" and "Tempo I" / "Tempo primo" with no tempo change
  at their place set one: the tempo before the ramp that "a tempo" follows (none: the word
  is only shown), and the opening tempo for "Tempo I"; the word is shown as well. Written
  with a `<sound tempo>`, they set that tempo, and only where it is not already playing; at
  one place a restored tempo comes before a ramp, so an accel. there starts from it. A
  rit. or accel. after a bar's last note (a pickup's end) counts as standing at the next
  bar's start, also for the tempo change there.
- `<sound dynamics>` with no written dynamic in its direction (or outside a direction) is a
  dynamic that is heard and not printed: `soundLevel` on the event at its place, the
  velocity `dynamics × 0.9` mapped onto the level table through the nominal velocities
  above (49 is p's 0.4, 96 f's 0.85, linear between; below 8 down to 0, above 127 kept at
  ffff's 1.3), rounded to three decimals. `<sound dynamics>` is the instrument's
  playback, so it reaches every staff of its part: a staff of the part that writes no
  dynamic or hairpin anywhere in the score takes each `<sound dynamics>` of the part's other
  staves as its own `soundLevel` at the same time: the written level dynamic's level when
  the direction writes one (so both hands play alike), the sound's level when it writes
  none, nothing when it writes an accent (sf: the level after it is unchanged). So a
  piano's left hand follows the dynamics written once between the staves. On a percussion
  staff a `soundLevel` reaches every instrument, as a dynamic does.
- Repeats, ending spans, navigation, pedal, wedges and articulations retain their
  schema 2 meaning. A tie into alternate endings stops in each ending reached in play order
  (`musicxml keeps a tie into both endings through gladmusic and playback`).
  A transposing part's key signature is a written one: the importer reads
  the part's `transpose` first and stores the concert key (a B♭ clarinet's D major is C
  major), so parts that agree in sound raise no `conflicting key` (2026-12-11; pitches are
  stored sounding as before; `music MusicXML takes a transposing part’s written key as its
concert key`), and the track keeps how far the part sounds from where it is written
  (format-ops.md, Tracks › Written key; one that changes later in the part is reported). Its
  names and chord symbols move to concert pitch by the fifths its key moves (`music MusicXML moves a transposing part’s chord symbols to concert pitch with its
notes`). Nested repeats import as they are (score-model.md, Repeats; owner,
  2026-12-11; `music MusicXML imports nested repeats`). The shapes the model still
  cannot hold are reported: a second forward repeat on a bar that already starts one
  (`two forward repeats on one bar; one is lost`) and a second backward repeat on a bar
  that already ends one (`two backward repeats on one bar; one is lost`). What the file
  cannot hold is dropped and reported, never written out to fail the file's own check: a
  two-note tremolo without its second note in its voice and bar (`two-note tremolo without its
second note`) and expression words past eight at one note (`expression words beyond 8 at one
note`; 2026-12-11, `music MusicXML drops what the file cannot hold instead of failing its own
schema`), and a tempo after a pickup bar's last note, past the pickup's end (`tempo change
after the bar end`).
  Harmony rounds to whole beats of the local meter (reported).
  A chord symbol's bass comes after its added and left-out degrees, `Cmaj7#11/G` (`music
MusicXML writes a chord symbol’s bass after its added degrees`).
  Unsupported harmony details and other semantic elements are reported.
  A metronome mark whose text says more than a number ("c. 72", "72-76") plays its first number,
  reported; one without a number is reported as `unsupported metronome relation` (`music
MusicXML reads the number of a tempo written with words`).
- **Marks left open at the end** (2026-12-12; the classical bulk import held about 800
  OpenScore songs and quartet movements on them). A slur start that check finds without an
  end, after it paired cross-staff slurs (score-model.md, Slurs), is left out (`slur start
with no stop left out`): no program draws or plays it. A hairpin of a track
  still open after the track's last mark (its stop lies after the last note, at the final
  barline, or past the cut of a movement, or a "dim." in words is never followed by a
  dynamic) ends at the track's last event after it (`hairpin with no end closed at the
part's last event`), which is how playback already read it; one that starts on the
  track's last event, with nothing after it to reach (a swell over the final chord), is left
  out (`hairpin on the part's last event left out`; owner decision, 2026-12-18, rule R5), with
  its "cresc." or "dim." words; where it began while an earlier hairpin was still open, it
  becomes that hairpin's end, as check and playback read it before.
  "D.C. al Fine" (and "D.S. al Fine") words set the jump; their "al Fine" is the model's
  `fine` bar, so they are reported (`al Fine text; requires a separate Fine mark`) only when
  no bar before the jump has `fine` or the jump is not its section's last bar (bars after it
  could never play).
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
  when it has none for that verse. Lyric versions (owner decision, 2026-12-03; format-ops.md,
  File format › Lyric versions): the lyrics of one `xml:lang` (on the `<lyric>` or its first
  `<text>`) are one version of that language, its lines its verses 1, 2 … in the order of
  their numbers (a file with `zh` as line 1 and `en` as line 2 gives two versions, each
  with a verse 1); lyrics without a
  language are a version `und`; the versions come in the order their languages first appear,
  and the first is the default. Export writes the default version alone, each syllable back
  as `<lyric number="…">` with `<syllabic>`, `<text xml:lang="…">` (the version's language,
  none for `und`) and `<extend/>` on the chord's first note, after its notations.
- **Kept elements** (owner decision, 2026-12-11; score-model.md, Kept MusicXML elements).
  An element the model does not hold is kept as written in `extra` instead of dropped, and
  the report says `kept` (a deviation kind of its own: the file has it, the editor does not
  show or play it) with the same `what` as before. Kept on the note (`NoteEvent.extra`;
  on a chord's other pitch with `pitch`): fingering, bowings and every other `technical`
  mark; articulations the model lacks (`breath-mark`, `caesura`, `detached-legato`, …);
  ornaments it lacks, a second ornament and an ornament or tremolo on a rest or grace note;
  dynamics it does not read; `glissando`,
  `slide`, `non-arpeggiate`, `accidental-mark` and other notations; lyrics it drops (on a rest or
  grace note, a second lyric of a verse, a verse above 8, an extend stop); `play` and
  `listen`. Kept in the bar (`Bar.extra`, on the track of the element's staff, at its time):
  direction types the model lacks (`bracket`, `other-direction`, `image`, `harp-pedals`, …,
  wedge, pedal and octave-shift types it does not read, a metronome relation), with the
  direction's attributes; the mark that loses a collision between two directions on one
  event (`colliding …; last mark used`, the accent of `level and accent dynamic at one
event; level kept`) and a mark after the final voice event or on a missing staff, as the
  direction that wrote it; `<sound>` attributes and children it does not read, as a
  `<sound>` of their own; `attributes` children other than divisions, key, time, staves,
  transpose and instruments: a staff's later clefs that no track can have or that stand inside a
  bar (format-ops.md, Tracks › Clef changes), `staff-details`, `measure-style`
  (multiple rests too), `part-symbol`, `directive`, …, with `number` dropped (it names the
  staff, and so the track); `barline` children other than repeat, ending, segno and coda
  (`bar-style`, `fermata`, `wavy-line`, …); and every other `<measure>` child the importer
  does not read (`figured-bass` without its `<duration>`, which counts the source's
  divisions: the figure then lasts its note; `grouping`, `link`, `bookmark`, `listening`).
  Clefs, bar styles and `staff-details` are kept without a report, as their being ignored
  was. Not kept (reported as before), because the model holds their meaning another way or
  writing them back would change what the next import reads: `divisions`, `transpose`
  (pitches are stored sounding), a key or time the score does not take where a part writes
  it (`conflicting key`, `mid-bar key moved …`: written back it would undo a later
  transposition), the first clef of a staff, a part's second tempo, `<sound dynamics>` and
  rit./accel. words (the model plays them: Played tempo and loudness), the loser of two
  marks inside one `<direction>` or one `<dynamics>` (`simultaneous … marks; last used`:
  written back alone it would win), harmony details (the chord symbol is kept), a
  wavy-line that starts on no trill, differing articulations of chord members, and
  attributes of elements (`attack`, grace timing); layout (`print`, `defaults`, credits,
  stems, beams, positions of the model's own marks) is presentation, as before.
  Export writes each entry back at its place: a note entry in the note's `<notations>`
  (`cue` first in the note, `lyric`, `play`, `listen` last), a bar entry into the track's
  part at `at` (with `<backup>` and `<forward>` when no event starts there), after any
  grace notes at that time (before them it would go to a grace note on re-import) and
  before the model's own marks there, so the model's mark still wins a collision. Entries
  at one tick keep their source order (a bracket that stops where the next starts stays
  before it). An entry's tick takes part in the divisions; the `xlink` namespace is
  declared on the root when a kept element uses it. Import → export → import keeps every
  entry, so the round trip stays deep-equal (`musicxml keeps the elements it does not
model and writes them back`; `musicxml round-trips kept marks at grace notes, at one tick,
and beside modelled dynamics`).
- Dropped and kept fingering, glissando and other ornaments
  produce one report per source part, measure and feature kind. Reports retain
  numeric source measure labels including zero; nonnumeric labels appear in text.
- Pure presentation is ignored without reports: page/system layout and breaks,
  stem direction, beams, fonts, colours, positions, clefs, accidental display,
  part/staff grouping, credits and engraving metadata.
- Export writes MusicXML 4.0 partwise with DOCTYPE, one part per track and minimum
  integral divisions. The tracks of one grand staff as the editor draws it (one `part`,
  or two neighbouring hands of one preset: `grandStaffParts`, editor.md, Bar context) are
  written in a `part-group` with a brace, so their cross-staff slurs come back (2026-12-18,
  Chopin's Winter Wind and Ballade No. 4, Schumann's Widmung); two hands the editor guessed
  come back with a `part`, so their slurs then pair over twelve bars instead of four. Notes tracks retain repeats/navigation. Auto tracks use
  arrange(), quantized to the grid, with chords on stems and ties across barlines;
  they become plain notes. Pitches are spelled as the bar's key spells them (a
  scale note by its scale name, others on the key's side: B♭ in F major, A♯ in D major,
  C♯ in C major), the same spelling ABC export uses, or as the note keeps being written
  (`spelled`, format-ops.md, Event strings): MusicXML and ABC import keep a letter and
  accidental that are not the key's, so a round trip writes them again. A part that sounds
  at another pitch than written (a B♭ clarinet; not an octave) is stored at its sounding
  pitch, which its written letters do not name: its notes go by the concert key. Ornament auxiliaries are measured
  from that letter. A note whose ornament shows an accidental is spelled on the letter
  below (above, for the lower auxiliary) the one that accidental stands on, so it reads back
  as written: B♭ under a turn with a natural C, which D major would spell A♯ with a sharp B
  (2026-12-18, Beethoven's violin concerto; the upper auxiliary's accidental decides when
  both show one, and a note tied to it keeps the key's spelling). Unrepresentable sound settings and section/form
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
  `gladoffice:ramp:<bpm>:<bars>` (`…:<bars>:<at>` for a ramp that starts inside its bar,
  the direction at that offset; `<bars>` ends with the section at the latest, as playback
  does: `music MusicXML ends a ramp with its section, as playback does`) beside a visible
  tempo-change word; MusicXML has no
  standard field for an exact linear ramp over a number of bars. Each part's first measure
  starts with `<other-direction print-object="no">gladoffice:export</other-direction>`: its
  `<voice>` numbers are the track's own, which a reader keeps (Parts above), and its rit. and
  accel. with a `<sound tempo>` are only shown (Played tempo and loudness). A `soundLevel` is a
  direction with empty words even alongside a separate written dynamic (`music MusicXML
keeps a separate sound level under a written dynamic`) and `<sound dynamics>` (the level mapped back through the
  nominal velocities, ÷ 0.9), so it reads back as the same level. "a tempo" and "Tempo I"
  words carry `<sound tempo>` with the tempo written at their note, so a reader that finds
  them after a later tempo change does not restore again; so do rit., rall. and accel. in
  `words` (shown only: the model plays its ramps from `ramp`), so they read back as words
  and not as a ramp (2026-12-18, Chopin's Nocturne Op. 27 No. 2). Tests
  (`packages/music-core/tests/played-tempo-musicxml.test.ts`): `music MusicXML imports a
rit. without a target as a default ramp to the next tempo`, `music MusicXML imports a
ramp to a tempo that goes its way as its target`, `music MusicXML starts a ramp at its
tick inside the bar`, `music MusicXML sets the tempo before the ramp at a tempo`, `music
MusicXML imports sound dynamics without a written dynamic as soundLevel`, `music
MusicXML lets a staff without dynamics follow its part's sound dynamics`, `music
MusicXML gives a staff its inherited level at the onset of any of its voices`, `music
MusicXML round-trips a Tempo I that its words cannot stand at`, `music MusicXML takes a
rit. at a pickup end with the next bar tempo as shown only`, `music MusicXML restores the
tempo before an accel. on the same downbeat`, `music MusicXML takes the default amount of a
rit. from the tempo last written`, `music MusicXML round-trips a mid-bar ramp and
soundLevel`.
- `--manifest sources.json` (`{"<file name>": {url, edition?, license}}`) writes
  `meta.source`, the licence and `meta.transcription` with the report as `deviations`; a file missing from it, or a licence
  other than CC0 or public domain, is an error.
  `--explain-harmless` applies the harmless-deviation rule to the report (and so to
  `deviations`) before it is written.
- **Tablature** (decision 2026-12-31; format-ops.md, Tracks › Tablature;
  `packages/music-core/src/interchange/musicxml-tab.ts`). A track with tablature is written as a
  part of two staves: the notation, and a `TAB` staff with the tuning (`staff-tuning`, line 1 the
  lowest line; the pitches as they sound), the capo and the same notes with their `<string>` and
  `<fret>` and no other mark. In a file, a staff whose first clef is `TAB` and whose notes are
  exactly those of another staff of its part (time and pitch, bar by bar) is that staff's
  tablature and no staff of its own: one track, its strings from the tab staff. A mark or direction
  written there alone (a hammer-on, a bend, a slide, slurs when the notation has none) moves to the
  notation; one with no place there (another bend on the note, an x notehead) is reported as
  dropped. Any other tab
  staff is a track of its notes with tablature. Without a `staff-tuning` the strings are a
  guitar's, or a bass's with four lines. Of the strings read, a note keeps those the rule would
  not choose itself (a note struck with it may keep its own too). A `<string>` or `<fret>` of a part without a tab staff stays a kept mark, as
  before. Tests: `packages/music-core/tests/musicxml-tab.test.ts` (`MusicXML tablature`).
- Batch conversion (`packages/music-core/scripts/import-musicxml.ts`, which also
  takes `.abc` files) writes native files beside inputs or to `--out`; `--report`
  prints JSON lines. File/conversion errors identify the file, continue with the
  others, and exit 1; approximations alone exit 0.

### MuseScore

MuseScore files (`.mscz`, and the `.mscx` inside one) open and import; nothing is written back
(2026-12-30). `importMusicXml` knows them by their root element, `museScore`, and loads
`interchange/mscx.ts` for the first one. That module turns the file into the MusicXML tree the
MusicXML importer reads, so the mix, the grid, the limits, the report and every place that opens
MusicXML (Open, Import, the assistant's `importScore`, `convert`, MCP) are the same for both.

- **Clean-room.** Written from score files and the MusicXML their publisher exported from them
  (OpenScore, CC0), never from MuseScore's source, which is GPL.
- **Versions.** MuseScore 3 and 4. An older file (`version` below 3) is refused with "Open it in
  MuseScore 3 or later and save it again".
- **Kept:** parts, staves and clefs, keys and meters, voices, tuplets, ties, slurs (across staves
  too), grace notes before and after, tremolos, arpeggios, articulations, ornaments, dynamics,
  hairpins, pedal and octave lines, words, tempos, chord symbols, lyrics, repeats, endings and
  jumps, drum parts, transposing parts, title and authors.
- **Its own ways, met in the files:** a pitch is the sounding one except under an octave line,
  where it is the written one; the graces after a note stand before it, the last one
  first; a line names its other end
  by a number of bars and a part of one; a dynamic's words and level share one text ("sempre p").
- **What the page hides** (`visible` 0) is left out and reported, but for what is heard: a hidden
  tempo or dynamic keeps its sound, a hidden "arco" its words.
- **Silent notes.** A small note the score does not play is a cue, left out as MusicXML's are, also
  beside notes of its chord that sound; one of full size is kept, plays, and is reported: the model has no silent note.
- **A staff's own meter** (12/8 beside 4/4) is written as tuplets of the bar's meter, reported; it
  is never the score's, whichever staff is the longest. A rit. or accel. goes as far as the file
  says, else as the MusicXML importer's, and ends where its line does.
- **Not read, reported:** glissando lines, "let ring" ties, texts in frames but the title and the
  authors, layout.

Tests (`packages/music-core/tests/mscx.test.ts`): two OpenScore songs against the MusicXML their
publisher made of them, note by note, and each rule above. On 30 songs and 18 quartets and songs of
MuseScore 3.0 to 4.7 (2026-12-30) the notes differed only where the MusicXML leaves out hidden
notes or rests, or makes the bars too long in which one staff has a meter of its own.

### MIDI

`importMidi` reads SMF types 0 and 1 with PPQ timing, running status and variable-length
quantities. Type 2 and SMPTE timing are refused with actionable errors. The converter
only transforms source events; it never supplies or corrects musical notes. Synthetic
fixtures exercise individual format features; the existing sample is read unchanged.
The wire conventions follow the [Standard MIDI Files specification](https://midi.org/standard-midi-files).

- Type 1 makes one notes track per source track and channel with notes; type 0 makes
  one per channel. Track names take precedence over the GM program name. The first
  program in force at a track's first note selects its preset. Where a later program
  names another preset, its notes go on a track of that instrument, named
  "Part — Drawbar Organ" (2026-12-31), with the pedal marks that hold them; a program
  that comes back goes on in its first track. Pizzicato and tremolo strings (GM 44, 45)
  stay in a bowed part, and so do all changes where the tracks would be more than a score
  holds (64): those are reported as dropped (`music MIDI gives the notes after a program
change to a track of the new instrument`). Shared-channel program and controller events also apply across
  source tracks. GM programs and channels are zero-based in `gm.ts` (channel 9 is
  percussion); on that channel `presetForProgram` takes a drum key. One small preset
  table maps GM families and representative export programs, with epiano as fallback.
- The first tempo is global; later tempos go on the containing bar: at its start as
  `tempo`, inside it as `tempoAt` at the nearest whole tick (schema 3; reported only
  when the tick moves it); of several tempos at one tick the last is kept, as it is the
  one that plays. Round before choosing the bar. A tempo at the score end has
  no effect (`music MIDI rounds tempo across a bar line without changing the preceding bar`).
  Key changes go to the bar's start: a key change inside a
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
  duration becomes one grid step and is reported. An onset rounded to the score
  end uses the last available grid step (`music MIDI keeps a short final note that snaps to the score end`). Every changed endpoint is reported,
  explicitly identifying onsets moved more than a 32nd (6 ticks). No pitch is changed.
  Triplet beats use `{n: 3, m: 2, unit: 8}` when all internal note boundaries are
  eighth-triplets, otherwise consecutive groups with unit 16 (unit 32 for a remaining 12-tick partial beat). Sustains and rests fill
  those groups too. Notes use the largest writable durations, tied when split across
  groups or bar lines; rests fill every existing voice exactly.
- Equal starts and ends become one chord. Repeated pitches at those times take
  separate voices (`music MIDI keeps simultaneous unisons in separate voices`).
  When chord notes have different velocities, `vel` is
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
- Channel 10 splits into one auto track per mapped drum preset in `gm.ts`,
  including Kick (35/36), Snare (38/40) and Hat (42/44/46).
  Each bar overrides its 16th-step pattern with rounded velocity/127; hits snap to
  straight 16ths. Duplicate hits in a step keep the loudest and report the merge.
  Other drum keys are dropped once per key. Drum note lengths and kit/open-hat
  distinctions cannot be represented by these patterns and are reported.
- Import produces one section `score`, form `["score"]`, no chord symbols, and title
  from the option or the first source track name. `checkScore` verifies bar integrity.
  Import reports include source track names and 1-based measures wherever applicable.
  A file with no supported notes opens one silent notes track. Source names exceeding
  80 characters and titles exceeding 200 characters are shortened with a report. The
  existing score limits (64 tracks, 4096 bars per section, 1,024 written events per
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
  end. A note under the pedal is written at its written length (the arranged event's
  `held` beats taken off), so the pedal is not applied twice and a re-import keeps every
  note (2026-11-19, found by the test-depth corpus: a pedalled Chopin étude lost 31 notes). Melodic tracks get distinct channels skipping 10; more than 15 are refused.
  Drum tracks use channel 10 and each preset's first mapped key. Offs precede ons at equal times.
  Velocity is rounded and clamped to 1–127. Fractional MIDI ticks and tempo-field
  rounding/clamping are reported. Chord symbols, auto-pattern provenance, synthesis
  parameters, mix/master settings, the song metadata other than the title and lyrics (per track) are reported as lost; notation is represented by its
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
- `music MIDI keeps mapped percussion beyond kick, snare and hat`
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
- `music MIDI writes notes at their written lengths under the pedal, so a re-import keeps every note`
- `music MIDI allocates all fifteen melodic channels around percussion`

### ABC

**A song from a local music model** (owner decision, 2026-11-09): an outside agent working
through the CLI or MCP may use a music model the user runs on their own machine, such as YuE2
(https://github.com/multimodal-art-projection/YuE; Linux and an NVIDIA GPU with 24 GB), which
writes an ABC score beside its audio. The agent turns that score into an editable song with
`music_create` (`abc`) or `convert`, then edits, checks and renders it as usual. GladOffice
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

- The reader bounds the expanded play order at 256 entries and skips invalid meters.
  Voice and part IDs stay unique when their source names shorten to the same ID.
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
  locrian), and explicit accidentals as the tonic's key: both reported. Clef words set
  the voice's clef or change it (format-ops.md, Tracks › Clef changes); `transpose=` and `octave=` are reported and not applied.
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
  the nearest and is reported), with the articulations and dynamics inside the braces (their
  other marks are reported); a decoration before the brace is the main note's.
- **Tuplets** `(p`, `(p:q`, `(p:q:r` with the standard's default q (3 for 2, 4 and 8,
  2 for 3 and 6, and 3 in compound meters or else 2 for 5, 7 and 9) become one group
  `{n, m, unit}` with `n/m = p/q` and the coarsest unit that makes the group's written
  length a whole number of units, up to 64 in the time of 64 as in the file (`music ABC
keeps every note of a tuplet of up to 64`); a group that cannot be written so, crosses a bar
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
  a `w:` line: its words go on where the line stopped, in the same verse. Plain ABC uses one version `und`.
  Export prefixes each version's verses with a `%gladoffice-lyrics ID LANG` comment,
  adding `default` for the default version. The words of the others are comments too (`%w:`), so
  another program shows the default version alone. Import starts verse numbering anew for each.
  Acceptance: `ABC keeps lyric languages and verses across versions`.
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
  differs from ours, including at a part's start. A voice also writes its key where the
  voice before it left another: abcjs passes a `[K:…]` on to the voices written after it.
- Bars are written four to a line, fewer before a new key, which starts a line (inside one, abcjs
  plays the overlays after it in the old key), voice by voice, with `|`, `|:`, `:|`, `:|:`, extra
  colons for more than two passes, endings (`|1`, `:|2`, a `||` after a volta that the
  next bar does not continue), `||` between parts and `|]` at the end. Internal voices
  are overlays `&`. Each event is written as it is, so dotted values, tied fragments,
  rests and tuplet groups (`(3` when n, m and the count are the standard's defaults,
  else `(n:m:r`) read back to the same events. Accidentals are written where the bar's
  state (key signature and earlier accidentals) differs, and where the tie rule would
  otherwise carry another pitch. An accidental holds for its letter and octave to the end
  of the bar in the whole `V:` voice, its overlays included, as import reads it; other
  programs (abcjs) end it at the `&`, so an overlay's first note on a letter an
  earlier one altered always gets its accidental, and ABC 2.1's default lets it hold in
  every octave, so a note is written with its accidental where either reading needs it
  (`^F f` is `^F =f`). Acceptance (`tests/abc-readers.test.ts`): `music ABC gives every
reader the same pitches: key changes by voice, accidentals by octave`.
- Chord symbols go on the first track's note at their beat, or else on an overlay of
  spacers (`x`) that the importer does not keep as a voice. Navigation is written on
  the first track. Words are annotations `"^…"`; pizz./arco annotations; rehearsal
  marks annotations (reported). Dynamics (our accent dynamics outside ABC 2.1's list are
  reported), hairpins, articulations (`!wedge!`, `!marcato!`), ornaments (delayed
  turns as turns, reported; auxiliaries other than the key signature's and ornament
  accidentals are reported), `!arpeggio!` (downward: reported), pedal (`!ped!`,
  `!ped-up!`), slurs that ABC can nest (others are reported), ties, grace groups with the
  articulations and dynamics of their notes and lyrics (one `w:` line per verse after each line of a voice that has lyrics, `_`
  under held notes, `*` under skipped ones) are written.
- Reported as lost, once per track: note velocities, chord velocities, `soundLevel`, tremolo, octave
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
- `music ABC continues a line of words with +: and starts no new verse`
- `music ABC picks a tune by X number and reports the others`
- `music ABC reports what it cannot keep and never invents notes`
- `music ABC round-trips feature fixtures deep-equal`
- `music ABC writes auto drum hits at their General MIDI keys so they read back as drums`
- `music ABC spells black keys from the key signature: flats in flat keys`
- `music ABC writes the accidental of a note another voice of the bar altered`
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
  ([audio.md](../audio.md)); Music keeps its own formats (notation and `.gladmusic`) and its
  audio exports, and opens no audio file.
- The wrapper only replaces non-finite PCM with zero and clamps finite PCM to ±1
  (upstream only silences NaN and allows amplitudes up to ±8), then encodes,
  finishes and drains packets. Upstream `finish()` flushes the filterbank and
  produces at least two audio frames even for 1 / 1,151 / 1,152 / 1,153-sample
  inputs at 44.1 and 48 kHz. The first frame is upstream's tag with frame
  count excluding the tag, a seek table and
  the `LAMErusty` extension: 528 samples of encoder delay (measured 1,057 minus
  529 decoder delay), end padding = audio frames × 1,152 − input samples − encoder
  delay, and valid music/tag CRCs. Both delay and padding use 12 bits. Every
  stereo frame uses joint stereo. Decoders trim to the input length without
  losing the tail. The wrapper adds no silence and changes one thing in the tag: its name
  is `Xing`, not upstream's `Info`, with the tag's CRC made anew. Apple's decoder ignores
  the frame count of an `Info` (constant bitrate) file and takes the length from the bytes
  over the average frame size. Upstream never pads a frame, so at 44.1 kHz Safari lost the
  end of every sound (0.3 s of 71 s at 64 kbit/s; measured on GitHub's macOS, 2026-12-22);
  under `Xing` it decodes to the exact length. The encoder
  identifier denotes the tag format, not the LAME codec. No GPL or LGPL encoder
  is bundled. Full dependency licenses are generated from Cargo.
- Acceptance: `music mp3 sanitizes PCM without changing playback samples`,
  `music mp3 flushes short inputs with exact gapless Xing fields`,
  `music mp3 produces deterministic bytes`,
  `music mp3 decodes exact lengths and preserves the aligned tail in FFmpeg`,
  `music editor opens the sample, plays, edits a note and exports wav and mp3`.
  FFmpeg tests skip when it is absent; the browsers check exported MP3 duration
  within 1 ms of the WAV render, after the Audio editor's own trim (`mp3Trim`) where the
  decoder keeps every frame (WebKit on macOS; audio.md, Formats).
  FFmpeg decoding selects the MP3 demuxer explicitly: FFmpeg 8.0.1's automatic
  probe misidentifies the 1,152-sample 44.1 kHz chirp as VVC, although its MP3
  demuxer decodes the file to exactly 1,152 samples.
- Ogg Opus checks WebCodecs `AudioEncoder.isConfigSupported` for `opus`, stereo,
  48 kHz and 160 kbit/s. A 64-tap windowed-sinc polyphase filter resamples the
  synthesizer's 44.1 kHz output. The Apache-2.0 Ogg muxer follows RFC 3533 and RFC 7845:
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
  browser's WebCodecs `AudioEncoder` (`mp4a.40.2`) where `AudioEncoder.isConfigSupported`
  accepts that configuration, else the bundled AAC-LC encoder (fdk-aac-free in
  WebAssembly, registered with Mediabunny: [video.md](../video.md), 4 › The bundled AAC
  encoder; owner decision, 2026-12-02); the container is written by Mediabunny (MPL-2.0,
  unmodified), the library the video export already uses (`AudioSampleSource` into
  `Mp4OutputFormat`), loaded only on M4A export inside the same short-lived Worker as MP3,
  Ogg and FLAC (`apps/music/src/aac-encode.ts`), where the bundled encoder runs in place.
- The option is shown wherever WebAssembly runs (as MP3's); without it and without the
  browser's AAC encoder it is hidden, not disabled, as no reason helps the user: the other
  formats stay. Offline before the bundled encoder was ever loaded, the export says the
  browser cannot encode M4A and names MP3 and WAV.
- The CLI writes M4A too: `music render` and `audio render` encode AAC-LC with the bundled
  fdk-aac WASM, no browser needed (cli-and-acceptance.md; audio.md).
- Acceptance: `music m4a is offered where the browser or the bundled encoder writes AAC`,
  `music m4a writes AAC in an MP4 container through Mediabunny`, `music m4a uses the
bundled AAC encoder where the browser has none` (`apps/music/tests/audio-m4a-fallback.test.ts`).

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
  bottom line to top line), then trimmed to its marks. Without a layout engine (the
  CLI's jsdom) the marks are the notes' boxes, the words and the rectangles VexFlow
  draws, so a volta's bracket over the first staff gets its room (2026-12-11 trial: it
  stood above the trimmed system and printed over the previous system's lowest staff). The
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
- **Staff names in the left margin** (2026-12-11 trial: "Piano RH" over the chord symbol
  and the first note): a system of several staves prints each named staff's name before
  the system, right-aligned and centred on its staff; every system gives up the widest
  name's room, so the systems stay aligned and nothing above a staff is a name. The
  editor keeps its names above the staves.
- **Grand staff:** two neighbouring notes tracks that `grandStaffParts` makes one part
  (one preset, named as an instrument's hands — "Right hand"/"Left hand", "Piano
  RH"/"Piano LH" — or a keyboard's "1"/"2") are joined by a brace, as an auto track's
  two staves are, in the editor and in print.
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
  vector pages on the paper of Settings › Region in the app (shell.md, Settings › Region:
  Letter in the Letter regions, A4 elsewhere); the CLI takes the region of its locale
  (`Intl.Locale` maximised). Margins 15 mm. Page 1 opens with the title (centred)
  and the composer (right) when set; systems never split across pages; each page
  number is centred at the foot. Text is real PDF text in subset Source Serif 4
  (`sfntBytes`, served from our font folder) with the GladOffice script fallback for
  characters it lacks, shaped by `@gladoffice/pdf-text` (Arabic letters join, no fi or ffi
  ligature), so every word is searchable and copyable.
- **Image:** File › Export › Score image (SVG)… writes the whole score as one tall image:
  the title and composer, then every system, vector with the music glyphs as paths. Score
  image (PNG)… writes the PDF's pages, one image a page laid out as the PDF lays it out
  (paper, margins, title, page number; `scorePageSvgs`), at 2× the paper in points, as the
  command line does (cli-and-acceptance.md, Render formats; 2026-12-11 trial: one tall PNG
  came out as an unreadable strip): a score of one page is `<name>.png`; a longer one is
  `<name>.zip` holding `<name>-1.png`, `<name>-2.png`, … (stored, not compressed again:
  PNG already is); the export format list says so (`png` has the extensions `png` and
  `zip`), so a bridge client gives a `.zip` path for a longer score. Both have a white paper background and black ink in either theme:
  document content never uses chrome tokens.
- Acceptance: `music score PDF lays the systems out on pages with title and page numbers`,
  `music score PDF uses Letter where the locale does and A4 elsewhere`,
  `music score PDF packs systems with print spacing`,
  `music score exports lay the score out as written, with or without accompaniment`,
  `music score PDF opens in pdf.js with its title in the text layer`,
  `music score PDF keeps Arabic titles and words with ff, fi and fl whole`,
  `music score image draws music glyphs as paths on white paper`,
  `music score PDF turns SVG paths, colours and transforms into PDF geometry`,
  `music score PDF fills the last system and prints one or two staves larger`,
  `music score keeps a section name above the chord symbols and staff names`,
  `music score prints staff names in the left margin, clear of chords and notes`,
  `music score keeps a volta bracket above the first staff of its own system`,
  `music score joins a piano's two hands with a brace`,
  `music notation draws lyrics under the staff with hyphens and melisma lines`,
  `music render measures Bravura glyphs so the score keeps key signature, dots and lyrics`,
  `music score image (PNG) is the PDF's pages: one PNG, or a zip of one a page`.

### Editor wiring

- File keeps Open the example song and Music library… and adds Import… plus an
  **Export submenu** (File › Export ▸; owner decision #38, 2026-11-14: the shared File
  menu has one level of submenus, `FileMenuItem.children`, as Docs' File › Export and
  Open with use, so the eleven formats leave the main list): MusicXML…, MIDI…, ABC…,
  WAV (16-bit)…, WAV (24-bit)…, MP3…, Ogg (Opus)…, M4A (AAC)…, FLAC (lossless)…, Stems,
  one file per track… (Stems), PDF score…, Score image (SVG)…, Score image (PNG)…, and last the check item **Score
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
  `a score opened from .midi exports MIDI as .midi` opens a real MIDI file and
  advances the paint before checking the bytes written through the shell.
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
  Direct MusicXML/MXL/MIDI/ABC opens also convert on mount (an ABC file's first tune), in
  the same short-lived import Worker (on the main thread where there is no Worker), so a
  large orchestral score does not freeze the window while it opens; the Worker's answer is
  the converters' own validated document, not parsed again on the page, and a refused part
  still names the XML part limit in the UI language. Acceptance
  (`apps/music/tests/import-export.test.ts`): `opening a notation file converts it in the
import Worker`, `a notation file opened through the Worker names the XML part limit`.
  The importer, its Worker and the ZIP checks the Worker loads with the first .mxl are not
  in Music's first open but are kept for an offline first use (the Music kind's
  `onUseAfterOpen` and `workerPartsOnUse`; shell.md, Idle preload of the main editors).
  Neither are the ABC and MIDI converters of Export (`exportNotation`, in the importer's
  module) nor the audio export's encoder Worker (`workersOnUse`): each loads with the first
  export of its kind and is kept for an offline first use, the FLAC and MP3 encoders that
  Worker loads on use with it (`workerPartsOnUse`; `a Music audio export finds the encode
Worker's FLAC and MP3 encoders offline`, `apps/web/tests/editor-preload.test.ts`).
  Conversions use a fresh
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
- Shell, Home, PWA and desktop register musicxml, mxl, mid, midi and abc as music;
  the shell, Home and the PWA also mscz and mscx, which the desktop installers do not claim.
  MIME mappings include notation formats (`text/vnd.abc` for ABC) and MP3/Ogg.
  MusicXML and ABC are protected from extension-only renaming by the platform's
  text-format rules.
