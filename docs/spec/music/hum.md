<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: hum to score

Part of [music.md](../music.md). Owner approved 2026-12-02 for Alpha, UI included. Built in
two phases: phase 1 is the analysis (this page's algorithm, a module in `music-core` and a
script that prints and writes what it hears); phase 2, after the owner has looked at the
phase 1 results, is the Record melody control, the preview and the `transcribeAudio` op
(owner decision, 2026-12-02: snapping to the key's scale is on by default, with a switch in
the preview to write the notes as sung).

The user hums or sings one melody line to the metronome; the app hears it on the device and
writes it as notes. Nothing is uploaded and nothing is downloaded: the analysis is our own
code (no model file, no dependency), in `@gladoffice/music-core/hum`, DOM-free so it runs in
a Worker, in Node and in tests.

## Analysis

`transcribeHum(samples, sampleRate, options)` takes mono PCM and returns the notes it heard,
in seconds and on the beat grid, the key and the bars to write.

Options: `bpm` (quarter notes per minute), `timeSig`, `downbeat` (seconds into the audio
of beat 1 of the first bar: the first click after the count-in; without it the grid follows
the singer, step 5), `grid` (8: eighths, the default; 16: sixteenths), `key` (use this
key instead of estimating one), `octave` (−2 to 2 octaves added after the analysis),
`toKey` (transpose the melody from the key it was sung in to this key, by the nearer
direction) and `inKey` (default on: notes move to the key's scale, step 6).

1. **Resampling.** The audio is low-passed and decimated by a whole factor to 8 to 16 kHz;
   the pitch range is 60 Hz to 1,200 Hz (a low male hum to a high soprano).
2. **Pitch (pYIN-style).** Frames of 40 ms every 10 ms. For each frame the YIN cumulative
   mean normalised difference is computed; every threshold from 0.01 to 1 (step 0.01),
   weighted by a Beta(2, 18) prior, votes for the first dip below it (parabolic interpolation
   gives the period), so a frame has several pitch candidates with probabilities, and what
   is left is the probability that it is unvoiced. Frames quieter than 30 dB below the loudest
   frame have no candidates.
3. **Tracking.** A hidden Markov model over 20-cent pitch bins (each voiced and unvoiced)
   picks the most likely path (Viterbi): pitch moves at most 240 cents per frame, voicing
   switches with probability 0.01. This removes octave jumps and single-frame errors.
4. **Notes.** Voiced frames become MIDI values (fractional), smoothed by a 5-frame median.
   The singer's tuning offset (the duration-weighted circular mean of every frame's distance
   to the nearest semitone) is removed first, so a singer 30 cents flat is not read as a
   semitone lower. Within a voiced run a new note starts when the pitch, averaged over one
   vibrato cycle (170 ms), stays more than 0.75 of a semitone from the current note's recent
   median for 40 ms (hysteresis: a singer's ±1 semitone vibrato does not split a note; the
   cut goes to the steepest change nearby), or at an energy dip of 4 dB with a fall before
   and a rise after it within 150 ms (a repeated note sung on one pitch). A piece shorter
   than 200 ms, or than half an eighth note at the metronome's tempo when that is shorter, that
   touches a neighbour without a dip is a glide or scoop and joins the neighbour nearer in
   pitch (owner decisions, 2026-12-07: 150 ms before; the tempo bound keeps fast legato eighths,
   which a fixed 200 ms merged above about 150 BPM; the tempo is known for a Record melody take
   and for an audio file given `bpm` and `downbeat`; otherwise the singer's tempo is estimated
   only after the notes, so 200 ms holds). A note's pitch
   is the median of its middle 60 %; a short note
   (under 150 ms) an octave away from both neighbours is moved to their octave.
5. **Quantisation.** With the metronome (`bpm` and `downbeat`), onsets and ends are placed on
   its grid (`downbeat` + n × grid step): an onset to the nearest step, an end to the nearest
   step after a quarter-step bias towards later (sung notes fade before their written end).
   A note that starts before the downbeat by less than a step starts on it; earlier ones are
   dropped. Without it (a recording made without the click, the command line's audio file),
   the singer's quarter is estimated from the onsets (the inter-onset intervals that fit
   whole eighths best, with a mild preference for about 100 BPM, so the beat is not halved
   or doubled), each interval becomes a whole number of steps and the quarter follows the
   singer (15 % of the way at each note, never more than 15 % from the estimate, so an
   uneven singer does not walk the beat away); the first bar line goes where the most note
   length falls on downbeats, the notes before it a pickup. Either way a note shorter than
   half a grid step is dropped (it cannot be written at that grid), two notes on one step
   keep the longer, and a note is cut at the next note's onset.
6. **Key.** The duration-weighted pitch-class histogram (the sung pitches, tried at tunings
   from −50 to +40 cents) is correlated with the Krumhansl–Kessler major and minor profiles;
   the best of the 24 keys wins (spelled with the fewest accidentals: Db major, F# minor; a
   close call between a major key and its relative minor goes to the major). `key` skips
   this. With `inKey` (the default) each note then moves to the nearest note of the key's
   scale (minor: natural minor and the leading note) after removing the singer's drift there
   (the median distance to the scale of the notes within 3 s); a note more than 0.75 of a
   semitone from the scale stays as sung. Amateur singers drift and compress intervals; on
   the owner's hums this raised the right intervals from about 50 % to 70–83 %.
7. **Bars.** Quantised notes become bars of the time signature: rests fill the gaps (the
   usual fill, Bar integrity), a note crossing a bar line is split and tied, and a length
   that is not one written value is written as tied values, longest first.

Acceptance:

- `hum tracks a clean sine melody within a semitone on 95 % of voiced frames`
- `hum tracks a sawtooth melody with vibrato and glides`
- `hum keeps the octave of a voice with a weak fundamental`
- `hum survives noise and breath between notes`
- `hum removes a constant tuning offset`
- `hum splits a repeated note at an energy dip`
- `hum folds a pitch piece under 200 ms, or half an eighth at the metronome tempo`
- `hum keeps legato eighths at 220 BPM as notes`
- `hum folds under 200 ms at the 44.1 kHz hop`
- `transcribeAudio hears legato eighths at its metronome tempo`
- `hum quantises early and late onsets to the grid`
- `hum drops notes shorter than half a grid step`
- `hum writes sixteenths with the sixteenth grid`
- `hum ties a note across the bar line`
- `hum estimates major and minor keys`
- `hum follows the singer's tempo without a metronome`
- `hum transposes to the score key and shifts octaves`

The measured accuracy (synthetic set and the CC0 voice recordings) is in the test output and
in the phase 1 report. Measured on 2026-12-07 through the product path (the heard notes with
their cents, then writing):

| set                                       | measure                                                                                                     | 150 ms glide (before) | 200 ms, or half an eighth with the metronome (now) |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------- |
| 18 synthetic takes                        | mean note F (onset within 50 ms, pitch)                                                                     | 91.3 %                | 91.3 %                                             |
| 18 synthetic takes                        | mean notes written right (metronome grid, pitch)                                                            | 92.5 %                | 92.5 %                                             |
| owner's 3 Happy Birthday takes (25 notes) | recall / precision / F of the written pitch sequence, aligned at the best transposition, in key (no timing) | 82.7 / 91.4 / 86.8 %  | 82.7 / 94.4 / 88.1 %                               |

The step 4 values were swept one at a time (pitch split 0.6–1, its 20–80 ms, the 150–500 ms
centre, the 50–250 ms glide, the vibrato window, the 2.5–6 dB dip and its window, the shortest
note, a least spacing between dips). No synthetic take changed by more than 0.2 %. Only the
glide was taken: 200–220 ms all give 88.1 % on the owner's takes (the same 62 notes right, 66
written instead of 68), and the owner chose 200 ms bounded by half an eighth (2026-12-07); the
synthetic takes, at 100 BPM with the metronome, fold under 150 ms and score as before, and the
owner's takes, without one, fold under 200 ms. Other gains came at one or two values
with lower results beside them (a 3 dB dip, 87.7 %, also split a held note in a CC0 scale).

## Record melody

**Record melody** sits in the transport group after the metronome and its count-in. It is
hidden when the browser cannot open a microphone, and disabled while the score cannot be
edited (no notes track, read only, or open in another window; the dialog checks again and
never opens the microphone for such a score). Pressing it stops playback and only then
asks for the microphone (the browser's prompt); nothing records before that press. A setup
that fails after the microphone opened releases it at once. The dialog, its capture and
analysis and the Worker load on the first press and are kept for an offline first use (the
Music kind's `onUseAfterOpen`, architecture.md › Chunk grouping rules). Music's first open
holds only the button: its microphone check is inline and where the take goes is taken by
the controller (`recordTarget`), so the toolbar imports no hum or microphone module.

The dialog (a popover by the button) closes, dropping the take, on **Cancel**, Escape or a
press elsewhere in the editor. The shell's own controls (Home, another tab) lie outside the
editor: leaving the tab never closes it, the take goes on behind and the dialog is there on
return, in whatever state it reached (shell.md, Background tabs rest). A press on Record
melody itself is left to the button, whose click closes the dialog. Acceptance:
`Record melody keeps recording when its tab goes behind`, `Record melody closes on Escape
in the editor`, `Record melody leaves a press on its own button to that button`.

The dialog goes through these states:

1. **Count-in.** The metronome clicks at the tempo, time signature and click unit in force
   at the insertion bar's beat 1 as playback plays it (`barStartBpm`: a tempo change earlier
   in a bar, a finished ramp, the first step of a ramp starting there, the played tempo
   range) for the toolbar's count-in, at least one bar; the dialog shows the clicks left as
   the singer hears them (output latency included), so it shows the take as started at the
   downbeat they hear, never before. The latency is read until the downbeat is played and
   frozen by the first read at or after it, whoever reads it (the cue, the capture, Stop):
   an output switched during the count-in counts, one switched after it does not, and the
   cue, the limit and the take's `downbeat` all use that one value. A
   fermata in the bar is a hold, not a tempo: the count-in clicks the bar's pulse. A
   tempo or meter a take could not be clicked or written in (`writableTimeSig`) never opens
   the microphone. Sound in the count-in (a reference pitch) is no part of the melody: notes
   that start more than a grid step before the downbeat are left out before the key is
   estimated and before the preview's starting octave is chosen (only the notes on the grid
   the dialog shows choose it: it follows the grid until the octave is set with − or +),
   and the take keeps only the count-in's last beat (a click, at least a
   quarter, so a note cut there starts more than a grid step early and is left out too), so
   a long count-in never counts against the analysis limit. The input is taken with echo
   cancellation on (the clicks
   are not heard back as notes), noise suppression and automatic gain off (they bend a
   held note).
2. **Recording.** The clicks go on; the dialog shows a level meter, the time and **Stop**.
   A take stops by itself 2 minutes after the downbeat the singer hears (output latency
   included), in the capture itself (a tab in the background draws no frames but keeps
   capturing): the microphone is released there with the block that crosses the limit kept
   up to it, and the dialog goes on to the analysis once the capture has ended, never
   before. Where the take goes (section, bar and track, Insert below) is taken when Record
   melody is pressed: a selection made while the dialog loads never moves it, and a track
   deleted meanwhile closes the dialog instead of writing to another track, even one made
   anew with the same id (the editor gives each track a serial from a counter that only
   grows; every deletion retires it, even with a track of that id added in the same batch,
   as `applyMusicOps` reports the ids it removed in `retired`; the history step keeps them,
   and Undo and Redo of that step retire them again, so the track either brings back is a
   new one too). Record, Record again and Insert check the destination again before the
   microphone opens or the notes are written.
   Beat 1 of the first bar after the
   count-in is the
   transcription's `downbeat`, corrected by the output latency the browser reports.
3. **Analysing.** Steps 1 to 4 run in a Worker loaded on first use (with the dialog, never
   at the editor's opening); **Cancel** stops it. Steps 5 to 7 run on the page, so a change
   in the preview shows at once.
4. **Preview.** The notes as a strip of bars (beat lines, one bar per cell, the pitch
   height to scale) with their count and key, and the options: **Grid** (Eighths,
   Sixteenths), **Octave** (− and +, −2 to 2), **As sung** (off by default, so step 6
   snaps the notes to the key's scale; on writes them as sung, semitone by semitone) and
   **Transpose to the score's key** (on by default). **Insert**, **Record again** and
   **Cancel**.

From the take's start until its melody is inserted or dropped the tab is busy (shell.md, Long
actions), so closing the tab or the page asks first (`the tab is busy from the start of a take until
its melody is in the song or dropped`).

Errors are said in the dialog, with **Close**: the microphone was refused (with how to
allow it in the browser's site settings), there is no microphone, the browser cannot
record, the browser opened no sound output for the clicks within 5 s (editor.md, Transport),
or no melody was heard (no voiced note longer than half a grid step).

## Insert

Insert writes the bars at the selected note's bar (beat 1), or the first bar of the
form's first section when nothing is selected, in the staff's notes track, voice 1,
over what was there: the `paste` op with a notes clip, after `addBar` ops when the melody
is longer than the score's bars from there hold, counted in ticks (a later meter change or
a short last bar holds less; added bars take the last bar's meter, up to the bar limit).
The rests after the last note are the take's padding: they are dropped, and rests fill
only to the end of the score's bar the melody ends in, so no bar is added for them and the
next bar is never touched. Silence before the first note is trimmed the same way (Codex
review, 2026-12-03): every whole score bar of rests before it is left as it is, and the
paste starts at beat 1 of the bar the first note falls in (a rest before it inside that
bar stays, so the melody keeps its place in the bar). A whole bar skipped that is off the
64th-note grid (a 100-tick pickup) leaves a rest no written value holds: it is rounded to
the nearest 64th, so the melody moves less than half a 64th and its bar stays full. It is
one batch, so one Undo removes it. The take's
tempo is the bar's (the metronome's); the score's tempo, time signature and key do not
change. Acceptance:
`hum inserts the melody from the bar in one batch and adds the bars it needs`,
`hum insert keeps a note tied across the bar line`,
`hum insert adds the bars a shorter bar cannot hold`,
`hum takes the metronome from the bar's tempo, time and key`,
`hum setting counts in at the tempo in force at the bar`,
`hum counts in at the tempo playback starts a ramp with`,
`hum insert pads only to the end of the bar the melody ends in`,
`hum insert leaves the bars before the first note as they are`,
`hum insert after a bar off the 64th grid starts the melody on the nearest 64th`,
`Record melody keeps one beat of a long count-in, not a second`,
`Record melody counts its limit from the downbeat the singer hears`,
`Record melody never writes to another track when its track is deleted while it loads`,
`Record melody writes where it was pressed, whatever is selected while it loads`,
`Record again chooses the octave with the grid the dialog shows`,
`Record melody recomputes the automatic octave with the grid until it is set by hand`,
`Record melody never writes to a new track made with the id of the one it was pressed on`,
`Record melody takes the output latency in force at the downbeat`,
`Record melody freezes the output latency at the played downbeat for every reader`,
`Record melody never writes to a track deleted and made anew in one batch`,
`Record melody never writes to a track that Undo brings back in place of its own`,
`Record melody shows the take starting at the downbeat the singer hears`,
`hum ignores sound before the count-in ends`,
`hum keeps a short first note an octave from its only neighbour`,
`Record melody inserts as one undo step`, `Record melody says when the microphone is refused`,
`Record melody never opens the microphone for a score it cannot edit`,
`Record melody ends a take at its limit in the capture, with no frames drawn`,
`Record melody releases the microphone when the take cannot be set up`,
`editor-preload.json keeps Record melody and Transpose for a first offline use of Music`,
`Music's toolbar reaches no hum module statically`.

## From an audio file

**Melody from audio file…** sits right after Record melody (owner request, 2026-12-08): the
same transcription for a recording the user already has. It is shown where the browser can
decode audio (`OfflineAudioContext`), with or without a microphone, and disabled as Record
melody is. Pressing it stops playback, takes where the take goes (`recordTarget`, as Record
melody does) and opens the system file picker for `audio/*` (WAV, MP3, M4A/AAC, Ogg, Opus,
FLAC: whatever the browser decodes); a cancelled picker opens nothing. The chosen file opens
the Record melody dialog without its microphone: it goes straight to **Analysing**, then the
same **Preview** (Grid, Octave, As sung, Transpose to the score's key) and **Insert**, one
undo step at the same destination (Insert above); there is no Record again. With no
metronome behind it, the tempo is the singer's, estimated (Analysis, step 5, without `bpm`
and `downbeat`), and step 4's glide bound is the fixed 200 ms. While it analyses and in the
preview, one line says that it works best for a single voice or instrument and that a full
mix with accompaniment gives poor results.

The file is decoded on the page by the browser's decoder (`decodeHumFile`,
`apps/music/src/hum/decode.ts`): `decodeAudioData` of an `OfflineAudioContext` at 16 kHz (the
analysis decimates to 8 to 16 kHz anyway; a decoded minute of stereo holds about 7.7 MB),
its channels averaged into one. The limits are the command line's: a file over 16 MiB
(`MAX_HUM_BYTES`) is refused before it is decoded, and a decoded length over
`MAX_HUM_SECONDS` (3 minutes) after it, each said in the dialog with **Close**, as is a file
the browser cannot decode (convert it to WAV or FLAC). A 16 MiB file at a low bit rate may
hold hours (a two-hour voice recording in 12 kbit/s Opus decodes to about 440 MB at 16 kHz),
so before decoding, a media element reads the length the file's headers state (Codex review,
2026-12-08): a stated length over 12 minutes (four times the limit; the browser decodes at
the file's own rate before resampling, about 276 MB for 48 kHz stereo) is refused unread by
the decoder. It is not held to 3 minutes, since a VBR MP3 without a Xing header can be
estimated about 3.4 times too long (Codex review r2); the decoded length is exact. A file that states no length (a
recording made in a browser, an answer not given within 5 s) is left to the decoded length:
such a file at a very low bit rate (90 minutes of 16 kbit/s Opus in WebM) can still make the
browser's decoder hold about 1 GB before the refusal, a limit of decoding in the browser
accepted for Alpha (owner request: whatever the browser decodes). Closing the dialog while the file is read never starts the decoder. The samples are then heard in Record melody's Worker
(`hearTake`). The decoder and the dialog load with Record melody's chunk on first use;
Music's first open holds only the button, its check inline.

Acceptance:
`decodeHumFile mixes the decoded channels to mono at 16 kHz`,
`decodeHumFile refuses a file over 16 MiB before it is decoded`,
`decodeHumFile refuses a decoded length over the limit` (and a stated one, before decoding),
`decodeHumFile drops a decode its signal stops`,
`decodeHumFile says when the browser cannot decode a file`,
`Melody from audio file transcribes a picked WAV as one undo step` (E2E,
`e2e/web/music-hum.spec.ts`).

## Agent and command line

The `transcribeAudio` op (group clipboard) names an audio file and where to write it:
`{"op":"transcribeAudio","file":"hum.wav","section":"a","bar":1,"track":"melody"}`, with
`grid`, `octave`, `toKey` (transpose to the key at that bar), `asSung` (no snapping),
`bpm` and `downbeat` (the click the take was sung to; without them the tempo is estimated
from the singing). It is sent alone. The command line and MCP server check, in this order:
the destination (the section, the bar in it, a notes track: `humTargetError`, said as
such); the file's format by its first bytes, not its name: WAV and FLAC only (MP3, Opus
and other compressed audio are refused before anything decodes them, since silence in
them decodes to far more than their size; the user converts them first, and the editor's
Record melody records directly; its first 12 bytes decide before the rest is read); its
size (up to 16 MiB), from the same open file whose bytes are then decoded (it is read
once, at most one byte past the limit); the decoded
length (at most `MAX_HUM_SECONDS`, 3 minutes: the tracker keeps about 3 KB per 10 ms
frame) and samples (at most `MAX_HUM_SAMPLES`, every channel counted: 3 minutes of 48 kHz
stereo), for a FLAC counted from each frame's header before the frame is decoded. They
read the file to mono PCM in Node (`readHumAudio`, never the browser decoder: a FLAC mixed
block by block as it decodes into one array, never made from STREAMINFO's length alone (a
cut file may declare hours): at most 2^20 frames first, doubled as the frames decode, up to
the limit and the stated length; no array per frame is kept) and run
`transcribeOps`. A FLAC's frames are trusted, not
its STREAMINFO: every stream is read to the end of the file (zero padding and an ID3v1 tag,
the last 128 bytes starting "TAG", after the last frame are ignored, as common files carry
them), and frames whose channel count, sample rate, bit depth or total length disagree
with STREAMINFO, any other
bytes after the frames, a cut frame or a cut metadata block, are errors.
The caller's one op stays the batch: the ops it stands for land together or not at all, in
every mode, counted as one applied op with one record; every refusal (a missing file, a
file outside the allowed roots, audio the analysis cannot hear) names the caller's op and
keeps the refusal's own code and detail (`outside_allowed_roots` with `allowed_roots`).
`applyMusicOps` refuses it without a host.

**In the editor's AI panel** (owner rule, 2026-12-03: everything a user can do, the AI can
do) the op takes a file attached to the message, `"file":"attachment:0"`, as `importScore`
does (a path is refused: the panel reads no disk). It is sent alone: a batch holding it
and other ops is refused for that, first, as the command line refuses it, whatever else
in the batch is wrong. A batch holding more than one op sent alone (`importScore`,
`transcribeAudio`, `detectTempo`) names the first of them, at its index, in the panel and on
the command line alike (`sentAloneFailure` in music-core). As on the command line, the op
is one record: `music_apply` answers `transcribeAudio: ` and the summaries of the ops it
stands for, and a refusal of those ops names `transcribeAudio` at index 0, never an
`addBar` or `paste` the caller did not send. The checks run in the command line's order: the destination
(`humTargetError`); the attachment, read as a `.wav`, `.flac`, `.mp3`, `.m4a`, `.aac`,
`.ogg`, `.oga`, `.opus` or `.webm` file; its size (up to 16 MiB); and the length and
samples. Unlike the command line, the panel takes compressed audio (owner request,
2026-12-08): a file whose first bytes are not WAV or FLAC is decoded on the page by the
browser's decoder as a picked file is (From an audio file, `decodeHumFile`, with its limits
and refusals; the deadline drops a decode it cannot stop) and heard in Record melody's
Worker (`hearTake`). A WAV or FLAC is held to the limits (`MAX_HUM_SECONDS`,
`MAX_HUM_SAMPLES`) from its header or each FLAC frame's before any samples are held, and
read to mono PCM by the same reader as the command line's (`readHumAudio` in `@gladoffice/audio-core/hum-audio`, never the
browser decoder; a WAV's channels are mixed into its first, with no second buffer) in
Record melody's Worker (`hum-worker.ts`, `hearFile`), with the pitch analysis, so the page
never blocks and Stop ends both at once. The call reports itself alive every 10 seconds
from its start, the first download of its own module, the attachment's read and the
analysis' last pass included, and the Worker's share done with it, so the dock's 30-second
wait never runs out (agent-rpc.md, Long calls); at 9 minutes (the dock's hard cap is 10)
the call ends, whatever it waits on (a read that never ends too), stops the Worker and
writes nothing, so a call the dock gave up on never edits the score later. The Worker
loads the file reader with itself, not on use, so the offline download holds it (a
microphone take carries it unused). The notes heard
are written with the op's options (`transcribeHeard`, the second half of
`transcribeOps`). The melody lands as one step of the editor's history, so one Undo takes
it away, bars it added included; a score edited while the take is read or heard is not
overwritten (the op is refused: read the score again). No melody heard is a refusal, as
on the command line.

The dock asks before a transcription that may write over notes (Codex review, 2026-12-03):
its length is known only once heard, so `destructive` counts the bars of the target track
that hold notes from the op's bar to the section's end, and any such bar asks, "Delete or
empty bars: N" (`delete-content`, unit `bars`); a take into empty bars is not asked about.
The answer holds for the score as it was asked about: when the score changed before the
transcription ran (an Undo while the question was open), or while the take was heard, it is
refused as every edit is ([agent-rpc.md](../agent-rpc.md), Places) and asked about again.
Acceptance (`apps/music/tests/surface.test.ts`): `the editor's agent transcribes an
attached audio file as one undo step`, `the editor's agent refuses transcribeAudio
without an attached audio file it can decode`, `the editor's agent transcribes an attached MP3
through the browser's decoder`, `the editor's agent asks before a transcription writes
over notes`, `the editor's agent transcribes a two-bar take at the last bar as one undo
step`, `the editor's agent does not write a take over a score edited while it was read`,
`the editor's agent reports a transcription's progress`, `the editor's agent does not write
a take over a score changed after it was allowed`, `the editor's agent stops a
transcription at its own deadline`, `the editor's agent names the first op sent alone in a
batch, as the command line does`, `the editor's agent reports a transcription as one record`, `the editor's agent forgets a
transcription's answer when its run ends`;
(`packages/music-core/tests/hum/insert.test.ts`): `sentAloneFailure names the first op sent
alone in a batch`; (`packages/audio-core/tests/hum-audio.test.ts`):
`readHumAudio refuses a WAV longer than the limit from its header`.

Acceptance:
`transcribeAudio writes a hummed file into the score, in the score key`,
`transcribeAudio is refused when no host read its file`, `music run transcribes an audio file`,
`transcribeAudio checks the destination and the size before it hears anything`,
`hum target is checked before any audio is heard`, `hum refuses audio longer than its limit`,
`a FLAC that states no length is read to its end, and a cut one throws`,
`a FLAC longer than the limit is refused before its samples are held`,
`a FLAC with more samples than the limit is refused, every channel counted`,
`a FLAC read as mono is its channels mixed block by block`,
`a FLAC whose STREAMINFO states fewer samples than its frames hold throws`,
`a FLAC with no length ending one byte into a frame throws`,
`a FLAC whose STREAMINFO states less than its last frame holds throws`,
`a FLAC whose frames have more channels than STREAMINFO states throws`,
`a FLAC ending in an ID3v1 tag or zero padding is read, and other trailing bytes throw`,
`a FLAC frame whose sample rate or bit depth differs from STREAMINFO throws`,
`a FLAC of many tiny blocks decodes into one buffer, its length known or not`,
`a truncated FLAC declaring two hours allocates little and fails at its end`,
`transcribeAudio refusals keep the op and their codes, and one op is one record`,
`hum refuses a time signature it cannot write`.

Repeated notes on one breath: a spectral-change (flux) onset detector was tried on the
owner's hums and dropped; it found the repeated notes a 4 dB dip misses on one take and
split held notes on the other two (net fewer right notes). The energy dip stays.

## Script

`bun tools/hum-transcribe.ts <file.wav> [--bpm n] [--time 4/4]
[--downbeat s] [--grid 8|16] [--key "D major"] [--octave n] [--to-key k] [--out
file.gladmusic]` prints the notes it heard (seconds, MIDI, cents off, then bar, beat and
written length) and the key, and writes a one-track `.gladmusic` that
`gladoffice music render <file> --out score.svg` draws.
