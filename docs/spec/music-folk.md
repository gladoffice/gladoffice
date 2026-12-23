<!-- SPDX-License-Identifier: Apache-2.0 -->

# Measured folk strings

The `FOLK` voices in `packages/music-core/src/synth/instruments/folk.ts` use
commuted waveguides. Harp, banjo and ukulele are fitted to their own recordings;
mandolin is fitted to Taku19810729's CC0 C-major scale. Only parameter tables ship, loaded through
`Voice.data`; no recorded waveform is included. Each model
must stay below 50 KB. The mandolin author is `GPT 6.1 Sol xhigh`; the other
voices retain `GPT 6 Astra xhigh`.

The string loop follows measured decay rates. Its excitation reconstructs a
minimum-phase response from the measured spectrum of the pluck and body, including
the banjo's membrane. The mandolin keeps its paired strings, detuning and repeated
tremolo picking until release. Brightness, decay, release and plucking position
remain editable; decay scales the measured decay rather than specifying seconds.

The approved mandolin preview by Taku19810729 at
https://freesound.org/people/Taku19810729/sounds/255837/ is now available locally.
Its individual page says "Creative Commons 0". Only the first 4.65 seconds are
used: the louder terminal handling transient is excluded. A 60 Hz highpass removes
rumble before the eight C-major notes (C4–C5, MIDI 60–72) are cut, retaining 5 ms
before each attack. This quiet, lossy, single-dynamic recording cannot establish
the full playable range, velocity response, or long decays. Scores compare the
same eight notes before and after fitting, not held-out recordings. The paired
course, editable detuning, pick attack and tremolo remain procedural; no waveform
ships. Outside the measured octave the nearest measured excitation and its body
bands transpose with pitch; the envelope levels are held at the nearest anchor.
The previous procedural loop losses are retained at the unmeasured range endpoints.
The mandolin also fits a small body-band decay table: a complementary one-pole
filter bank reshapes the paired waveguides' envelopes. This captures partials
whose decay does not follow a single monotonic string-loss filter. Band gains
interpolate over pitch and time, follow the decay control, and stop changing after
the measured interval. They contain levels only, never samples or phases.

Recording references are CC0: FreePats Concert Harp (K. Smith / Versilian Studios),
itsclipping's SX six-string banjo, and FreePats Flight Fireball tenor ukulele
(Mateusz Dąbrowski). Reference recordings and their quoted licences stay outside
the repository in `samples/free/<instrument>/SOURCE.txt`. The banjo reference is
a six-string instrument, so it does not establish five-string bluegrass technique.

Acceptance in `packages/music-core/tests/instruments/folk.test.ts`:

- `harp decodes its body model and renders deterministically`
- `banjo decodes its body model and renders deterministically`
- `mandolin decodes its body model and renders deterministically`
- `mandolin loads the eight measured CC0 registers and preserves paired-course shimmer`
- `mandolin body envelopes decode and decay controls the audible ringing`
- `ukulele decodes its body model and renders deterministically`
- `mandolin tremolo re-attacks the note within 0.15 seconds`
- `mandolin tremolo keeps picking while held and stops on release`
- `banjo decays faster than harp`
- `harp bass strings ring longer than its treble strings`
- `banjo has a brighter attack than the nylon ukulele`
- `banjo upper strings keep decaying during a long hold`
- `folk strings stay in tune between the range checkpoints`
- `harp notes are even from string to string and louder with the velocity`
- `a harp note above the range is no louder than the highest one`
- `a short harp note starts as loud as a held one`

The banjo, ukulele and mandolin are levelled on their peak. The harp is not: its peak is the
excitation's pulse, whose height varies from string to string and with the velocity, so notes were
up to 10 dB uneven, and B4 and C5 no louder at velocity 1 than at 0.6. Since 2026-12-23 it is
levelled on its first 0.2 s, at a distance from the peak that follows the register (`HARP_CREST`,
which keeps the former balance between the registers), and what the pulse has over `level` is
rounded off.

The existing family tests also enforce output level, release, determinism and
the 30 ms per rendered note-second budget. Compare old and new voices on the
same complete corpus using `tools/analyze/score.ts`; generate level-matched real,
new and previous MP3s with `scripts/realism-demos.ts` and the external folk config.

## Fitting and provenance

The downloaded audio and `SOURCE.txt` files live in
`../samples/free/{harp,banjo,ukulele}/`.
Corpus construction removes rumble at 25 Hz for harp and 50 Hz for the other
strings, keeps 5 ms before the onset and up to six seconds of decay, and follows
the source SFZ's MIDI mapping (the ganjo filenames use a different octave numbering).
There are 36 harp notes (mf/ff), 18 banjo notes (mf) and 13 ukulele notes (mf).
The single-dynamic models retain the same register response at other velocities;
their loudness is scaled by the caller, and brightness remains editable.

The first fit uses `tools/analyze/commuted.ts`, with register steps of three
semitones for harp and two for banjo/ukulele. The harp analysis needs a constrained
quadratic peak offset (at most half a bin), decay slopes down to 0.02 nepers/second
for its bass, and measured spans down to 60 ms for its treble. Otherwise a weak
non-peak can extrapolate to hundreds of dB and exclude all valid partials. These
changes are isolated in the external `samples/folk-work/fit-folk.ts`, with cached
analysis next to it; the shared analyzer is untouched during the parallel work.
The final loop filters are passive at every frequency, including Nyquist, so a
long hold cannot accumulate an ultrasonic oscillation from a noisy decay fit.
The lowest two harp registers additionally follow the measured fundamental
regressions (T60 49.11 s at E1 and 43.07 s at G1); the broad fit alone overvalues
the louder upper partials and leaves an implausibly persistent fundamental.

`bun tools/analyze/folk.ts <instrument>` refines decay and four broad response
bands, worst registers first, keeping changes only when the complete corpus
improves. `--residual` instead corrects third-octave attack power with a measured
line search, stopping when the mean improvement is under 0.01 dB. Fitted data is
evaluation on the fitting corpus, not a held-out generalization score. After the
passive-loop correction, a line search adds 4 dB above 1.6 kHz at the banjo
G4 register; this further improves envelope distance and preserves the tested
attack-brightness contrast with ukulele.

- [Concert Harp](https://freepats.zenvoid.org/OrchestralStrings/harp.html):
  "Published under the terms of the Creative Commons CC0 1.0 public domain dedication."
  Only the audio is used; the differently licensed photograph is not downloaded.
- [SX six-string banjo](https://github.com/sfzinstruments/ganjo): "CC0-1.0 license";
  the instrument's `LICENSE.md` says "CC0 1.0 Universal".
- [Flight Fireball ukulele](https://freepats.zenvoid.org/GuitarFamily/ukulele.html):
  "Published under the terms of the Creative Commons CC0 1.0 public domain dedication."

No new UI parameter names are introduced. `decay` is now a multiplier with default
1, and `pluckPosition` 0 means the measured pluck. The mandolin also exposes the
existing `pluckPosition` and `level` controls. Arbitrary `body` and `resonance`
controls are removed in favor of the per-instrument responses.

## Mandolin recording fit

The approved reference is the HQ MP3 preview of Taku19810729's
[mandolin-CDEFGABC.wav](https://freesound.org/people/Taku19810729/sounds/255837/).
The individual item page, checked 2026-10-24, quotes "Creative Commons 0" and
links the CC0 1.0 deed. Audio, licence snapshots and `SOURCE.txt` remain in
`samples/free/mandolin/`, outside the repository. Only its first 4.65 seconds are
used, with one fixed gain for the quiet scale and a 60 Hz highpass. Each cut starts
5 ms before the strong pick burst: movement before E4 otherwise triggers the
silence-based splitter about 170 ms too soon. No denoising, pitch shifting or
extra recordings are used. The eight notes span C4–C5; the analysis convention
labels their single, unreported dynamic as `mf` rather than claiming a recorded
mezzo-forte layer. The recording's estimated pitch is 16–30 cents sharp; the
synth remains in equal temperament.

Fitting preserves the paired passive string loops and the existing detuning and
tremolo controls. Inverse-filtered third-octave excitation spectra are refined
against each note, worst notes first, then the body's seven band envelopes are
fitted on an eight-point time grid. The reconstructed minimum-phase pick/body
response lasts 120 ms. A single recording layer is copied across the model's
velocity slots; velocity controls loudness and brightness retains a procedural
spectral tilt rather than claiming measured dynamic layers.
`decay` scales both fundamental and treble losses as well as the body time grid.
For fast tremolo, each excitation fits within a quarter of the picking interval,
and the previous stroke damps as the next pick approaches. The unmeasured G3/G6
loop-loss endpoints retain the earlier procedural choices informed by Quintavalla,
Gabrielli and Canevari (2022), https://doi.org/10.1163/27723194-bja10001, and Cohen
and Rossing (2003), https://doi.org/10.1250/ast.24.1; these losses are not recording
measurements.

Preparation and fitting scripts remain outside the repository in
`samples/mandolin-work/`: `prepare.ts`, `fit-init.ts`, `refine.ts`,
`envelopes.ts`, `envelope-final.ts` and `envelope-polish.ts`. The initial commuted
fit uses the eight observed pitches, passive loop filters, constrained FFT peak
interpolation and 80 ms decay fits for these short notes. Refinement minimizes
the existing loudness-weighted log-mel score; a final 0.1 dB envelope-gain pass
improves the corpus mean by only 0.0045 dB, so refinement stops. The scripts fit
the eight measured loop rows; unmeasured endpoint rows are restored afterward.
This is fitting-corpus evaluation.
The unmeasured bass, treble, dynamics, and long holds are extrapolations.

The before score and previous demos use the owner's frozen HEAD export at
`samples/head-export/9683441320/packages/music-core`, on the same final corpus.
The listening config is external `b-plan/instruments/demos/mandolin.json`; output
is `music-library/instrument-demos-v2/plucked/mandolin-*.mp3`. Preload that export's
`src/synth/data-disk.ts` with `loadDataFromDisk()` before running the shared demo
script, so previous renders load their own model, not the fitted one.
The default demo target of 0.1 RMS clips the fitted D4 pick transient (its raw
level-matched peak is 1.82). The delivered three single-note sequences therefore
all use 0.045 RMS, including real and previous, through the external copy
`samples/mandolin-work/demos-unclipped.ts`; no reference-specific compression or
limiting is applied. Phrase pairs keep the standard 0.1 RMS and remain below full
scale. The shared demo script in the repository is unchanged.

On the same eight final cuts, envelope/MFCC distance improves from 9.41 dB / 39.93
to 5.85 dB / 24.05. The largest remaining envelope error is G4 (7.05 dB), followed
by B4 (6.71 dB) and F4 (6.67 dB). The quiet preview's variable noise, other strings'
ringing and room contribution are not fully reconstructed by the paired waveguide.
These scores do not establish a natural velocity response or realism outside C4–C5.

No new UI parameter names are introduced.
