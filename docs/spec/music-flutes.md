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

Reference scope:

| Preset       | Source and limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flute`      | University of Iowa MIS, Sonja Feig. Permission: "may be downloaded and used for any projects, without restrictions". Both vibrato and non-vibrato corpora are evaluated.                                                                                                                                                                                                                                                                                                                                                                                  |
| `dizi`       | Hypnotriod, Freesound [384940](https://freesound.org/people/Hypnotriod/sounds/384940/), [384944](https://freesound.org/people/Hypnotriod/sounds/384944/), [384941](https://freesound.org/people/Hypnotriod/sounds/384941/), [384954](https://freesound.org/people/Hypnotriod/sounds/384954/), [384961](https://freesound.org/people/Hypnotriod/sounds/384961/). Every own item page quotes "Creative Commons 0". Five natural labels, MIDI 67–86 (G4–D6), one observed dynamic. Filename octaves are one high; per-note pitch processing is undocumented. |
| `shakuhachi` | --DeletedUser--, uploaded by SVGguru, [Commons A4 tone](https://commons.wikimedia.org/wiki/File:Shakuhachi-flute-440Hz.ogg): "This file is made available under the Creative Commons CC0 1.0 Universal Public Domain Dedication." Only one measured pitch, MIDI 69. [synthtodd #588270](https://freesound.org/people/synthtodd/sounds/588270/) quotes "Creative Commons 0"; the room contains hanging gongs, so its pitch motion informs expression but its harmonics do not enter the timbre model.                                                      |
| `quena`      | MarleneAyni, [Freesound #569392](https://freesound.org/people/MarleneAyni/sounds/569392/): "Creative Commons 0". Unprocessed reed quena, Zoom H4N. Fifteen detached G-scale notes, MIDI 67–91 (G4–G6), one observed dynamic. The two notes above the preset's existing upper limit remain useful for fitting and corpus evaluation; the playable range stays 55–88.                                                                                                                                                                                       |
| `ney`        | avnonsen, [Freesound #440817](https://freesound.org/people/avnonsen/sounds/440817/): "Creative Commons 0". Seven stable single-note cuts, MIDI 57, 59, 60, 61, 65, 69, 78 (A3–F#5), with small bends/microtonal intonation, from a home-recorded solo phrase. Some cuts start at legato boundaries and have no isolated release.                                                                                                                                                                                                                          |

Primary publications:

- <https://scholars.lib.ntu.edu.tw/entities/publication/3ce026f4-6100-4057-9841-761e48325a1c>
- <https://www.speech.kth.se/smac03/abs05_link.html>
- <https://phys.unsw.edu.au/jw/ASA.html>
- <https://dafx.de/paper-archive/2015/DAFx-15_submission_74_v3.pdf>
- <https://doi.org/10.1121/1.4930187>

The four non-concert flutes use the owner-approved CC0 recordings listed in
`samples/free/_search/report.md` (2026-10-24). Dizi uses only Hypnotriod's five
natural-note files (MIDI 67, 71, 74, 79, 86; the filenames label an octave too high),
with no additional pitch-shifted corpus notes. Shakuhachi uses the Commons A4 tone
for timbre and synthtodd's phrase for expressive pitch motion, avoiding its gong
room as a timbre source. Quena uses the detached two-octave G scale; ney uses
stable single-note cuts of the solo phrase, not phrase-sized training notes.

Each has its own on-demand `models/flutes-<preset>.bin`, containing harmonic and
breath envelopes only. Existing parameter names and ranges remain available.
Brightness tilts the measured spectrum because these sources have only one
dynamic layer. Dizi buzz controls the measured membrane overtones; shakuhachi's
procedural pitch motion retains delayed vibrato and a gentle meri/kari onset.
Scores compare the same corpus against HEAD and the rewritten voice; these are
training-corpus fits, without claims about unrecorded pitches or dynamics.

Additional acceptance tests:

- `dizi decodes its fitted data and renders deterministically`
- `shakuhachi decodes its fitted data and renders deterministically`
- `quena decodes its fitted data and renders deterministically`
- `ney decodes its fitted data and renders deterministically`
- `shakuhachi pitch motion follows the depth and delay controls`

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

Rebuild the four additional corpora and models, using only the approved local files:

```sh
bun tools/analyze/flutes.ts corpus
bun tools/analyze/flutes.ts models
```

The fitter reuses `analyseNote`. Dizi and shakuhachi retain the original 18-point
peak fit because it measures closer for these stable notes; shakuhachi remeasures
the held residual along its tracked pitch. Quena and ney use a tracked harmonic
series, including slowly varying pitch that is not periodic vibrato, and a denser
25-point envelope grid for short articulations and breath changes. Analysis-only silent padding prevents the
general analyser's late-note background estimate from subtracting a sustained jet.
The models store neither that padding nor recorded phases or waveform samples.
A seven-value per-note search fits residual strength to the same corpus log-mel
objective, keeping the gain that measures closest. The search stores only the
resulting noise envelope levels.
At runtime, the existing spectral engine interpolates the nearest measured pitches;
brightness tilts their harmonic amplitudes around the existing default. Velocity
adds a small spectral tilt, without claiming recorded dynamic layers. Noise is the
measured residual, scaled by breath. Ney's denser harmonic model uses half-rate
noise with interpolation-response compensation to stay within the render budget;
its pitched spectrum remains at the host rate. The other three keep full-rate
noise because it measures closer and already meets the budget. The existing linear release controls the
pitched and noisy components together. The generated signal is normalised downward
only if necessary to preserve headroom at extreme parameters.

Three earlier theoretical assertions are replaced by recording-derived acceptance:
the approved shakuhachi A4 tone has less steady noise than Iowa flute; the ney
phrase has strong even harmonics; quena's register change is not a uniform doubling
of harmonic power. Hann-windowed noise and demodulated harmonic measurements from
these exact recordings now set the targets, rather than enforcing those assumptions.

- `shakuhachi retains the recorded sustained breath level`
- `ney follows the recorded even and odd harmonic balance`
- `quena follows the recorded harmonic balance in both registers`

All four sources have a single observed dynamic. The shakuhachi model's coverage
is particularly narrow: other pitches extrapolate A4, and breathier playing is
controlled procedurally. Ney's short cuts leave release and articulation uncertain.
Dizi's 19-semitone span and quena's higher scale notes still leave unrecorded areas
of their playable ranges. Same-corpus distances do not validate those areas.

Listening configuration: external `b-plan/instruments/demos/world-flutes.json`.
The comparison uses the owner's HEAD export at
`samples/head-export/9683441320/packages/music-core`, not the older pre-realism synth.
Outputs are the four `winds/<preset>-{real,ours,previous,phrase,phrase-previous}.mp3`
sets in `music-library/instrument-demos-v2` and their existing JSON index.
