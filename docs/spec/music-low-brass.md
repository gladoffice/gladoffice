<!-- SPDX-License-Identifier: Apache-2.0 -->

# Low brass synthesis

The `low-brass.ts` family adds `trombone` (tenor trombone, MIDI 40–72) and
`tuba` (MIDI 24–60), both sustained voices in the winds menu. Both use the
spectral engine described in [Music: Realism](music/synthesizer.md#realism), with partial
and noise envelopes fitted to the University of Iowa MIS recordings. Each
model is loaded through `Voice.data`, contains parameters only, and stays
within 50,000 bytes. No recording is included in the application.

The source pages are [tenor trombone](https://theremin.music.uiowa.edu/MIStenortrombone.html)
and [tuba](https://theremin.music.uiowa.edu/MIStuba.html). Their collection's
[licence](https://theremin.music.uiowa.edu/MIS.html) permits recordings to be
"downloaded and used for any projects, without restrictions."

`brightness` blends the measured pp, mf and ff spectra. `attack` stretches the
opening envelope, `release` stretches the measured release, `vibratoDepth`
sets procedural vibrato in cents and `vibratoRate` sets its rate in Hz. Tuba
has no procedural vibrato by default. Randomness uses only the event seed.
Both presets credit `GPT 6 Astra xhigh` and identify the Iowa source.

Acceptance names in `tests/instruments/low-brass.test.ts`, for each preset:

- `<preset> loads a compact sustained model and renders it deterministically`
- `<preset> brightness and velocity change its brass spectrum`
- `<preset> attack and release controls change the audible articulation`
- `<preset> vibrato depth and rate change the held pitch`
- `<preset> controls remain finite and click-free at their limits`
- The shared family checks, including tuning, sustain, level and a render
  budget of 40 ms per note-second.
- `tuba has procedural vibrato off by default`

Realism is measured against every note of each reference corpus with
`tools/analyze/score.ts`. Baselines are the old `frenchHorn` and `brassSection`
voices; neither is presented as an earlier trombone or tuba. Listening demos
contain the same reference notes and dynamics at matched loudness, plus a
short synthesized phrase.

The supplied tuba corpus has two mislabeled pp clips containing multiple
notes. Its replacement, `samples/notes/tuba-low-brass`, keeps the 26 mf/ff
notes and adds 13 pp notes from the original Iowa runs. The pp runs are
highpassed at 25 Hz and split 5 dB above their measured noise floor, yielding
12, 12 and 13 chromatic notes before selecting every third semitone. The
original corpus is retained. Both old baselines are scored again against
these same 39 notes.

Build the initial models with `tools/analyze/analyze.ts --kind sustained`.
`tools/analyze/low-brass.ts <preset> <raw.bin> <corpus> [<replacement-pp.bin>]`
compares 55, 45 and 40 dB weak-partial cutoffs with strictly harmonic tuning.
It keeps the lowest corpus envelope distance that fits the 50,000-byte
budget. The optional pp model replaces the original pp notes before this
comparison. Scores measure reconstruction of the fitted corpus; they are
not a blind listening assessment.

Rendering reuses `brass-spectral.ts`: inverse FFTs turn parameter envelopes
into periodic waveforms and diffuse noise tables at runtime. Adjacent
waveforms crossfade while their RMS level interpolates exponentially;
overlapping random offsets animate the synthesized noise. Generated tables
are shared by repeated notes, with the shared renderer reclaiming its
oldest entries. No generated waveform table is stored in the shipped model.
The initial oscillator-per-partial renderer exceeded the render budget for
these dense spectra. `attack` above 0.1 s also softens the initial
excitation, so a nonzero first measured envelope value cannot bypass a slow
attack.

Run the same fitter with the selected model and `--refine-noise` to calibrate
the residual level on the six worst notes. It compares noise gains in 3 dB
steps, then 1.5 dB around the best gain, and keeps only improvements in the
same distance metric. An improving boundary gain continues in 1.5 dB steps
until the distance rises. This changes band-envelope parameters, not
recordings or the synthesis engine.
