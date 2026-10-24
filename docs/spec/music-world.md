<!-- SPDX-License-Identifier: Apache-2.0 -->

# World plucked strings

Companion to `music.md`, Realism. The `world.ts` voices use commuted string loops
and instrument-specific body spectra. Charango is fitted to CC0 recordings; oud
and kora currently use published acoustics with explicitly assumed parameters. The oud
and charango use independently tuned paired courses; the kora adds a controllable
bridge rattle. No recorded waveform or phase data is included in a model.

Reference recordings and their item-level licence quotations stay outside the
repository in `samples/free/{oud,kora,charango}/SOURCE.txt`. Corpus cuts retain
their source URL and original time offsets. High-quality MP3 previews and notes
cut from phrases must be identified as such; overlapping notes cannot substantiate
claims about isolated-string decay. Scores on fitted notes are training errors,
not independent validation of the instrument's full range or dynamics.

The Freesound item pages for hammondman's oud notes (172682, 172683, 172684) and
nome_diva's Kora.wav (585284, with Ronan Mallejac) declare "Creative Commons 0".
Their audio downloads returned HTTP 403 during this work, so they are candidates,
not the sources of the shipped oud or kora models. No real/ours score is reported
for either approximation. No recordings from other licences are substituted.

The oud approximation follows the broad radiation regions described by
[Emir Degirmenli, idil 104 (2023), 525-534](https://doi.org/10.7816/idil-12-104-08):
120 Hz, 180-220 Hz and 700 Hz. Resonance widths, gains and decay are assumptions.
For kora, [Grinnell's instrument collection](https://omeka-s.grinnell.edu/s/MusicalInstruments/item/632)
documents the skin soundtable and calabash; its absolute modal frequencies and
losses here are assumptions. The string-driven nonlinear component is informed by
[J. Woodhouse, The acoustics of a plucked harp string (2022)](https://doi.org/10.1016/j.jsv.2021.116669),
which studies a harp, not a kora. Neither model is a recording-validated replacement.
`bun tools/analyze/world.ts --acoustics` regenerates these assumptions.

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

Whole-corpus scores (envelope dB / MFCC; three fitted notes, not held-out data):

| Preset     | Previous     | Current      | Model bytes | Warm render ms per note-second |
| ---------- | ------------ | ------------ | ----------- | ------------------------------ |
| `oud`      | unmeasured   | unmeasured   | 2,374       | 11.0                           |
| `kora`     | unmeasured   | unmeasured   | 2,284       | 17.1                           |
| `charango` | 6.11 / 26.42 | 4.53 / 16.14 | 2,251       | 10.8                           |

Render costs are best of five warm repeated notes in Node, pinned to CPU 0 on a
heavily loaded machine. Initial response construction and JIT startup are much
slower; the cache retains only each model's most recent excitation, not rendered
notes. This is a remaining performance limitation for changing pitches. The worst
charango envelope score is MIDI 64 at 4.71 dB; the worst MFCC score is MIDI 69 at
19.57. No subjective listening approval or full-range realism claim is implied.

Models live in `packages/music-core/models/body-world-<preset>.json`, at most
50,000 bytes each, and load through `Voice.data` and `dataOf`. Existing controls
remain live; no new parameter labels are required. Rendering must remain
deterministic and fit the existing 30 ms per note-second family budget.

Acceptance tests in `tests/instruments/world.test.ts`:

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
The oud and kora entries have no reference corpus and therefore no `real` clip.
