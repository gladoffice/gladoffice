<!-- SPDX-License-Identifier: Apache-2.0 -->

# Reed winds realism

The `WINDS` family (`clarinet`, `saxophone`, `harmonica`) uses the sustained
spectral engine described in [Music: Realism](music/synthesizer.md#realism). Each preset loads
its own model on demand. Only partial and noise envelopes, tuning and modulation
parameters ship; no recorded audio ships. Each instrument's total model data is
at most 50,000 bytes. Randomness comes from the note event's seeded generator.

Clarinet and alto saxophone use the University of Iowa MIS references. Saxophone
is measured against both vibrato and non-vibrato takes, including the pp layer.
Harmonica uses the VCSL Hohner Special 20 C recordings. Source pages, download
URLs, authors, quoted licences and dates stay with the external reference corpus.

| Preset      | Reference                                                          | Analysed notes |     Model bytes |
| ----------- | ------------------------------------------------------------------ | -------------: | --------------: |
| `clarinet`  | Iowa MIS, Christine Bellomy, Buffet R13 Bb clarinet                |             47 |          29,873 |
| `saxophone` | Iowa MIS, Michael Giles, alto saxophone, vibrato and straight tone |        31 + 31 | 23,325 + 23,636 |
| `harmonica` | VCSL, Versilian Studios LLC, Hohner Special 20 C                   |             19 |          17,428 |

Iowa's [MIS licence](https://theremin.music.uiowa.edu/MIS.html) says the recordings
"may be downloaded and used for any projects, without restrictions". VCSL's
[licence](https://github.com/sgossner/VCSL/blob/master/LICENSE) is "CC0 1.0 Universal";
its README states, "This collection is under a Creative Commons 0 license."
The VCSL Soft and Normal takes map to velocities 0.3 and 1; intermediate dynamics
are interpolated. The original WAVs remain outside the repository in
`samples/free/harmonica-vcsl`, with `SOURCE.txt` covering every file.

Brightness shifts the analysed dynamic layers. Vibrato controls procedural pitch
modulation. Release controls the end of a played note. Harmonica tone controls
hand cupping. Obsolete controls for the earlier handmade reed spectra are removed.
For saxophone, `vibrato: 0` selects the independently analysed straight-tone model;
positive values select the vibrato model and scale its procedural pitch modulation.
Defaults are `brightness: 0.5`, `release: 0.2 s`, and `vibrato: 0` for clarinet and
harmonica or `1` for saxophone. Harmonica's open-hand `tone` defaults to `1`.

The family reuses the spectral format, pitch/dynamic blending and full-band residual
noise engine. `winds-render.ts` converts harmonic envelopes to synthesized cycles
at their time knots, crossfades them, and adds delayed procedural vibrato. Reeds use
harmonic frequencies and a fixed reed phase. A maximum of 16 computed table sets per
loaded model are cached; inserting another reclaims the least recently used set.
These tables are generated at runtime and contain no recorded audio. Interpolated
notes use a common gain estimated from the first 500 ms of modelled power before
caller-side velocity scaling. That gain is independent of note duration, so short
notes preserve the level of a held note's attack.

The family analyser repairs already-trimmed attacks that the general onset detector
mistakes for later breaths (clarinet pp MIDI 62, 68 and 71; saxophone and harmonica
also contain such takes). It adds a 15 ms silent lead-in for these analyses. The
saxophone pair retains harmonics within 52 dB of each note's peak and thins early
attack/release knots to stay below the combined data budget. Regeneration:

```sh
bun tools/analyze/winds.ts clarinet models/winds-clarinet.bin
bun tools/analyze/winds.ts saxophone models/winds-saxophone.bin --floor 52 --compact
bun tools/analyze/winds.ts saxophone-novib models/winds-saxophone-novib.bin --floor 52 --compact
bun tools/analyze/winds.ts harmonica-vcsl models/winds-harmonica.bin
```

These models capture isolated sustained notes. They do not reproduce breath-shaped
phrasing, legato transitions or harmonica bends. Saxophone MIDI 44–48 and 80–81
extrapolate beyond the sampled 49–79 range. Harmonica has sparse C/E/G pitch anchors
and two dynamics; other notes interpolate between them.

Acceptance in `tests/instruments/winds.test.ts`:

- `clarinet loads compact spectral data and renders deterministically`
- `saxophone loads compact spectral data and renders deterministically`
- `harmonica loads compact spectral data and renders deterministically`
- `clarinet low register has a stronger third harmonic than second harmonic`
- `clarinet upper register has a greater share of even harmonics`
- `saxophone is brighter at velocity 1 than at velocity 0.3`
- `harmonica hand cupping darkens the tone`
- `wind vibrato changes a held note without changing its attack`
- `wind release shortens the sounding tail`
- `short wind notes preserve the held note attack level`

The shared family checks retain their 30 ms per note-second render budget, tuning,
sustain, signal level and click checks. Real-versus-synthesized scores are computed
over complete reference corpora. Listening comparisons include real, previous and
current voices at matching pitch, dynamics and loudness, plus rendered phrases.
