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
   than 150 ms that touches a neighbour without a dip is a glide or scoop and joins the
   neighbour nearer in pitch. A note's pitch is the median of its middle 60 %; a short note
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
- `hum quantises early and late onsets to the grid`
- `hum drops notes shorter than half a grid step`
- `hum writes sixteenths with the sixteenth grid`
- `hum ties a note across the bar line`
- `hum estimates major and minor keys`
- `hum follows the singer's tempo without a metronome`
- `hum transposes to the score key and shifts octaves`

The measured accuracy (synthetic set and the CC0 voice recordings) is in the test output and
in the phase 1 report.

## Record melody

**Record melody** sits in the transport group after the metronome and its count-in. It is
hidden when the browser cannot open a microphone, and disabled while the score cannot be
edited (read only, or open in another window). Pressing it stops playback and only then
asks for the microphone (the browser's prompt); nothing records before that press.

The dialog (a popover by the button) goes through these states:

1. **Count-in.** The metronome clicks at the tempo, time signature and click unit in force
   at the insertion bar (Insert, below) for the toolbar's count-in, at least one bar; the
   dialog shows the beats left. The input is taken with echo cancellation on (the clicks
   are not heard back as notes), noise suppression and automatic gain off (they bend a
   held note).
2. **Recording.** The clicks go on; the dialog shows a level meter, the time and **Stop**.
   A take stops by itself after 2 minutes. Beat 1 of the first bar after the count-in is the
   transcription's `downbeat`, corrected by the output latency the browser reports.
3. **Analysing.** Steps 1 to 4 run in a Worker loaded on first use (with the dialog, never
   at the editor's opening); **Cancel** stops it. Steps 5 to 7 run on the page, so a change
   in the preview shows at once.
4. **Preview.** The notes as a strip of bars (beat lines, one bar per cell, the pitch
   height to scale) with their count and key, and the options: **Grid** (Eighths,
   Sixteenths), **Octave** (− and +, −2 to 2), **As sung** (off by default, so step 6
   snaps the notes to the key's scale; on writes them as sung, semitone by semitone) and
   **Transpose to the
   score's key** (on when the sung key differs from the score's). **Insert**, **Record
   again** and **Cancel**.

Errors are said in the dialog, with **Close**: the microphone was refused (with how to
allow it in the browser's site settings), there is no microphone, the browser cannot
record, or no melody was heard (no voiced note longer than half a grid step).

## Insert

Insert writes the bars at the selected note's bar (beat 1), or the first bar of the
form's first section when nothing is selected, in the staff's notes track, voice 1,
over what was there: the `paste` op with a notes clip, after `addBar` ops when the melody
runs past the section's end (up to the bar limit). Trailing bars of rests are not written.
It is one batch, so one Undo removes it. The take's tempo is the bar's (the metronome's);
the score's tempo, time signature and key do not change. Acceptance:
`hum insert writes the bars and adds bars at the section end`,
`hum insert keeps a tie across the bar line`, `hum setting reads tempo, time signature and key`,
`Record melody inserts as one undo step`, `Record melody says when the microphone is refused`.

## Agent and command line

The `transcribeAudio` op (group clipboard) names an audio file and where to write it:
`{"op":"transcribeAudio","file":"hum.wav","section":"a","bar":1,"track":"melody"}`, with
`grid`, `octave`, `toKey` (transpose to the key at that bar), `asSung` (no snapping),
`bpm` and `downbeat` (the click the take was sung to; without them the tempo is estimated
from the singing). It is sent alone; the command line and MCP server decode the file to
mono PCM (`decodeAudioFile`: WAV and FLAC in Node, MP3 and other compressed audio in the
local browser), run `transcribeOps` and apply the ops it returns as one batch. The
editor's AI panel refuses it and points to Record melody; `applyMusicOps` refuses it
without the host. Acceptance: `transcribeAudio writes a sung melody in the score's key`,
`transcribeAudio is refused without the host`, `music run transcribes an audio file`.

Repeated notes on one breath: a spectral-change (flux) onset detector was tried on the
owner's hums and dropped; it found the repeated notes a 4 dB dip misses on one take and
split held notes on the other two (net fewer right notes). The energy dip stays.

## Script

`bun tools/hum-transcribe.ts <file.wav> [--bpm n] [--time 4/4]
[--downbeat s] [--grid 8|16] [--key "D major"] [--octave n] [--to-key k] [--out
file.gladmusic]` prints the notes it heard (seconds, MIDI, cents off, then bar, beat and
written length) and the key, and writes a one-track `.gladmusic` that
`gladoffice music render <file> --out score.svg` draws.
