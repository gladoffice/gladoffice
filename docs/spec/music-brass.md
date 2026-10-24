<!-- SPDX-License-Identifier: Apache-2.0 -->

# Brass realism

The `BRASS` family uses the shared spectral synthesizer and compact, on-demand models
derived from University of Iowa MIS recordings. No recorded waveform ships. Trumpet
uses vibrato and non-vibrato takes; French horn uses the horn recordings; brass section
combines independently phased, detuned, staggered trumpet and tenor-trombone players.
All rewritten voices credit `GPT 6.1 Sol xhigh`.

Fit pp, mf and ff separately and interpolate pitch and dynamics. Keep the existing
30 ms per rendered note-second family budget and approximately 50 KB of parameter data
per instrument. Reference recordings remain outside the repository with their licence
and provenance. Compare every corpus note with the previous preset using the common
log-mel envelope and MFCC metrics, and generate equal-loudness real/current/previous
listening examples and musical phrases.

Acceptance tests in `tests/instruments/brass.test.ts`:

- `trumpet decodes its fitted data and renders it deterministically`
- `frenchHorn decodes its fitted data and renders it deterministically`
- `brassSection decodes its fitted data and renders it deterministically`
- `trumpet is brighter at velocity 1 than at 0.3`
- `trumpet attack control stretches its measured onset`
- `frenchHorn is darker than trumpet`
- `brassSection spreads player attacks into a slower swell`

The family tests also cover tuning, sustain, silence after release, finite output,
parameter limits and CPU cost. A section is compared to both solo source corpora;
those distances measure its component timbre, not an authentic recorded ensemble.

## References and reproduction

The recordings are by Lawrence Fritts / University of Iowa Electronic Music Studios.
The [MIS licence](https://theremin.music.uiowa.edu/MIS.html) permits them to be
"downloaded and used for any projects, without restrictions". Item pages:
[Bb trumpet, Aren Van Houzen](https://theremin.music.uiowa.edu/MISBbtrumpet.html),
[French horn, Jessica Wiskus](https://theremin.music.uiowa.edu/MISFrenchhorn.html), and
[tenor trombone, performer unlisted](https://theremin.music.uiowa.edu/MIStenortrombone.html).
Original download URLs and licence quotations are in each reference folder's
`SOURCE.txt`, outside the repository.

From `packages/music-core`, analyse the `trumpet`, `trumpet-novib`, `horn` and
`trombone` corpora with `bun tools/analyze/analyze.ts <corpus> --kind sustained --out
<scratch>/<name>.bin`, naming the results `brass-trumpet-vib`, `brass-trumpet`,
`brass-horn` and `brass-trombone`. `bun tools/analyze/brass.ts pack <scratch>`
encodes both trumpet techniques, horn and section-trombone data, pruning partials
below 50 dB relative to each note's strongest partial. The section's trombone anchors
are six semitones apart so its two models together remain below 50 KB.

`brass-spectral.ts` reuses the spectral engine's pitch/dynamic interpolation and FFT.
It compiles harmonic tables from the partial envelopes, crossfades their normalized
spectral shapes and interpolates their RMS in dB. Harmonics share the lip phase;
vibrato begins after 150 ms and grows over 350 ms. Noise tables use the measured band
envelopes with overlapping random offsets, so no recorded or repeating waveform is
loaded. The four most recent parameter combinations per model are cached; each new
entry beyond four replaces the oldest, and unloading a model releases its cache.
The render-budget test measures repeated notes after compilation, as the shared
family check specifies. First-time table compilation costs extra.

Below MIDI 54, horn uses the full shared spectral renderer: preserving its resolved
partial frequency deviations improves the low-register fit substantially over
forcing every partial onto a harmonic table. These low notes cost more CPU.

Trumpet `vibratoDepth: 0` selects the non-vibrato analysis; a positive depth selects
the vibrato analysis. All parameter identifiers already have UI labels. `bend` and
`cutoff` are removed. `attack`, `release`, `brightness`, `vibratoDepth`, `vibratoRate`,
`voices`, `spread` and `detune` remain; brightness now selects the measured dynamic
layers. The section uses only trombones below MIDI 52, both instruments through 70,
and trumpets above 70, avoiding transposing either source far beyond its recordings.

`bun tools/analyze/brass.ts ensemble` constructs the external `brass-section` corpus
from the common pitches of the two trumpet techniques and tenor trombone. It uses
40 Hz highpassed, equal-RMS recordings at -5/0/+5 cents and 0/9/18 ms offsets. It is
explicitly a virtual section of real isolated players. The source releases retain
their original lengths; this reference does not measure interaction between real
ensemble players, blend in a room, or coordinated phrasing.

`bun tools/analyze/brass.ts previous <preset> <corpus>` measures the preserved old
renderer with the current metric. This matters because the older checkout's score
tool predates the recording-hiss floor. The common `score.ts` measures the new voice.

## Fitted models and limits

| Preset         | Model files                                           | Total bytes | Corpus envelope dB / MFCC, previous → fitted                              |
| -------------- | ----------------------------------------------------- | ----------: | ------------------------------------------------------------------------- |
| `trumpet`      | `brass-trumpet.bin`, `brass-trumpet-vib.bin`          |      45,976 | vibrato: 6.92 / 35.8 → 2.22 / 10.2; non-vibrato: 7.11 / 36.0 → 2.06 / 9.4 |
| `frenchHorn`   | `brass-horn.bin`                                      |      22,936 | 4.44 / 22.8 → 1.94 / 8.9                                                  |
| `brassSection` | `brass-trumpet-vib.bin`, `brass-section-trombone.bin` |      41,542 | virtual section: 5.97 / 30.4 → 3.47 / 16.3                                |

Non-vibrato trumpet is scored with `vibratoDepth: 0`. Section against isolated
trumpet measures 5.70 / 29.7 → 3.20 / 15.3; against isolated trombone it measures
14.00 / 65.1 → 7.09 / 34.9. A mixed ensemble should not match either solo instrument.
These are fits on the analysis corpus, not tests against an unseen player or room.

The trumpet still differs most at pp MIDI 76 (4.67 dB) and ff MIDI 52 (4.11 dB).
Horn pp has no recorded anchors between MIDI 35 and 60 in this corpus; that region
is interpolated. The section does not model coordinated breathing, player interaction
or a room, and its ff MIDI 61 remains 5.10 dB from the assembled reference.

Defaults retain existing parameter labels: trumpet attack 0.06 s and vibrato 5 cents
at 4.8 Hz; horn attack 0.08 s and vibrato 3 cents at 4.8 Hz; section attack 0.08 s,
3 players, 5-cent detuning, 18 ms spread and vibrato 3 cents at 5 Hz. All three use
brightness 0.5 and release 0.25 s. No new parameter identifier is introduced.
