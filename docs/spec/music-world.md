<!-- SPDX-License-Identifier: Apache-2.0 -->

# World plucked strings

Companion to `music.md`, Realism. The `world.ts` voices use commuted string loops
and instrument-specific body spectra. All three voices are fitted to CC0 recordings,
with limited pitch coverage. The oud
and charango use independently tuned paired courses; the kora adds a controllable
bridge rattle. No recorded waveform or phase data is included in a model.

Reference recordings and their item-level licence quotations stay outside the
repository in `samples/free/{oud,kora,charango}/SOURCE.txt`. Corpus cuts retain
their source URL and original time offsets. High-quality MP3 previews and notes
cut from phrases must be identified as such; overlapping notes cannot substantiate
claims about isolated-string decay. Scores on fitted notes are training errors,
not independent validation of the instrument's full range or dynamics.

Oud uses hammondman's Freesound G2, A2 and C3 notes (172682, 172683,
172684); kora uses nome_diva's Kora.wav (585284, with Ronan Mallejac,
NagraVI + QTC50). Each individual item page declares "Creative Commons 0".
The owner-approved HQ MP3 previews were downloaded on 2026-10-24. Oud is
measured only at MIDI 43, 45 and 48; clean kora plucks are selected from the
100-second performance: seven notes at MIDI 45, 55, 57, 69, 71, 73 and 77
(A2-F5). The B4 cut at 0.655-0.980 s preserves its fundamental more clearly
than the later second-harmonic-dominated pluck. No dynamic layers are available: mf is the observed
layer, and velocity changes use a procedural spectral tilt.

The commuted string loop fits decay and frequency-dependent loss. Its
minimum-phase excitation fits 26 coarse body/pluck spectral levels per pitch,
and a ten-point amplitude correction follows the measured attack and double decay, without
recorded waveforms or phases. Oud keeps paired courses and extrapolates above
C3 using the warm broad radiation regions in
[Emir Degirmenli, idil 104 (2023), 525-534](https://doi.org/10.7816/idil-12-104-08):
120 Hz, 180-220 Hz and 700 Hz. Extrapolated pitches are not recording-validated.
Kora keeps its controllable string-driven bridge rattle, informed by
[J. Woodhouse, The acoustics of a plucked harp string (2022)](https://doi.org/10.1016/j.jsv.2021.116669).
This is a signal approximation of harp nonlinearity, not a measured kora
collision model. The model must identify its measured pitches and provenance.

Charango uses [Bmangelo's Charango_improv.wav](https://freesound.org/people/Bmangelo/sounds/466485/),
whose item page declares "Creative Commons 0". Three brief notes at MIDI 64, 69 and
72 are cut from its HQ MP3 preview. Decay beyond the short excerpts is not measured.
`bun tools/analyze/world.ts charango` fits those corpus cuts. The model contains
26 excitation levels per note and a three-parameter string loop, with no recorded
waveforms or phases. Only mf is observed; other dynamics are a procedural tilt.

The charango defaults use `detune` 1 cent and `stroke` 0 s. Searching 1, 3, 5 and
8 cents with 0, 1 and 3 ms course offsets chose these settings. A finer detuning
search did not improve envelope distance. Changes in brightness or the shortest
note's decay changed corpus error by less than 0.01 dB or traded envelope distance
against MFCC distance; the measured model is retained. A 20 ms body response trial
measured 4.54 dB / 16.15, so the closer 90 ms response is retained.

Whole-corpus scores (envelope dB / MFCC; fitted notes, not held-out data):

| Preset     | Previous      | Current      | Model bytes | Warm render ms per note-second |
| ---------- | ------------- | ------------ | ----------- | ------------------------------ |
| `oud`      | 5.89 / 29.56  | 2.15 / 9.32  | 4,121       | 8.3                            |
| `kora`     | 12.85 / 55.92 | 6.55 / 23.32 | 5,242       | 20.8                           |
| `charango` | 6.11 / 26.42  | 4.53 / 16.14 | 2,251       | 10.8                           |

Oud/kora render costs are best of five warm repeated one-second notes in Node,
measured at low/middle/high pitches on the loaded host. The table gives the middle:
oud 19.4/8.3/9.8 and kora 16.1/20.8/13.4 ms per note-second. Every value is below
the family's 30 ms budget. Initial response construction and changing pitches cost
more; the cache keeps only the last excitation per model. The unchanged charango
number above was measured earlier, pinned to CPU 0.

For oud, the largest remaining fitting error is A2 (2.49 dB / 10.89); C3 and
G2 are 2.28 / 9.76 and 1.67 / 7.30. Only three low notes and one observed dynamic
are available; fretless slides and performance articulation are not measured.
The anchors at MIDI 60 and 76 blend toward broad published radiation regions with
assumed widths/gains and shorter string decay. They are acoustic extrapolations.
The default `decay` is now 3.5 s so the A2 reference tail is not cut early, and
`detune` is 1 cent: a 0/0.5/1/1.5/2/3-cent sweep favoured 1 over equal unison.

Kora's worst note remains G3 (MIDI 55), 8.67 dB / 23.23. The solo includes low
room/handling noise, adjacent string tails, non-standard tuning and abrupt damping;
the short clean excerpts cannot identify long isolated-string decay. Loop/envelope
polishing changed this worst error by less than 0.03 dB. Bridge `buzz` defaults to
0.06 after comparing 0/0.03/0.06/0.12/0.2: it keeps nearly the lowest envelope error
with lower MFCC error than 0.12. MP3 pre-echo and room content are not synthesized.
No subjective listening approval or full-range realism claim is implied.

Charango remains unchanged: worst envelope MIDI 64 at 4.71 dB, worst MFCC MIDI 69
at 19.57. Four renders (MIDI 64, 69, 76, 88) stay bit-identical to HEAD.

`bun tools/analyze/world.ts <oud|kora>` performs the coarse inverse-filter fit;
`bun tools/analyze/world-plucks.ts <oud|kora>` refines it against the actual paired
courses or buzzing string. `--polish` keeps the current envelope and makes smaller
loop, envelope and band adjustments; `--notes=55,69` limits it to selected pitches.

Models live in `packages/music-core/models/body-world-<preset>.json`, at most
50,000 bytes each, and load through `Voice.data` and `dataOf`. Existing controls
remain live; no new parameter labels are required. Rendering must remain
deterministic and fit the existing 30 ms per note-second family budget.

Acceptance tests in `tests/instruments/world.test.ts`:

- `oud fitted CC0 registers drive deterministic audible notes`
- `kora fitted CC0 registers drive deterministic audible notes`
- `oud decodes its body model and renders deterministic notes`
- `kora decodes its body model and renders deterministic notes`
- `charango decodes its body model and renders deterministic notes`
- `oud is darker than charango at the same pitch`
- `kora buzz adds upper harmonics to the plucked attack`
- `charango detuned courses create beating in the ringing note`
- `world strings stop on release and bound even a very long held note`
- `world default tuning and levels are measured across the full playable ranges`

Owner comparisons use `scripts/realism-demos.ts`: real, current and previous notes
at matched loudness plus current and previous phrases. The demo index identifies
the limited reference corpus rather than claiming general perceptual equivalence.
Oud and kora comparisons use the HEAD export as `previous`, with the same selected
reference notes and matched loudness. Separate phrases demonstrate interpolation.
