<!-- SPDX-License-Identifier: Apache-2.0 -->

# Classic keyboard realism

The existing `epiano`, `organ` and `bell` preset identifiers and all their parameter
names and ranges remain valid in saved files. Their implementations and parameter
specifications live in `src/synth/instruments.ts`. No recordings ship; modal frequency
ratios and amplitude envelopes are loaded from `models/` when a score needs them.
The electric piano uses published acoustics without a recording corpus. The organ defaults
to the fitted three-rank registration (8′, 4′, 2⅔′); explicit saved registrations remain valid.
Each instrument stays below 50 KB of model data and 40 ms per note-second.

`epiano` models the struck tine, coupled tone bar and nonlinear magnetic pickup.
`index` controls pickup harmonic richness, `indexDecay` its settling rate, `decay`
the damping rate, `release` the damper and `tine` the inharmonic attack. Velocity
changes pickup bark, rather than only loudness.

`organ` preserves the nine independent drawbars, attack and release. The reference
is a real tonewheel organ with slow rotary speaker; its harmonic balance and slow
modulation are fitted without copying audio. Drawbar steps follow logarithmic gain;
all drawbars at zero produce silence, including leakage and key click.
The 91-wheel generator folds ranks outside C1-F#8 back by octaves, including the
high drawbars on the top keys.

`bell` uses measured inharmonic tube modes. `ratio` scales their spacing around the
nominal strike pitch, `index` changes the high-mode excitation, `indexDecay` changes
its settling, `decay` changes modal damping and `release` damps the tube after note-off.
A tubular bell has a perceived strike pitch and inharmonic modes, so tuning is checked
from its fitted modal frequencies rather than a periodicity tracker.

**In tune only at `ratio` 3.5.** There the struck partials lie on 2, 3 and 4 times the
written note; any other `ratio` moves them off it, and the melody sounds wrong. `ratio` is
not the modulator ratio of an FM bell, although most library pieces with a bell were written as
if it were; they were retuned on 2026-12-22 (music-library.md, Bells in tune). The parameter
stays, as saved files use it; `setTrackInstrument` tells agents to leave it at 3.5.

**The top tube.** The recording of the highest tube (MIDI 76), which plays every note from
there up, rings its minor-third hum (partial 1.24) 7 to 10 dB louder than its octave.
`correctTopTube` in `tools/analyze/classic-keys.ts`, applied by `fit bell`, gives it the
balance of the tube below: the octave takes the third's level, the third lies 14 dB under
it, and the other partials below the octave are 8 dB lower.

Acceptance in `tests/instruments/classic-keys.test.ts`:

- `old classic keyboard parameters still parse and render`
- `epiano renders deterministically`
- `organ model data decodes and renders deterministically`
- `bell model data decodes and renders deterministically`
- `electric piano velocity adds pickup bark and the tine control adds a bell attack`
- `organ drawbars select their own ranks and zero drawbars are silent`
- `tubular bell modes keep their measured frequency ratios`
- `every bell tube rings a harmonic of its note loudest`
- `classic keyboard controls remain audible`

References, their individual licence quotations and original file URLs are recorded
outside the repository in each reference folder's `SOURCE.txt`. The listening demo
configuration is `b-plan/instruments/demos/classic-keys.json` outside the worktree.

The analysis tool's `corpus` command trims the references and highpasses at 45 Hz.
`fit organ` measures integer-harmonic amplitudes. For the bell, two fits are compared:
`fit bell` (24 modes, minimum 6 Hz separation, with MIDI 70 ff refitted at 64 Hz),
and `fit bell --gap 64 --modes 16`. Save each candidate outside the repository, then
`select bell <first-model.json> <second-model.json>` keeps the closer fit per note by
rendering both through the current synthesizer and measuring their log-mel distance.
This prevents transient side peaks from consuming modes needed by a sustained ring.
`before bell|organ` scores the previous synthesizer with the current metric; the
previous checkout's older metric must not be mixed into the comparison.
