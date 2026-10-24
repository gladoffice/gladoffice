<!-- SPDX-License-Identifier: Apache-2.0 -->

# Measured folk strings

The `FOLK` voices in `packages/music-core/src/synth/instruments/folk.ts` use
commuted waveguides. Harp, banjo and ukulele are fitted to their own recordings;
mandolin follows published acoustics. Only parameter tables ship, loaded through
`Voice.data`; no recorded waveform is included. Each model
must stay below 50 KB. The author is `GPT 6 Astra xhigh`.

The string loop follows measured decay rates. Its excitation reconstructs a
minimum-phase response from the measured spectrum of the pluck and body, including
the banjo's membrane. The mandolin keeps its paired strings, detuning and repeated
tremolo picking until release. Brightness, decay, release and plucking position
remain editable; decay scales the measured decay rather than specifying seconds.

The mandolin has no usable recording: the CC0 scale by Taku19810729 at
https://freesound.org/people/Taku19810729/sounds/255837/ could not be downloaded
(HTTP 403). Its air mode near 200 Hz, board mode in 450–700 Hz and rolloff
above 2.5 kHz follow Quintavalla, Gabrielli and Canevari (2022),
https://doi.org/10.1163/27723194-bja10001, and Cohen and Rossing (2003),
https://doi.org/10.1250/ast.24.1. Gains, widths and decay are synthesis choices;
no measured realism score is claimed.

Recording references are CC0: FreePats Concert Harp (K. Smith / Versilian Studios),
itsclipping's SX six-string banjo, and FreePats Flight Fireball tenor ukulele
(Mateusz Dąbrowski). Reference recordings and their quoted licences stay outside
the repository in `samples/free/<instrument>/SOURCE.txt`. The banjo reference is
a six-string instrument, so it does not establish five-string bluegrass technique.

Acceptance in `packages/music-core/tests/instruments/folk.test.ts`:

- `harp decodes its body model and renders deterministically`
- `banjo decodes its body model and renders deterministically`
- `mandolin decodes its body model and renders deterministically`
- `ukulele decodes its body model and renders deterministically`
- `mandolin tremolo re-attacks the note within 0.15 seconds`
- `mandolin tremolo keeps picking while held and stops on release`
- `banjo decays faster than harp`
- `harp bass strings ring longer than its treble strings`
- `banjo has a brighter attack than the nylon ukulele`
- `banjo upper strings keep decaying during a long hold`
- `folk strings stay in tune between the range checkpoints`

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
