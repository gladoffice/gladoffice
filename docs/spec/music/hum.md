<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: hum to score

Part of [music.md](../music.md). Owner approved 2026-12-02 for Alpha, UI included. Built in
two phases: phase 1 is the analysis (this page's algorithm, a module in `music-core` and a
script that prints and writes what it hears); phase 2, after the owner has looked at the
phase 1 results, is the Record melody control, the preview and the `music_apply` op.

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

## Script

`bun tools/hum-transcribe.ts <file.wav> [--bpm n] [--time 4/4]
[--downbeat s] [--grid 8|16] [--key "D major"] [--octave n] [--to-key k] [--out
file.gladmusic]` prints the notes it heard (seconds, MIDI, cents off, then bar, beat and
written length) and the key, and writes a one-track `.gladmusic` that
`gladoffice music render <file> --out score.svg` draws.
