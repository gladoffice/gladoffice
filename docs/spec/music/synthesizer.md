<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: synthesizer

Part of [music.md](../music.md).

## Synthesizer

Pure TypeScript into `Float32Array`s at 44,100 Hz, ported from the reference
(`try/music/compose.py`), with every constant a parameter:

| Preset       | Parameters (defaults from the reference)                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `epiano`     | FM: `index` 1.6, `indexDecay` 4, `decay` 1.4, `release` 0.35, `tine` 0.06                            |
| `pluck`      | `harmonics` 8, `baseDecay` 3, `decaySlope` 2.5, `release` 0.25                                       |
| `pad`        | `detune` 7 cents, `harmonics` 5, `rolloff` 1.6, `attack` 0.5, `release` 1                            |
| `bass`       | `second` 0.25, `decay` 1.2, `release` 0.08                                                           |
| `kick`       | `pitch` 48 Hz, `sweep` 110 Hz, `sweepDecay` 32, `decay` 8                                            |
| `snare`      | `tone` 185 Hz, `noise` 0.6, `body` 0.5, `noiseDecay` 20, `toneDecay` 25                              |
| `hat`        | `decay` 70, `level` 0.25                                                                             |
| `organ`      | nine drawbars (`d16` … `d1`, 0-8), `attack`, `release`                                               |
| `bell`       | tube modes: `ratio` 3.5 (in tune only there), `index` 4, `indexDecay` 2, `decay` 1.5, `release` 1    |
| `squareLead` | band-limited (PolyBLEP) pulse: `width`, `cutoff`, `attack`, `release`, `vibratoDepth`, `vibratoRate` |
| `stringPad`  | detuned PolyBLEP saws: `voices`, `detune`, `cutoff`, `attack` (slow), `release`                      |

- Every preset records an author (the model that wrote it) and, for a voice fitted to
  recordings or built from published acoustics, its source: these eleven are by Claude
  Opus 5.5, which wrote the music editor; the families below name theirs. The editor does
  not show either (owner decision, 2026-10-25); the sources are acknowledged in `NOTICE.md`.
- Oscillators use rotation recurrences and envelopes multiply per sample, so the sample
  renders in well under the budget; drums use `pitch`-independent voices.
- Every random value (a pad layer's phase, snare and hat noise) comes from a PRNG
  (`mulberry32`) seeded from the document seed and the event's own content (and a drum
  hit's place in its bar), never from render order; equal events render once. A bar renders the same wherever it sits, so a
  render of part of the piece equals the same slice of a full render.
- Mixing: constant-power pan, `gainDb`, a reverb send per track. Mute and solo as in a
  desk: with any track soloed only soloed tracks play. A section mix (Score model) adds
  its `gainDb` to the track's in that section's bars, or mutes the track there.
- Reverb: a feedback delay network (eight lines, Householder mix, two input all-passes
  per channel, a lowpass per line for `damping`, `preDelayMs` before it), each line's
  feedback giving −60 dB at `decay` seconds, scaled so its impulse response has unit
  energy as the reference's noise impulse had. It is linear and deterministic; a partial
  render runs it from the start, so it equals the slice of a full render. (An FFT
  convolution with a seeded noise impulse was tried first and took 5 s for the sample.)
  What rings in it under −600 dB (1e-30) becomes 0, so a long rest does not compute on
  subnormal numbers, 10 to 140 times slower (`packages/music-core/tests/reverb.test.ts`:
  `the reverb comes to rest in a long silence`).
- Master: the compressor (Schema 4: master compression; skipped at amount 0), then
  `× driveDb`, then `tanh` when `limiter` is on, then `× gainDb`. No normalizing, so
  partial renders match full ones. A lossy export (MP3, M4A, Ogg), with the limiter on or
  off, bends every sample above −3.5 dBFS softly under a −1.5 dBFS ceiling before it is
  encoded (`lossyHeadroom`, per sample), then, when the true peak (ITU-R BS.1770, 4×
  oversampled) is above −2.5 dBTP, turns the whole export down to it; only then does a
  part's export differ from the slice of the whole. A hard-driven mix holds several dB
  between its samples (a pop starter at +12 dB, limiter off: +4.9 dBTP from samples under
  −1.5 dBFS). Only the −2.5 dBTP ceiling on the encoder's input is enforced; the MP3
  encoder's coding noise lifts the decoded file up to about 1.4 dB above it, which kept the
  pop starter under −1 dBTP at 128 to 320 kbit/s but not at lower rates (−0.83 dBTP at 64
  kbit/s, −0.58 at 96; Codex review, 2026-12-12). The file is not decoded to measure it: no
  MP3 decoder runs in the core or the CLI. In the editor the encoding Worker applies it, so
  a long song's true-peak scan does not hold the page (trial, 2026-12-11: the MP3 of a loud nocturne, limiter off,
  peaked at +0.1 dBFS; a lossy file has no room above full scale, so the decoder would clip
  it). WAV and FLAC keep the chain's samples. Tests (`packages/music-core/tests/master.test.ts`):
  `a lossy export keeps its samples under -1.5 dBFS, with the limiter on or off`, `a lossy
export keeps its true peak under -2.5 dBTP`; (`packages/cli/tests/music-lossy-peak.test.ts`,
  with FFmpeg) `a loud score exports an MP3 whose decoded true peak stays under -1 dBTP`.
  Preview, playback, WAV/MP3/Ogg export and the
  library's preview Worker all render through this one chain (`renderScore` or
  `MusicRenderer`).
- A render lasts until the last event's release ends plus the impulse length.
- Schema 3 events: `pizz` renders the voice's pizzicato when it has one; `from` is
  passed to the voice as the previous pitch, so a spectral sustained voice (strings,
  winds, brass) enters at its sustain level with a 25 ms fade instead of its attack;
  `recover` multiplies the note by `recover + (1 − recover)·e^(−t / 0.12 s)`.
- `encodeWav(channels, sampleRate, bits: 16 | 24)`: RIFF/WAVE PCM, little-endian,
  clipped to ±1.

### Instrument families

The acoustic, world and synth instruments are voices in
`packages/music-core/src/synth/instruments/`, one file per family. Each file exports a
record of `Voice`s (`voice.ts`): `group` (the editor menu's family), `range`, `params`
(named, each with default, min, max, step and unit), `drum`, `seconds(params, hold)`
and `render(…)`, which returns one pitch at unit velocity scale; `renderVoice` scales by
velocity and divides a chord by its size, as for the presets above. `index.ts` merges
the families and `model.ts` adds them to `PRESETS`, so the strict parse of preset and
parameter names, `check`'s ranges and the JSON Schema follow the files with no other
change. Voices share the blocks in `voice.ts` (envelopes, one-pole and RBJ biquad
filters, a Karplus-Strong string tuned by a first-order allpass).

Every `PRESETS` entry explicitly declares `monophonic`, checked exhaustively when a
preset is added. This describes a single-line instrumental part, independently of the
synthesizer's ability to render multiple pitches. The library mapper enforces it for
chords and held-note overlap, plus family-specific speed/breath limits
([music-library.md](../music-library.md), Re-orchestration).

| File            | Presets                                                                                     | Menu family |
| --------------- | ------------------------------------------------------------------------------------------- | ----------- |
| `keys.ts`       | `harpsichord`, `celesta`, `musicBox`, `vibraphone`, `marimba`, `xylophone`, `glockenspiel`  | keys        |
| `guitars.ts`    | `nylonGuitar`, `steelGuitar`, `cleanGuitar`, `distortionGuitar`, `fingerBass`, `slapBass`   | plucked     |
| `folk.ts`       | `harp`, `banjo`, `mandolin`, `ukulele`                                                      | plucked     |
| `world.ts`      | `oud`, `kora`, `charango`                                                                   | plucked     |
| `asia.ts`       | `sitar`, `koto`, `guzheng`, `pipa`                                                          | plucked     |
| `bowed.ts`      | `violin`, `cello`, `erhu`, `fiddle`                                                         | bowed       |
| `flutes.ts`     | `flute`, `dizi`, `shakuhachi`, `quena`, `ney`                                               | winds       |
| `winds.ts`      | `clarinet`, `saxophone`, `harmonica`                                                        | winds       |
| `brass.ts`      | `trumpet`, `brassSection`, `frenchHorn`                                                     | winds       |
| `reeds.ts`      | `accordion`, `bandoneon` (keys), `bagpipe` (winds)                                          | keys, winds |
| `synths.ts`     | `sawLead`, `supersaw`, `sub808`, `fmBass`, `choir`                                          | synth       |
| `singer.ts`     | `singer`, `singerHigh`: sing the track's words, a phrase at a time ([singer.md](singer.md)) | synth       |
| `kit.ts`        | `clap`, `shaker`, `tambourine`, `toms`, `crash`, `ride`, `cowbell`, `woodblock`, `triangle` | percussion  |
| `hand-drums.ts` | `congas`, `bongos`, `djembe`, `cajon`, `tabla`                                              | percussion  |
| `percussion.ts` | `taiko`, `timpani`, `gong`, `steelpan`                                                      | percussion  |

The acoustic guitars use commuted waveguide synthesis (`commuted.ts`) fitted to recordings;
the acoustic piano is resynthesized from analysed recordings (`spectral.ts`). The older presets sit in the menu as keys
(`epiano`, `organ`, `bell`), synth (`pluck`, `pad`, `bass`, `squareLead`, `stringPad`)
and percussion (`kick`, `snare`, `hat`).

Every instrument, its MIDI range (or drum), its model, its parameters with their
defaults, and its author (the model and effort that wrote it, as for templates) with the
recordings a data-driven voice was fitted to (units: s, Hz, cents; the rest are unitless). Drums whose strokes depend on the
pitch read the pitch class (`midi % 12`), as each file documents.

| Preset             | Range  | Model                                                                                               | Parameters (defaults)                                                                                                                                      | Author; source                                                                                                           |
| ------------------ | ------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `piano`            | 21-108 | spectral resynthesis of analysed notes                                                              | `brightness` 0.5, `decay` 1, `release` 0.3 s, `stretch` 0                                                                                                  | Claude Opus 5.5; University of Iowa MIS, Steinway & Sons model B                                                         |
| `harpsichord`      | 29-89  | quill-plucked string pair (8′, 4′ coupler), thin box                                                | `brightness` 0.8, `decay` 3 s, `release` 0.04 s, `pluckPosition` 0.1, `body` 0.25, `coupler` 0.2, `level` 0.85                                             | GPT 6 Astra xhigh                                                                                                        |
| `celesta`          | 60-108 | felt-struck plate modes                                                                             | `attack` 0.008 s, `decay` 3.2 s, `release` 0.18 s, `brightness` 0.12, `inharmonicity` 6.8, `damping` 1.4, `level` 0.62                                     | GPT 6 Astra xhigh                                                                                                        |
| `musicBox`         | 60-108 | comb tooth with inharmonic tines and a tick                                                         | `attack` 0.001 s, `decay` 4.5 s, `release` 0.22 s, `brightness` 0.3, `damping` 1.6, `noise` 0.025, `level` 0.62                                            | GPT 6 Astra xhigh                                                                                                        |
| `vibraphone`       | 53-89  | bar modes 1:4:10, motor tremolo                                                                     | `attack` 0.008 s, `decay` 6 s, `release` 0.18 s, `brightness` 0.22, `tremolo` 0.35, `tremoloRate` 5.5 Hz, `level` 0.65                                     | GPT 6 Astra xhigh                                                                                                        |
| `marimba`          | 45-96  | bar modes 1:4:10, tube resonance                                                                    | `attack` 0.006 s, `decay` 3.2 s, `release` 0.09 s, `brightness` 0.22, `damping` 1, `body` 0.75, `level` 0.65                                               | GPT 6 Astra xhigh                                                                                                        |
| `xylophone`        | 65-108 | bar modes 1:3, hard mallet                                                                          | `attack` 0.001 s, `decay` 1.25 s, `release` 0.035 s, `brightness` 0.65, `damping` 1, `noise` 0.06, `level` 0.62                                            | GPT 6 Astra xhigh                                                                                                        |
| `glockenspiel`     | 79-108 | inharmonic steel bar modes                                                                          | `attack` 0.001 s, `decay` 5.5 s, `release` 0.3 s, `brightness` 0.16, `damping` 1.4, `noise` 0.04, `level` 0.62                                             | GPT 6 Astra xhigh                                                                                                        |
| `cleanGuitar`      | 40-88  | tuned string, pick, magnetic pickup                                                                 | `brightness` 0.6, `decay` 5 s, `release` 0.12 s, `pluckPosition` 0.17, `pickupPosition` 0.21, `cutoff` 3800 Hz, `resonance` 0.8                            | GPT 6.1 Sol xhigh                                                                                                        |
| `distortionGuitar` | 40-88  | clean string, 2× oversampled biased tanh, cabinet                                                   | `brightness` 0.75, `decay` 5 s, `release` 0.15 s, `pluckPosition` 0.17, `pickupPosition` 0.21, `cutoff` 4500 Hz, `drive` 5                                 | GPT 6.1 Sol xhigh                                                                                                        |
| `fingerBass`       | 28-60  | tuned string, finger pluck, pickup                                                                  | `brightness` 0.3, `decay` 5.5 s, `release` 0.12 s, `pluckPosition` 0.3, `pickupPosition` 0.25, `cutoff` 1800 Hz, `damping` 0.4                             | GPT 6.1 Sol xhigh                                                                                                        |
| `slapBass`         | 28-64  | tuned string, thumb-slap transient                                                                  | `brightness` 0.9, `decay` 3.5 s, `release` 0.1 s, `pluckPosition` 0.12, `pickupPosition` 0.18, `cutoff` 6000 Hz, `buzz` 0.16                               | GPT 6.1 Sol xhigh                                                                                                        |
| `nylonGuitar`      | 40-88  | commuted waveguide: fitted loop loss, measured pluck-and-body excitation                            | `brightness` 0.5, `decay` 1, `release` 0.15 s, `pluckPosition` 0                                                                                           | Claude Opus 5.5; University of Iowa MIS, Guitar (Raimundo 118 classical guitar, nylon strings)                           |
| `steelGuitar`      | 40-88  | as nylonGuitar, longer, brighter strings                                                            | `brightness` 0.5, `decay` 1, `release` 0.15 s, `pluckPosition` 0                                                                                           | Claude Opus 5.5; University of Iowa MIS, Guitar (Raimundo 118 classical guitar), with steel strings: brighter and longer |
| `harp`             | 24-103 | tuned string, round pluck, soundboard                                                               | `brightness` 0.2, `decay` 5 s, `release` 0.22 s, `pluckPosition` 0.42, `body` 180 Hz, `resonance` 0.4, `level` 0.7                                         | GPT 6 Astra high                                                                                                         |
| `banjo`            | 48-84  | bright string, skin-head body                                                                       | `brightness` 0.85, `decay` 1.1 s, `release` 0.09 s, `pluckPosition` 0.08, `body` 400 Hz, `resonance` 1, `level` 0.85                                       | GPT 6 Astra high                                                                                                         |
| `mandolin`         | 55-91  | detuned pair, optional tremolo picking                                                              | `brightness` 0.75, `decay` 1.5 s, `release` 0.06 s, `detune` 4 cents, `tremolo` 0, `tremoloRate` 12 Hz, `body` 650 Hz                                      | GPT 6 Astra high                                                                                                         |
| `ukulele`          | 60-81  | nylon string, small body                                                                            | `brightness` 0.3, `decay` 1.8 s, `release` 0.1 s, `pluckPosition` 0.32, `body` 700 Hz, `resonance` 0.4, `level` 0.7                                        | GPT 6 Astra high                                                                                                         |
| `oud`              | 40-76  | paired dark courses, deep body                                                                      | `brightness` 0.45, `decay` 1.8 s, `release` 0.12 s, `detune` 3 cents, `tone` 125 Hz, `body` 0.5                                                            | GPT 6 Astra high                                                                                                         |
| `kora`             | 41-77  | nylon string with bridge buzz, calabash                                                             | `brightness` 0.78, `decay` 3.2 s, `release` 0.18 s, `buzz` 0.12, `tone` 350 Hz, `body` 0.35                                                                | GPT 6 Astra high                                                                                                         |
| `charango`         | 64-88  | unison pair and octave course, strum delay                                                          | `brightness` 0.94, `decay` 2.4 s, `release` 0.1 s, `detune` 5 cents, `stroke` 0.003 s, `tone` 900 Hz, `body` 0.25                                          | GPT 6 Astra high                                                                                                         |
| `sitar`            | 48-84  | jawari bloom, tarab resonators, chikari drone                                                       | `brightness` 0.7, `decay` 5.5 s, `release` 0.16 s, `pluckPosition` 0.12, `buzz` 0.65, `sympathetic` 0.3, `drone` 0                                         | GPT 6.1 Sol xhigh                                                                                                        |
| `koto`             | 43-91  | picked string, wooden soundboard                                                                    | `brightness` 0.6, `decay` 2.6 s, `release` 0.12 s, `pluckPosition` 0.16, `body` 0.45                                                                       | GPT 6.1 Sol xhigh                                                                                                        |
| `guzheng`          | 38-91  | two polarizations, shimmering attack                                                                | `brightness` 0.85, `decay` 4.4 s, `release` 0.18 s, `pluckPosition` 0.1, `body` 0.3, `detune` 3 cents                                                      | GPT 6.1 Sol xhigh                                                                                                        |
| `pipa`             | 45-89  | fingernail pluck, lunzhi tremolo                                                                    | `brightness` 0.95, `decay` 1.3 s, `release` 0.08 s, `pluckPosition` 0.08, `body` 0.25, `tremolo` 0, `tremoloRate` 14 Hz                                    | GPT 6.1 Sol xhigh                                                                                                        |
| `violin`           | 55-103 | bowed spectrum through body modes, scrape, vibrato                                                  | `attack` 0.07 s, `release` 0.18 s, `brightness` 0.58, `glide` 0 cents, `noise` 0.045, `vibratoDepth` 15 cents, `vibratoRate` 5.5 Hz, `vibratoDelay` 0.22 s | GPT 6.1 Sol xhigh                                                                                                        |
| `cello`            | 36-76  | as violin, body an octave lower                                                                     | `attack` 0.11 s, `release` 0.24 s, `brightness` 0.25, `glide` 0 cents, `noise` 0.04, `vibratoDepth` 13 cents, `vibratoRate` 4.8 Hz, `vibratoDelay` 0.26 s  | GPT 6.1 Sol xhigh                                                                                                        |
| `erhu`             | 55-91  | CC0 spectral envelopes, fixed-frequency skin peaks, legato portamento ([details](../music-erhu.md)) | `attack` 0.045 s, `release` 0.16 s, `brightness` 0.62, `glide` 0.09 s, `noise` 0.1, `vibratoDepth` 32 cents, `vibratoRate` 4.4 Hz, `vibratoDelay` 0.22 s   | GPT 6.1 Sol xhigh; Freesound CC0, Hybridkin, irzirgpznj, tarane468                                                       |
| `fiddle`           | 55-96  | brighter, rougher, little vibrato                                                                   | `attack` 0.018 s, `release` 0.12 s, `brightness` 0.95, `glide` 0 cents, `noise` 0.095, `vibratoDepth` 5 cents, `vibratoRate` 5 Hz, `vibratoDelay` 0.3 s    | GPT 6.1 Sol xhigh                                                                                                        |
| `flute`            | 60-96  | few harmonics, breath noise, chiff, vibrato                                                         | `attack` 0.045 s, `release` 0.16 s, `brightness` 0.22, `breath` 0.12, `chiff` 0.18, `vibratoDepth` 9 cents, `vibratoRate` 5 Hz                             | GPT 6 Astra xhigh                                                                                                        |
| `dizi`             | 67-96  | flute with membrane buzz                                                                            | `attack` 0.02 s, `release` 0.1 s, `brightness` 0.65, `breath` 0.16, `buzz` 0.75, `vibratoDepth` 8 cents, `vibratoRate` 5.5 Hz                              | GPT 6 Astra xhigh                                                                                                        |
| `shakuhachi`       | 55-84  | dark, very breathy                                                                                  | `attack` 0.14 s, `release` 0.3 s, `brightness` 0.18, `breath` 0.7, `vibratoDepth` 18 cents, `vibratoRate` 3.2 Hz, `vibratoDelay` 0.35 s                    | GPT 6 Astra xhigh                                                                                                        |
| `quena`            | 55-88  | woody, breathy                                                                                      | `attack` 0.055 s, `release` 0.18 s, `brightness` 0.55, `breath` 0.35, `vibratoDepth` 12 cents, `vibratoRate` 4.5 Hz, `vibratoDelay` 0.2 s                  | GPT 6 Astra xhigh                                                                                                        |
| `ney`              | 55-84  | soft, hollow, breathy                                                                               | `attack` 0.1 s, `release` 0.28 s, `brightness` 0.22, `breath` 0.6, `vibratoDepth` 16 cents, `vibratoRate` 3.7 Hz, `vibratoDelay` 0.25 s                    | GPT 6 Astra xhigh                                                                                                        |
| `clarinet`         | 50-94  | odd-heavy reed table, clarion evens                                                                 | `attack` 0.045 s, `release` 0.12 s, `brightness` 0.48, `tone` 0.65, `breath` 0.025, `vibratoDepth` 3 cents, `vibratoRate` 5.2 Hz                           | GPT 6.1 Sol xhigh                                                                                                        |
| `saxophone`        | 44-81  | reed table through formants, breath                                                                 | `attack` 0.035 s, `release` 0.14 s, `brightness` 0.65, `body` 0.65, `breath` 0.08, `vibratoDepth` 14 cents, `vibratoRate` 5.4 Hz                           | GPT 6.1 Sol xhigh                                                                                                        |
| `harmonica`        | 60-96  | detuned free-reed pair, hand cavity                                                                 | `attack` 0.018 s, `release` 0.1 s, `brightness` 0.7, `tone` 0.6, `body` 0.55, `detune` 5 cents, `breath` 0.025                                             | GPT 6.1 Sol xhigh                                                                                                        |
| `trumpet`          | 54-86  | lip buzz brightening with the envelope, scoop                                                       | `attack` 0.09 s, `release` 0.16 s, `brightness` 0.86, `bend` 28 cents, `vibratoDepth` 9 cents, `vibratoRate` 5.3 Hz, `cutoff` 180 Hz                       | GPT 6 Astra xhigh                                                                                                        |
| `brassSection`     | 40-84  | detuned players, staggered onsets                                                                   | `attack` 0.16 s, `release` 0.25 s, `brightness` 0.8, `spread` 0.018 s, `detune` 5 cents, `voices` 3, `cutoff` 100 Hz                                       | GPT 6 Astra xhigh                                                                                                        |
| `frenchHorn`       | 34-77  | dark buzz behind the bell                                                                           | `attack` 0.14 s, `release` 0.23 s, `brightness` 0.65, `cutoff` 1900 Hz, `vibratoDepth` 6 cents, `vibratoRate` 4.8 Hz                                       | GPT 6 Astra xhigh                                                                                                        |
| `accordion`        | 41-93  | three musette reed ranks, bellows swell                                                             | `attack` 0.015 s, `release` 0.15 s, `detune` 8 cents, `brightness` 0.7, `tone` 1900 Hz, `swell` 0.3 s, `level` 0.48                                        | GPT 6 Astra xhigh                                                                                                        |
| `bandoneon`        | 36-91  | darker, dryer reed ranks                                                                            | `attack` 0.02 s, `release` 0.12 s, `detune` 0.7 cents, `brightness` 0.35, `tone` 1100 Hz, `swell` 0.4 s, `level` 0.5                                       | GPT 6 Astra xhigh                                                                                                        |
| `bagpipe`          | 67-81  | nasal chanter over bass and tenor drones                                                            | `brightness` 0.85, `tone` 2400 Hz, `resonance` 0.5, `drone` 0.35, `pitch` 57, `release` 0.12 s, `level` 0.29                                               | GPT 6 Astra xhigh                                                                                                        |
| `sawLead`          | 36-96  | PolyBLEP saw, resonant filter envelope                                                              | `cutoff` 2600 Hz, `resonance` 0.8, `decay` 0.22 s, `attack` 0.008 s, `release` 0.14 s, `vibratoDepth` 5 cents, `vibratoRate` 5 Hz                          | GPT 6 Astra high                                                                                                         |
| `supersaw`         | 36-96  | seven detuned saws                                                                                  | `voices` 7, `detune` 18 cents, `cutoff` 6500 Hz, `body` 45 Hz, `attack` 0.025 s, `release` 0.25 s, `level` 0.85                                            | GPT 6 Astra high                                                                                                         |
| `sub808`           | 24-60  | sine with pitch glide and saturation                                                                | `glide` 12, `glideTime` 0.035 s, `decay` 3.5 s, `drive` 0.35, `attack` 0.003 s, `release` 0.12 s, `level` 0.75                                             | GPT 6 Astra high                                                                                                         |
| `fmBass`           | 24-60  | two-operator FM, index envelope                                                                     | `ratio` 2, `index` 2.2, `damping` 0.12 s, `decay` 2.2 s, `attack` 0.003 s, `release` 0.12 s, `level` 0.72                                                  | GPT 6 Astra high                                                                                                         |
| `choir`            | 48-84  | glottal saws through “ah” formants                                                                  | `attack` 0.22 s, `release` 0.45 s, `detune` 6 cents, `vibratoDepth` 7 cents, `vibratoRate` 5.2 Hz, `breath` 0.025, `tone` 1                                | GPT 6 Astra high                                                                                                         |
| `singer`           | 40-84  | formant singer of the track's words ([singer.md](singer.md))                                        | `tone` 1, `brightness` 0.5, `breath` 0.03, `glide` 0.05 s, `vibratoDepth` 14 cents, `vibratoRate` 5.5 Hz, `vibratoDelay` 0.3 s, `release` 0.08 s           | Claude Opus 5.6 medium                                                                                                   |
| `singerHigh`       | 52-88  | the same with a woman's resonances and a softer pulse                                               | `tone` 1, `brightness` 0.45, `breath` 0.06, `glide` 0.05 s, `vibratoDepth` 22 cents, `vibratoRate` 5.8 Hz, `vibratoDelay` 0.35 s, `release` 0.08 s         | Claude Opus 5.6 medium                                                                                                   |
| `clap`             | drum   | noise bursts and room tail                                                                          | `tone` 1250 Hz, `spread` 0.01 s, `decay` 0.24 s, `body` 0.4, `resonance` 0.8, `stroke` 3, `level` 1.2                                                      | GPT 6 Astra high                                                                                                         |
| `shaker`           | drum   | swelling high noise                                                                                 | `tone` 6500 Hz, `attack` 0.025 s, `decay` 0.16 s, `resonance` 0.8, `level` 0.85                                                                            | GPT 6 Astra high                                                                                                         |
| `tambourine`       | drum   | jingle resonances, rattle re-hits                                                                   | `tone` 4300 Hz, `spread` 0.014 s, `decay` 0.75 s, `resonance` 8, `stroke` 3, `noise` 0.3, `level` 1.2                                                      | GPT 6 Astra high                                                                                                         |
| `toms`             | drum   | falling membrane sine, stick tap                                                                    | `pitch` 110 Hz, `bend` 0.25, `decay` 0.75 s, `body` 0.22, `noise` 0.15, `attack` 0.002 s, `level` 0.8                                                      | GPT 6 Astra high                                                                                                         |
| `crash`            | drum   | noise wash and metallic cluster                                                                     | `tone` 210 Hz, `decay` 2 s, `attack` 0.012 s, `brightness` 0.65, `noise` 0.8, `harmonics` 6, `level` 0.8                                                   | GPT 6 Astra high                                                                                                         |
| `ride`             | drum   | inharmonic ping over shimmer                                                                        | `tone` 1800 Hz, `decay` 1.5 s, `body` 0.65, `noise` 0.22, `stroke` 0.3, `brightness` 0.5, `level` 0.65                                                     | GPT 6 Astra high                                                                                                         |
| `cowbell`          | drum   | two square tones through a band-pass                                                                | `tone` 540 Hz, `ratio` 1.4815, `decay` 0.3 s, `harmonics` 5, `resonance` 0.7, `level` 0.9                                                                  | GPT 6 Astra high                                                                                                         |
| `woodblock`        | drum   | damped hollow resonance                                                                             | `tone` 1400 Hz, `decay` 0.12 s, `body` 0.35, `ratio` 1.47, `noise` 0.08, `level` 0.8                                                                       | GPT 6 Astra high                                                                                                         |
| `triangle`         | drum   | long inharmonic ring                                                                                | `tone` 3000 Hz, `decay` 2.8 s, `body` 0.35, `ratio` 1.47, `stroke` 0.15, `level` 0.8                                                                       | GPT 6 Astra high                                                                                                         |
| `congas`           | drum   | membrane modes; pitch class: open, slap, muted                                                      | `pitch` 180 Hz, `decay` 1.1 s, `brightness` 0.55, `noise` 0.3, `body` 0.4, `attack` 0.0015 s, `release` 0.035 s                                            | GPT 6.1 Sol xhigh                                                                                                        |
| `bongos`           | drum   | membrane modes; pitch class: high or low drum                                                       | `pitch` 330 Hz, `decay` 0.7 s, `brightness` 0.65, `noise` 0.2, `body` 0.3, `attack` 0.001 s, `release` 0.025 s                                             | GPT 6.1 Sol xhigh                                                                                                        |
| `djembe`           | drum   | membrane modes; pitch class: bass, tone, slap                                                       | `pitch` 170 Hz, `decay` 1.3 s, `brightness` 0.6, `noise` 0.4, `body` 0.65, `attack` 0.002 s, `release` 0.04 s                                              | GPT 6.1 Sol xhigh                                                                                                        |
| `cajon`            | drum   | panel modes, snare wires; pitch class: bass or slap                                                 | `pitch` 90 Hz, `decay` 0.9 s, `brightness` 0.55, `buzz` 0.6, `body` 0.65, `attack` 0.0015 s, `release` 0.03 s                                              | GPT 6.1 Sol xhigh                                                                                                        |
| `tabla`            | drum   | syahi harmonic modes, bayan pitch bend; pitch class: stroke                                         | `pitch` 260 Hz, `decay` 1.4 s, `brightness` 0.5, `noise` 0.2, `bend` 420 cents, `attack` 0.0015 s, `release` 0.04 s                                        | GPT 6.1 Sol xhigh                                                                                                        |
| `taiko`            | drum   | deep membrane boom, skin slap                                                                       | `pitch` 65 Hz, `decay` 3.8 s, `brightness` 0.35, `noise` 0.25, `body` 0.2, `level` 0.85, `release` 0.12 s                                                  | GPT 6 Astra xhigh                                                                                                        |
| `timpani`          | 40-60  | near-harmonic kettledrum modes on the note                                                          | `attack` 0.004 s, `decay` 4.8 s, `release` 0.15 s, `brightness` 0.4, `body` 0.12, `noise` 0.1, `level` 0.85                                                | GPT 6 Astra xhigh                                                                                                        |
| `gong`             | drum   | inharmonic modes whose highs bloom                                                                  | `pitch` 85 Hz, `decay` 8 s, `attack` 0.4 s, `brightness` 0.65, `noise` 0.12, `level` 0.85, `release` 0.4 s                                                 | GPT 6 Astra xhigh                                                                                                        |
| `steelpan`         | 60-89  | fundamental, octave and twelfth                                                                     | `attack` 0.003 s, `decay` 3 s, `release` 0.12 s, `brightness` 0.7, `body` 0.16, `noise` 0.08, `level` 0.85                                                 | GPT 6 Astra xhigh                                                                                                        |

Nobody listens while the tests run, so every voice passes the same objective checks
(`tests/instruments/family.ts`, one `<family>.test.ts` per file): defaults inside their
ranges; a deterministic render; in tune within ±10 cents (normalized square difference
function) at the low, low-middle, middle and high notes of its range, unless it is a
drum; at velocity 1 a peak in (0.2, 1] and an RMS of the first half second in
(0.04, 0.5) (drums: the first 0.2 s, (0.02, 0.5)); |mean| below 0.01; a first sample
below 0.02, a silent last sample and the last 2 ms below −30 dB; plucked and struck
voices decay (RMS at 1.0-1.2 s below 0.7 × RMS at 0.05-0.25 s), held voices sustain
(above 0.5 × RMS at 0.3-0.5 s) and drums die away within 10 s; and the render time per
second of note stays within the family's budget (20-40 ms), so the sample still renders
in well under 3 s.

### Realism

Some presets are resynthesized from analysed recordings instead of modelled by hand
(`src/synth/instruments/spectral.ts`, export `SPECTRAL`; engine in
`src/synth/spectral/`). No audio ships: only a compact model per instrument,
`packages/music-core/models/<preset>.bin`, derived from public-domain or unrestricted
recordings (the University of Iowa Musical Instrument Samples; never CC-BY).

**Measure.** `tools/analyze/score.ts <preset> <instrument>` renders every note of a
reference corpus (`tools/analyze/audio.ts`) at its pitch and dynamic and reports the
loudness-weighted log-mel distance (dB) and MFCC distance to the recording over the first
3 s. Lower is closer; two copies of the same recording score 0.3-4 dB.
The recordings stay outside the repository, in `GLADOFFICE_SAMPLES` (default: `samples/`
beside the checkout); every `samples/...` folder in the music specs is relative to it.

**Analysis** (`tools/analyze/analyze.ts`, helpers `spectral-partials.ts` and
`spectral-noise.ts`), per corpus note and dynamic:

- a zero-phase highpass below the fundamental (subsonic drift), the attack where the 1 ms
  level first rises 10 dB within 25 dB of its peak, levels normalised so the first half
  second has an RMS of 0.1;
- the partials: peaks of a long FFT at least 10 dB above their surroundings, f0 and
  inharmonicity B by weighted least squares of (f_k / k)² = f0² + f0² B k², each partial's
  deviation from that series, and the first partial's offset from equal temperament (a
  piano's stretch);
- each partial's complex amplitude by demodulation at its frequency (along the tracked
  pitch when a held note has vibrato) through a sinc³ lowpass that nulls the neighbouring
  partials but is never wider than 150 Hz, sampled as a power mean on the grid 0, 2, 5,
  10, 20, 35, 60, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000 ms (points
  inside the lowpass's smear extrapolated from the slope after it, points past the
  recording continued from its last two seconds); beating as the strongest 0.3-12 Hz
  modulation of the level around that envelope (rate, ± dB, phase);
- held instruments (`--kind sustained`): the partials locked to exact harmonics (B 0, a
  peak more than 30 cents off its harmonic is noise), the series fitted on the loudest
  1.5 s (a slow bow swell or a previous note's tail can open a recording), vibrato rate
  and depth, the grid point the note holds at, and the release on its own grid
  (0-1000 ms); the attack is where the level first rises 10 dB within 5 ms, or for a
  swell first comes within 25 dB of its peak;
- the noise residual: the recording minus the demodulated partials, as 20 band levels
  (100 Hz-16 kHz, log-spaced at least 250 Hz apart) from a 512-point Hann STFT, the
  median of the second half (room, hiss) subtracted;
- partials that never come within 55 dB of the note's loudest are dropped;
- a recording's own cut is not part of the note: leading digital silence is left out and the
  highpass starts on the signal's reflection, so an offset or rumble after the silence is not
  taken for the attack; and where a held note's recording opens in mid-sound (cut out of a run), the
  noise within the lowpass's reach of the cut takes the first level after it, or the wrongly
  measured partials would sound as a tick (`starts a held note at its attack, not at the rumble its
recording opens with`, `finds no noise at the start of a held note whose recording opens in
mid-sound`); a struck or plucked recording that opens loud opens at its attack, and keeps its
  noise (`keeps the attack noise of a struck note whose recording opens at its attack`); in
  playing, `a held note starts without the noise of its recording being cut`. In
  `doubleBass.bin` E2 and B flat 2 (pp) and B flat 3 and C sharp 4 (mf) were analysed this way on
  2026-12-23; the other notes and models come from the analysis before it, and only the noise of their
  first 35 ms was measured again that day, for the bowed strings but the cello (`cello.bin` was analysed
  again whole), and for the brass, harmonica, flute and saxophone. It
  was replaced in `violin.bin`, `viola.bin`, `doubleBass.bin`, `tuba.bin` and `winds-harmonica.bin`
  (but not in the notes the fingerprint plays: F sharp 2 of the tuba, B flat 2 and C sharp 3 of the
  double bass, mf and ff). In the trumpet, French horn, trombone, flute and saxophone models it would
  change no note's start by 3 dB or more where it can be heard, so they stay. The two soft ones
  come from the E string, `samples/iowa/bass/split/Bass.arco.pp.sulE.E2.wav` and
  `Bass.arco.pp.sulE.Bb2.wav`, while the corpus index (`samples/notes/bass/index.json`) still
  names the D string's: before analysing the model again, point those two entries at the E string;
- a note is levelled on its first half second, so a held note whose player swells later would come
  out too loud when it is slurred or long: from 0.5 s on, and at the sustain point, it is lowered,
  timbre kept, to at most 4 dB over that level (`keeps a held note whose recording swells within
4 dB of its first half second`). On 2026-12-23 this limit was applied to the notes already stored in
  `violin.bin`, `viola.bin` and `doubleBass.bin`; the other held models have not had it.

So the `.bin` files mix analyses: stored levels, noise and limits come from different days, and the
piano's ff F sharp 6 was corrected by hand (Piano, below). Running the tool again does not rebuild
these files; compare a new model with the stored one note by note before replacing it.

**Model format** (`format.ts`, little-endian, version 5): the grid, release grid and band
centres once, then per note its MIDI pitch, velocity (pp 0.3, mf 0.6, ff 1), tuning, B,
sustain point and vibrato; per partial its harmonic number, deviation (0.5 cents), beat
(depth, then rate and phase only when it beats) and envelope; per band its envelope. An
envelope is a count, its first level as a byte (0.5 dB) and whole-dB steps as signed
nibbles (a larger step escapes to a byte), up to its last point above the note's floor (70
dB under its loudest partial for partials, 55 dB for noise). Decoding checks the magic,
version and length.

**Runtime** (`voice.ts`, `noise.ts`, DOM-free and deterministic): the two analysed pitches
around the note in the two dynamics around its velocity (shifted by `brightness`; below
pp the timbre stays pp, the caller scales the level) are blended in dB per partial and
grid point. A held instrument's recording keeps the level of its sustain point after it (the file stores
silence there), so a pitch between a shorter and a longer recording holds its level, slurred
or long; a sustain point more than 6 dB under the grid point before it lies in the recording's
release, and the point before is held instead (`modelOf`; `music synth holds a long wind or
brass note on every pitch`). A slurred note enters at the held level, without the attack: at default
parameters and velocity 0.6 it is on every pitch of the solo bowed strings at most 6 dB under
the same note bowed (`music synth keeps a slurred note within 6 dB of its bowed level on every
pitch`). A separate stroke of the strings built on the Iowa notes shorter than 0.4 s plays the
recorded envelope faster, by (length / 0.4 s)² and at most four times, so an eighth note speaks
within its length; from 0.4 s on the attack is the recorded one. Partials are rotation-recurrence sines whose level moves in exponential
segments between breakpoints (one power per segment), times a rotating beat, rendered two
at a time per pass; their frequencies are k·f·√(1 + B k²)·deviation, scaled so the
power-weighted first eight partials sit at the note's pitch (`stretch` 0-1 restores the
recorded instrument's own stretch). Noise is shaped by overlap-add: per 256-sample hop a
random-phase spectrum at the band levels (phases from a xorshift seeded by the event's
`rng`), two frames per inverse FFT, √Hann windows. Releasing the key follows the release
grid of a held instrument, or damps a decaying one (T60 = `release`, longer in the bass
and above MIDI 88, shorter for high partials); `decay` stretches the envelope after 60 ms;
a held instrument adds a player's vibrato (`vibrato` cents at `vibratoRate`, fading in
after `vibratoDelay`, its depth breathing slowly; the analysed vibrato when the preset has
no such parameter), one frequency update per 64 samples; its partials are exact harmonics, so one rotation
and the Chebyshev recurrence sin((k+1)ψ) = 2 cos ψ sin(kψ) − sin((k−1)ψ) make them all
(a third of the cost). Partials and bands below the floors are not rendered.
`sectionVoice` plays a section from several models (by the note's range): a third of its
`players` rendered, each detuned within ±`spread` cents, entering up to `timing` late,
with its own vibrato, noise and phases, the rest copies of those through slowly swinging
8-30 ms delays; a note's overall level is brought to the power the players have together (within a long note
the phases still move it: its first 0.4 s vary by up to 10.5 dB), or one note would come
out up to 5 dB louder than the next by how their phases fall (`string section notes do not differ in
level by how their players fall in phase`).

**Loading.** Data files (spectral models, body responses) live in
`packages/music-core/models/`, are hashed static assets fetched on demand and never sit
in a JS chunk. A voice lists its files in `Voice.data` (a spectral preset:
`['<name>.bin']`). `setDataSource(load)` says where bytes come from, `loadDataFor(doc)`
loads the files of every preset a score uses (once each), `dataOf(file)` hands a voice
the bytes and `modelOf(name)` the decoded spectral model; rendering a voice whose file
is not loaded throws `data file "<file>" is not loaded`. The editor's render Worker
(`@gladoffice/music-core/data`) awaits `loadDataFor(doc)` before each update, with URLs
from Vite's `import.meta.glob` over `models/*`; Node tools, scripts and tests call
`loadDataFromDisk()` (`src/synth/data-disk.ts`).

**Adding an instrument.** Build its corpus (`tools/analyze/corpus.ts`), then from
`packages/music-core` run
`bun tools/analyze/analyze.ts <instrument> [--kind sustained] [--every 6] [--model <preset>]`,
which writes `models/<preset>.bin` and prints each note's partial count and the size
(keep an instrument under about 50 KB: fewer analysed notes with `--every`); add
`<preset>: spectralVoice('<preset>', { group, author, source, range, params })` to
`SPECTRAL`, then `bun tools/analyze/score.ts <preset> <instrument> --label after` and
compare with the preset it replaces. Held instruments (bowed, winds) take
`--kind sustained`: the note holds at its analysed sustain level, with the preset's
vibrato on top, and ends with the recorded release.

**Piano** (`piano`, keys, MIDI 21-108; `brightness` 0.5, `decay` 1, `release` 0.3 s,
`stretch` 0; by Claude Opus 5.5 from the Iowa Steinway & Sons model B): all 87 corpus
notes analysed (every third semitone, pp/mf/ff), 48 KB. Scores against the corpus
(envelope dB / MFCC):

| Voice                                | All        | pp         | mf         | ff         | Worst note       |
| ------------------------------------ | ---------- | ---------- | ---------- | ---------- | ---------------- |
| `piano` (spectral)                   | 1.77 / 7.3 | 1.50 / 6.2 | 1.64 / 6.8 | 2.17 / 8.8 | ff C8 4.5 / 14.5 |
| `epiano` (FM)                        | 7.16 / 35  | 5.71 / 29  | 7.20 / 36  | 8.53 / 41  | mf A7 15.2 / 80  |
| earlier physical-model piano (trial) | 8.71 / 43  | 8.01 / 40  | 8.83 / 45  | 9.27 / 46  | ff F#6 13.3 / 67 |

Pitches between the analysed ones are interpolated; analysing every sixth semitone instead
(25 KB) and scoring the left-out ones measures that: 3.7 dB / 17 on held-out notes (1.8 /
7.3 on analysed ones; piano spectra vary from key to key), so every third semitone is
kept. The ff F sharp 6 has no beating: the analysis took the bend of its decay for a 22 dB beat of
0.8 Hz, which made F6 to G6 up to 12 dB too soft at full velocity (2026-12-23; `a loud F sharp 6
on the piano is not lost between its neighbours`). What is left of the unevenness there, F6 about 6 dB
under its neighbours, is in the recordings. A modal/commuted variant (each partial a two-stage exponential decay, initial levels
from a fitted hammer spectrum times one shared soundboard response) measured 3.98 dB /
18.1 and was not kept. Render cost (best of five, a loaded machine): about 20 ms per
note-second in the middle, 30 in the low bass, 6 in the treble.

**Bowed strings** (`violin`, `viola`, `cello`, `doubleBass`, `fiddle`, `stringSection`;
bowed; by Claude Opus 5.5 from the Iowa arco notes: violin (Josue Jean-Francois,
pre-2012), viola (Charletta Taylor, 1996), cello (2012, a 1923 Charles Quenoil cello) and
double bass (Wurlitzer upright, 2001), all anechoic): held models of every corpus note,
37, 29, 43 and 43 KB. Parameters: `brightness` 0.5, `release` 0.4 s, `vibrato` (violin
12, viola 11, cello 10, bass 8 cents), `vibratoRate` 5.5 Hz, `vibratoDelay` 0.2 s; the
recordings carry little vibrato, so it is the player's, on top of the analysed bow
attack, sustain and release, and the notes sit in equal temperament (Iowa's old takes
are often 25-50 cents off). `fiddle` is the violin model with `brightness` 0.85 and 4
cents of vibrato; `stringSection` is six players of the double bass, cello, viola or
violin model by range (`players` 6, `spread` 6 cents, `timing` 0.025 s). Scores (dB /
MFCC, the previous preset first; viola and double bass against the previous violin and
cello): violin 5.20 / 22.7 → 3.16 / 11.7, viola 11.29 / 57.7 → 4.29 / 15.2, cello
6.55 / 25.8 → 3.11 / 11.7, double bass 7.72 / 30.8 → 4.01 / 14.4, fiddle (against the
violin recordings) 6.51 / 30.1 → 4.50 / 18.0. Without vibrato the
violin scores 3.10 / 11.5: the vibrato costs 0.05 dB.

### Frozen sounds

(Owner decision, 2026-11-25.) A document keeps the score of its library music
([video.md](../video.md), 3, Score snapshot), and the app renders that score again (a new
trim, Edit in Music, the CLI), so the sounds a score names must not drift between app
versions:

- **Once released, an instrument id (a preset name) and a built-in sound effect id
  (`@gladoffice/music-core/sfx`) never change their sound.** An improvement gets a new id
  or a version suffix (`violin2`, `whoosh-v2`), and the old one is kept and stays playable
  (in the file format, the op catalog and the renderer; a menu may hide it). Before this
  rule, presets were rewritten in place (Realism, above); from Alpha on they are not.
- **Exceptions of 2026-12-22, chosen by listening:** two corrections were made in place,
  without new ids, so an existing score with such notes sounds different from then on.
  `violin`, `viola`, `cello`, `doubleBass`, `fiddle` and `stringSection`: slurred and long
  notes between two recordings keep their level (up to 48 dB lower before; also `erhu`), and
  separate strokes under 0.4 s speak faster (Realism, Runtime); their fingerprints, one
  separate 0.4 s note per preset, are unchanged. `bell`: its top tube no longer plays the
  notes above D5 out of tune ([music-classic-keys.md](../music-classic-keys.md)); its
  fingerprint was written again.
- **Correction of 2026-12-23, in place:** the `pulse` node (`squareLead`, and kept voices that
  use it) subtracts its mean, `2 × width − 1`. The waveform, and so the audible sound, stays;
  the constant offset, which stepped at every note's start and end and drove the compressor and
  limiter, is gone. A score with a width other than 0.5 can therefore come out of the master at
  a slightly different level. At the default width (0.5) nothing changes, nor does its
  fingerprint. Test: `a thin pulse has no constant offset and makes no step where a note starts
or ends` (`tests/voice-data.test.ts`).
- **Corrections of 2026-12-23, in place, fingerprints unchanged:** faults, not changes of
  timbre, so no new ids.
  Held winds and brass (`trumpet`, `brassSection`, `frenchHorn`, `trombone`, `tuba`, `clarinet`,
  `saxophone`, `harmonica`, `flute`, `quena`): long notes, and slurred ones on `quena`, no longer
  sink by up to 44 dB between two recordings of different lengths.
  `doubleBass`: from C4 to G4, and softly around E2 and B flat 2, a
  separate note was nearly silent for its first second, then, like a slurred one, up to 24 dB too
  loud; three recordings opened with a rumble that was measured as the note.
  `cleanGuitar` and `slapBass`: a note over velocity 1 (an accent on a loud note) no longer falls
  silent; its string loss had turned into gain (`an accented electric guitar or bass note is not
weaker than the same note at velocity 1`). Up to velocity 1 nothing changes.
  `violin`, `viola` and `fiddle`, so also `stringSection`: soft slurred and long notes are no longer
  up to 19 dB (viola 6 dB) louder than the same note bowed. The same limit lowers soft
  held `doubleBass` notes around E3, C sharp 4, E4 and G4 by 2.5 to 4 dB. `stringSection`: a note's
  overall level no longer depends on its players' phases. `harp`: even from string to string. `piano`: F6 to G6 at full
  velocity up to 8 dB louder. `harmonica`, `tuba`, `doubleBass`: no tick at the start of soft notes.
  Not faults, measured the same day: `nylonGuitar` and `steelGuitar` are less uneven than the recorded
  guitar, and fade from E5 up as it does; the `piano`'s soft F6 and G6 are in the recordings.
- **Corrections of 2026-12-23, in place, two fingerprints written again:** `ney` holds long and
  slurred notes like the other winds (up to 18 dB too soft before); a separate `cello` note from
  C4 to F5 no longer starts with a noise tick (`music synth starts a separate cello note from C4
to F5 without a noise tick`).
- **Correction of 2026-12-30, one fingerprint written again:** at 22,050 Hz many notes of
  `celesta`, `glockenspiel`, `musicBox`, `vibraphone` and `marimba` were not finite numbers, as
  their top noise band begins above half that rate. At 44,100 Hz, the rate of playback and
  export, not a bit changes. The `glockenspiel` fingerprint, taken at 22,050 Hz, had recorded the
  fault as silence. Test: `no preset renders a non-finite sample at 22,050 or 44,100 Hz`
  (`tests/presets.test.ts`).
- Shared parts of the chain (mixing, reverb, master) follow the same rule: a change that
  would alter how an existing score sounds is a new option or a new default for new
  scores, never a change of an existing one.
- `packages/music-core/tests/sound-fingerprints.test.ts` renders every preset (one note in
  the middle of its range, a drum its own note, held 0.4 s at 22 050 Hz, default
  parameters, seed 1) and every sound effect id (its whole render at 22 050 Hz, the rate of
  its file), and compares a fingerprint of each (length; RMS in eight windows, dB to 0.1;
  the spectral centroid of a 1024-sample frame at each quarter, Hz) with the committed
  baseline `tests/fixtures/sound-fingerprints.json`, within 0.02 s, 0.75 dB and 4 %; a
  window quieter than −70 dB is not compared. A difference fails with this rule's text.
  One test for the presets and one for each group of sounds, each a few seconds (2026-12-31).
- The baseline is written by `bun packages/music-core/tools/sound-fingerprint.ts --update`,
  **only for a new id or version**: it adds the ids it lacks and refuses when a released id's
  sound changed or an id is gone. Editing the baseline by hand is an owner decision.
- Acceptance: `instrument and sound-effect fingerprints match the released baseline`, `a
changed sound fails with the rule` (`tests/sound-fingerprints.test.ts`).

### Stems

A stem is one track alone, as it sounds in the mix (decision 2026-12-23).
`scoreStems(doc, {muted?, to?, sampleRate?})` in `packages/music-core/src/synth/stems.ts`
(`@gladoffice/music-core/stems`) gives the `tracks` that sound, the `length` every stem has
and `render(index, progress?)`, which renders one of them; the caller holds one at a time.

- **In a stem:** the track's level, pan, section mix and cut tails, its own share of the
  reverb (the reverb is linear, so the shares add up to the shared one), and the master's
  drive and level as plain gains.
- **Not in a stem:** the compressor and the limiter. They act on the sum, so a share of them
  belongs to no track, and stems without them can be mixed again. Nor the metronome, the
  count-in or the reference recording: they are not tracks. Nothing else in the synthesizer
  reaches from one track to another (there is no side chain).
- **The sum.** With the compressor and the limiter off, the stems added up are the mix to
  within −110 dBFS (32-bit float rounding). With them on, the sum less the drive and the
  level, put through the master, is the finished mix to within −100 dBFS.
- **Length.** Every stem starts at the first bar and lasts as long as a render of the mix:
  the last tail of any track, muted ones included, and the reverb's decay. Tempo changes and
  repeats come from the one arrangement of the whole score.
- **Tracks.** A track that makes no sound in the mix has no stem: muted, silenced by another
  track's solo, without notes, or with a volume curve at silence wherever it plays. `muted` lifts mute and solo from every track; a section's
  own mute stays, as it is part of the piece. A drum kit on one track is one stem.
- **Files** (`writeStems`, `packages/music-core/src/stem-files.ts`, the one loop of the editor and
  the CLI). Each stem is rendered, handed to the encoder and let go before the next. Without a
  limiter a stem can be louder than its file holds (some library pieces have one, a
  solo piano or a choir written loud: up to +9 dBFS measured). Then all are written again at one lower gain, so their
  balance stays, and the user is told by how many dB. A lossy format's limit is −3.5 dBTP, under
  which its export changes no sample (`lossyHeadroom`).
- Acceptance (`packages/music-core/tests/stems.test.ts`): `without the compressor and the
limiter the stems add up to the mix`, `the stems added up and put through the master are the
finished mix`, `every stem lasts as long as the mix, tail included, or up to the time asked
for`, `muted tracks and those another solo silences are left out unless asked for`, `a track
that plays nothing has no stem`, `a track whose volume curve is silence has no stem`, `a stem tells the share of it rendered`,
  `stems that fit are written once, as they are`, `a stem too loud for its file lowers every stem
alike`, `a stem for a lossy file keeps its samples through the encoder headroom`, `a song without
a sounding track has no stems`.

### Incremental rendering

`MusicRenderer` (in `music-core`, used by the editor's Worker) renders a score in time order,
window by window (`progressive`), and holds no buffer as long as the piece (2027-01-01: the
fourth movement of Beethoven's Ninth, 24 minutes and 36 tracks, held 6.2 GB of sound in the
tab; now about 390 MB, and up to 600 MB while it renders).

- **Windows.** A window mixes the segments (track × bar) that sound in it, in the order of a
  whole render; the reverb's network and the compressor's detector run on from the window
  before. So from the piece's start any windows equal the whole render to the bit. From a later
  place both start at rest 1.5 × the reverb's tail plus 1 s earlier (`settle`), which matches
  the whole render to below −90 dBFS.
- **Segments held.** Rendered segments are kept by their content (instrument, events relative to
  the bar, tempo, seed), the least recently used dropped first. They and the finished sound,
  which the page keeps, may take 320 MB together, the segments never less than 64 MB: a piece
  of three minutes keeps nearly all of its segments, a very long one those around the last edits.
  What sounds in one window is held until its end, even above that: windows are at most 8 s.
- **An edit.** `changes` compares two scores' segments, places and gains and gives the spans that
  sound different, each with `settle` after it; spans nearer than a warm-up are one. Only those
  are rendered, through the same windows, and put into the finished sound. A change of tempo,
  length, reverb or master changes the whole piece: it is rendered again from the segments held.
- **Long pieces** (over ten minutes): the player keeps their sound in 16 bits (editor.md,
  Progressive playback), a track that is not heard is not rendered, and a render that began at a
  later place is completed by what is before it, not made again. Their sound, and an export of it
  from the editor, is therefore within −90 dBFS of the whole render, not equal to the bit.
  `music render` and the other CLI exports use `renderScore` and do not change.

Tests (`packages/music-core/tests/progressive.test.ts`): `music progressive render chunks equal the
full render to the bit`, `music render in windows equals the whole render for any windows, place
and edit`, `music renderer finds the spans an edit changes, and renders only those`, `music renderer
holds no more for a 24-minute piece than a budget`, `music renders of one renderer do not disturb
each other`.

### Sound measurements

Decision, 2026-12-23: an agent judges the mix, not only the notes, from a few figures of the
rendered score. `scoreMeter` (`packages/audio-core/src/score-sound.ts`) is the one core; the
callers are `music_check {sound: true}` in the app and over MCP, and `music check --sound`.
Nothing is rendered for them unless `sound` is asked for.

- **What is measured**: the score from its start to its end, as `music render` writes it (the
  fade of its last 20 ms, the tail after the end, the metronome and the reference recording are
  not in it), with the mutes and solos as they are. Loudness is the Audio editor's meter
  (BS.1770-4), the true peak the shared one (Annex 2).
- **The figures**: `seconds`; `lufs` (integrated) and `truePeakDb` (dBTP), `null` for silence;
  `tracks`, a list of `[id, level]`, loudest first: each track's loudness in LU against the mix
  of the tracks, both before the reverb and the master, so the master's level does not move
  them; `null` for a track that is not heard (muted, silenced by a solo, or without notes). The
  gate leaves rests out: a track that plays seldom has its level while it plays.
- **Sections**, in play order (a section the form plays twice is there twice): the section's
  id, `bars` (first and last as played, as `music read --timeline` numbers them), `from` and
  `to` in seconds, `lufs`, `tracks` (those with notes in it, against the section's own mix) and
  `silences`: stretches of the mix under -60 dBFS for a second or more that start in it (or up
  to 10 ms before it), with the section's own bar, the one the ops take. A section's loudness is
  taken over its whole 100 ms steps; one under about half a second has none, nor its tracks
  (`null`; "too short" in the lines); a track without one in a section that has one is not heard.
- **Cost**: a render where none is held, then a pass over the mix and one over every track, so it
  grows with the length and the number of tracks. No time is given yet: it has to be taken for a
  piece of three minutes at the processor's normal speed.
- **Memory**: the CLI renders, meters and drops one track at a time (`renderScore`'s `hear`), so
  it holds what `music render` holds and one track more, however many tracks there are; the meters
  keep only the energy of each 100 ms.
- **In the app** the render's Worker measures (`measureScore`), 8 s at a time, from the segments it
  holds for playback: the page's thread stays free and only segments no longer held are rendered a
  second time. It waits for a render under way. Stop
  ends the call at once, and the Worker finishes the figures for the next one; an edit ends the
  measurement between two such steps, with an error that says so. An unchanged score's figures are
  kept, by the player for the open score and by the CLI's process (an MCP session) for the
  last score measured.

Acceptance: `measureScore gives a tone of known level its loudness, true peak, levels, bars and
silences`, `measureScore gives a silence that starts with a section to that section`,
`measureScore lists the loudest track first, whatever the ids`, `renderScore hands scoreMeter one
track at a time, for the figures measureScore gives`, `measureScore measures a rendered score, a muted track as not heard, and renders
nothing twice`, `measureScore ends when its pause throws, and gives a score without sound no
figures` (`packages/audio-core/tests/score-sound.test.ts`); `the render worker measures the
render it holds, and stops when the score changes`
(`apps/music/tests/render-worker.test.ts`); `measures a finished render in its Worker, and an
unchanged score only once` and `Stop ends the wait and keeps the figures for the next call; a
failed one starts again` (`player.test.ts`); `music_check with sound measures the rendered
score, and one that cannot play says why` (`surface.test.ts`); `music_check with sound gives the
rendered score in figures, and an unchanged score is not rendered again`
(`packages/cli/tests/mcp-workflows-music.test.ts`); `music check --sound prints the figures as
lines` and `music check --sound calls a section without a whole loudness block too short, not
unheard` (`music.test.ts`).

### Metronome and count-in

Owner, 2026-10-25: a click to play along with, and bars of clicks before playback
starts. Clicks are made at render time from the arrangement (`packages/music-core/src/metronome.ts`),
never stored as notes. The settings (on or off, count-in bars, level) are **editor
preferences**, not part of the document: they are about practising, not about the
piece, they never change the file or its schema, and a shared score does not click for
someone who did not ask. Exports never include clicks unless the user asks for them.

- **Where the clicks fall.** One click per beat of each bar's own time signature: the
  lower number's note, or the dotted quarter in 6/8, 9/8 and 12/8 (`clickBeats`). Beat 1
  is accented. A section's first bar that is shorter than its time signature is a pickup:
  its clicks count back from its end, so they fall on the beats they belong to, and none
  is accented. Every click's time comes from the arrangement's tempo map, so clicks
  follow tempo changes, ramps, mid-bar tempos and fermatas.
- **Count-in.** `countIn` 1 or 2 bars (0 default) of clicks before beat 0, in the first
  bar's time signature (its full length, also before a pickup) at the tempo at beat 0,
  each bar's first click accented. `metronomeClicks(arrangement, {countIn})` returns
  `{clicks, countInSeconds}`: each click's `seconds` and `beat` (negative in the count-in),
  `accent` and `countIn`.
- **Sound.** A click is 60 ms of a decaying sine (1760 Hz, peak 0.5 accented; 1320 Hz,
  0.32 otherwise; 2 ms attack), centred, times `gainDb` (default 0). Deterministic.
- **Rendering.** `renderMetronome(doc, {countIn?, gainDb?, sampleRate?})` returns the
  clicks alone as a stereo buffer whose first sample is the count-in's start, for the
  player to mix under the score and to start `countInSeconds` early. `renderScore(doc,
{metronome: {countIn?, gainDb?}})` mixes them into the score after the master (the
  compressor and limiter never act on them) and, from the piece's start, puts the
  count-in before it; this is for an export the user asked to include the click in.
  Without `metronome` a render is exactly as before.
