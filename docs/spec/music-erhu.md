<!-- SPDX-License-Identifier: Apache-2.0 -->

# Erhu spectral resynthesis

The erhu alone in `BOWED` uses analysed harmonic and residual-noise envelopes from
Freesound CC0 references: Hybridkin #748144, irzirgpznj #477169 and tarane468
#569838–#569841. Each item page states "Creative Commons 0"; page/file URLs,
authors, dates and the existing provenance caveat stay in the external `SOURCE.txt`.
Only synthesis parameters ship, loaded on demand, below 50 KiB per instrument.
The other bowed voices and the piano keep their existing samples exactly.

Pitch interpolation evaluates each source spectrum at the target harmonic's absolute
frequency before blending pitch/dynamic corners. This retains the skin resonator's
fixed-frequency peaks instead of transposing them with harmonic numbers. Exact
analysed pitches retain their measured partial levels. Dynamics are estimated spectral
tilts around the measured mf layer; no independent pp/ff recordings are available.

`glide` is a duration in seconds. Consecutive monophonic notes whose held durations
touch or overlap slide in log frequency from the preceding MIDI pitch. The first
note, notes after rests and chords have no previous pitch. Context is computed before
bar segmentation, included in render/cache keys, and passed explicitly to the voice;
there is no mutable last-note state. `glide: 0` disables portamento. Vibrato depth,
rate, delay and ramp follow the measured references. Existing erhu control names
remain, with `glide` changing from cents to seconds.

Acceptance tests in `tests/instruments/bowed.test.ts`:

- erhu model data decodes and renders deterministically
- erhu legato slides from the preceding pitch in either direction
- erhu isolated notes and zero glide start at their target pitch
- erhu interpolation keeps a fixed skin resonance between analysed pitches
- erhu score carries legato context across bars and invalidates the next bar
- erhu score clears legato context after rests and chords
- erhu score partial and incremental renders match a fresh render

## Reference measurements and result

The original eight-entry corpus contained six multi-pitch phrase cuts. For example,
the D4 cut also played B3, E4, F-sharp4 and A4. The original corpus remains outside
the repository in `samples/erhu-analysis/original-corpus/`; the original recordings,
`cuts/`, `split/` and the complete licence records remain intact.
`tools/analyze/erhu-corpus.ts` rebuilds eight actual single-note excerpts at 50 Hz
highpass. The source labels D3 and E4 in the tarane468 files sound an octave higher;
the index records their measured sounding pitches D4 and E5.

Ten-millisecond YIN tracks of the two complete phrases were screened for periodicity
above 0.85, level within 25 dB of the phrase peak and plateaus lasting at least 120 ms.
Seven clear connected transitions passed the conservative screen. Five had a gradual
10–90 percent pitch transition lasting 40–110 ms; two changed within 20 ms or less.
This is a small selected set, not a rate estimated over all phrase notes. The gradual
transitions' median was 40 ms and their midpoint fell at 18–75 percent of the transition
(median 25 percent). The preset uses a smooth log-pitch curve with zero endpoint slope,
90 ms total duration (about 55 ms for its 10–90 percent span); it smooths expressive
asymmetry rather than replaying individual tracks. Every connected note slides when
`glide` is nonzero; `glide: 0` provides direct changes.

The four isolated reference files carry roughly 3.8–5 Hz vibrato, typically ±25–40 cents
once developed. Fits in 600 ms detrended windows rise from approximately ±9–15 cents
near the start to ±25–35 cents around one second. Defaults: `vibratoDepth` 32 cents,
`vibratoRate` 4.4 Hz, `vibratoDelay` 0.22 s, with a fixed 0.95 s growth ramp. The
small random changes use only the event RNG. Connected notes use an 8 ms maximum
extra fade-in, allowing the bow to continue through the pitch slide.

Build the parameter model with `bun tools/analyze/erhu.ts`, then refine with
`bun tools/analyze/spectral-erhu-fit.ts`. Two iterations of conservative log-mel envelope
correction improve the mean slightly; the next iteration stops improving and is
rejected. `models/erhu.bin` is 5,973 bytes and contains only partial/noise envelopes and
release/dynamic metadata. Only mf is directly measured; pp/ff use estimated pressure
tilts. The measured range is MIDI 62–76; MIDI 55–91 extrapolates the fixed-frequency
spectrum. The sparsely sampled body peaks are an envelope approximation, not a measured
continuous membrane transfer function.

Scores (envelope dB / MFCC; lower is closer):

| Same references for both voices                             | Before this change | After        |
| ----------------------------------------------------------- | ------------------ | ------------ |
| Original eight cuts, six containing multiple pitches        | 7.27 / 22.09       | 7.10 / 21.00 |
| Corrected eight single notes                                | 5.33 / 19.72       | 3.80 / 12.16 |
| Corrected notes, older `prev-synth` used in listening demos | 8.02 / 31.49       | 3.80 / 12.16 |

The weakest corrected reference is F-sharp4 (about 5.2 dB / 12.4); its cut is short and
its pitch is above equal temperament. C5 (4.9 / 14.9) and the short A4 (4.5 / 13.5) also
remain less close than the long isolated notes. The metric still slightly prefers
less vibrato, but the measured expressive default is retained. No recordings ship.

The external config is `b-plan/instruments/demos/erhu.json`; outputs are the real,
ours, previous, phrase and previous phrase MP3s under
`music-library/instrument-demos-v2/bowed/`, with a refreshed index. The original
phrase-sized corpus is archived; the delivered real/ours notes share the corrected
single-note corpus and matched RMS. Parameter names are unchanged; `glide` now has
seconds as its unit and retains the existing "Glide" UI label.

The held-table resolution is 32 samples per power-weighted harmonic for the erhu only;
all other voices retain 48. On the shared host, best-of-five isolated renders at MIDI
55, 62, 69, 73, 76 and 91 took 12–21 ms per note-second, and the corresponding
five-semitone descending glides took 15–33 ms per note-second (family budget 40).
Ninety piano/string renders before and after the additive engine changes matched
bit-for-bit. Relevant suites pass cumulatively: 50 bowed, 74 spectral, five synth tests.
