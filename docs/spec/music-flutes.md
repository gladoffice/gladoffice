<!-- SPDX-License-Identifier: Apache-2.0 -->

# Flute family realism

The `FLUTES` presets keep their pitch ranges, breath and vibrato controls. Concert
flute uses the sustained spectral engine with analysed Iowa flute harmonics and
noise envelopes. Other flutes use isolated CC0 recordings when available; a
preset without an eligible, usable recording explicitly cites published acoustics
and has no claimed recording score. No recorded waveform ships.

Data is fetched on demand through `Voice.data` and `modelOf`, never imported into
JavaScript. Each instrument's total parameter data stays below 50 KiB. Random
phases, breath and vibrato depend only on the note's seeded random generator.
Attack and release controls set the audible envelope; breath changes the measured
noise residual; vibrato depth and rate retain cents and Hz units. Existing chiff,
membrane buzz and vibrato delay controls remain available. The `embouchure` parameter needs the UI label "Embouchure".

Reference recordings, licence quotations and downloads live outside the repository
in `samples/iowa/flute/` and `samples/free/<instrument>/SOURCE.txt`. Listening demos
contain real, current and previous synthesis at matched pitches and loudness. The
objective score is the existing three-second log-mel / MFCC corpus distance; it
measures fit to the analysed recordings, not independent generalisation.

Acceptance tests in `tests/instruments/flutes.test.ts`:

- `flute decodes its fitted data and renders deterministically`
- `breath raises the noise floor between harmonics`
- `flute chiff adds air to the onset without changing the held tone`
- `flute vibrato enters after the attack and varies the sustained pitch`
- `attack and release controls change the sounding envelope`
- `flutes retain headroom at parameter limits across their range`

The family keeps its existing 30 ms per note-second rendering budget at 44.1 kHz.

- `dizi keeps its acoustic voicing deterministic under pitch and breath changes`
- `shakuhachi keeps its acoustic voicing deterministic under pitch and breath changes`
- `quena keeps its acoustic voicing deterministic under pitch and breath changes`
- `ney keeps its acoustic voicing deterministic under pitch and breath changes`

Reference scope:

| Preset       | Source and limits                                                                                                                                                                                                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flute`      | University of Iowa MIS, Sonja Feig. Permission: "may be downloaded and used for any projects, without restrictions". Both vibrato and non-vibrato corpora are evaluated.                                                                                                                                       |
| `dizi`       | Chen-Gia Tsai, JASA 131 (2012), doi:10.1121/1.4708325, and Tsai, Wolfe and Smith, SMAC 2003: odd membrane harmonics and a 4–7 kHz spectral emphasis. Numerical amplitudes are voicing choices. The Freesound candidates had unclear original provenance or conflicting attribution requests and were not used. |
| `shakuhachi` | Castellengo (1993), flute timbre, and Wolfe and Smith, ASA 2000: delayed harmonic buildup, high-frequency air and open-bore/face radiation. Numerical amplitudes are voicing choices. Freesound synthtodd #588270 explicitly says "Creative Commons 0", but public retrieval returned HTTP 403.                |
| `quena`      | Diaz and Mendes, DAFx 2015, _Analysis/Synthesis of the Andean Quena via Harmonic Band Wavelet Transform_: pitched modes plus stochastic residual. Numerical amplitudes are voicing choices. Freesound MarleneAyni #569392 explicitly says "Creative Commons 0", but public retrieval returned HTTP 403.        |
| `ney`        | Benetos and Holzapfel, JASA 138 (2015), doi:10.1121/1.4930187, section III A: open air column and substantial noise. Numerical amplitudes are voicing choices. The isolated-note packs found were CC-BY or NC; eligible loops did not establish a usable isolated-note reference.                              |

Primary publications:

- <https://scholars.lib.ntu.edu.tw/entities/publication/3ce026f4-6100-4057-9841-761e48325a1c>
- <https://www.speech.kth.se/smac03/abs05_link.html>
- <https://phys.unsw.edu.au/jw/ASA.html>
- <https://dafx.de/paper-archive/2015/DAFx-15_submission_74_v3.pdf>
- <https://doi.org/10.1121/1.4930187>

The four literature-based presets have no recording-based before/after score.
Their demos compare current and previous synthesis without a clip labelled real.
Their timbres remain approximations pending usable eligible reference recordings.

The concert flute also exposes `embouchure` (0–1, default 1): 0 selects the
focused tone of Iowa's non-vibrato session; 1 selects the projecting tone of its
vibrato session. Intermediate values blend spectral powers. This is independent
of procedural vibrato depth: either recorded tone colour can play without vibrato.
Both parameter models together must stay below 50 KiB. The additional acceptance
test is `flute embouchure selects the two measured tone colours`.

Rebuild the two shipped models from the existing reference corpora:

```sh
bun tools/analyze/analyze.ts flute --kind sustained --out models/flute.bin
bun tools/analyze/analyze.ts flute-novib --kind sustained --out models/flute-straight.bin
```

The renderer reuses the spectral model decoder, pitch/dynamic blending and shaped
noise engine. Its harmonic envelopes become short synthetic periods, interpolated
between envelope points. Breath uses half-rate spectral noise with interpolation
response compensation; all temporary periods are computed from harmonic amplitudes.
No measured audio or excitation waveform is stored in either model.

The additional `chiff` jet burst defaults to 0 because the measured onset already
contains its breath transient; raising it adds a separately controlled attack burst.

The literature-based shakuhachi and quena use half-rate internal synthesis and
interpolation back to the host rate; harmonic generation excludes their internal
Nyquist limit. Dizi retains the host rate for its brighter membrane spectrum.
