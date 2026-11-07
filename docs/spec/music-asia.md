<!-- SPDX-License-Identifier: Apache-2.0 -->

# Asian plucked string realism

`koto`, `guzheng` and `pipa` use only the owner's approved CC0 references.
Recordings and corpus cuts remain outside the repository. Runtime data contains
only fitted string/body parameters or harmonic and noise envelopes, under 50 KB
per instrument, loaded through `Voice.data`.

The individual Freesound pages quote **"Creative Commons 0"**:

- Koto: Mondschein90, [Koto Hit, 175672](https://freesound.org/people/Mondschein90/sounds/175672/),
  explicitly made with DSK Asian DreamZ in FL Studio; and zacate,
  [The Koto, 714936](https://freesound.org/people/zacate/sounds/714936/), whose acoustic
  provenance is unspecified. Compare both and give the more acoustically plausible
  source greater weight; neither is a certified acoustic reference.
- Guzheng: Pufermufin,
  [LOVELY CHINESE GUZHENG PLUCKED, 396868](https://freesound.org/people/Pufermufin/sounds/396868/),
  Blue Spark and Blue Bluebird microphones through a Scarlett 6i6. Select plain
  plucks from the long technique session. Do not fit bends or repeated strokes as
  single notes.
- Pipa: selfdestructbutton,
  [lil pipa riff, 569572](https://freesound.org/people/selfdestructbutton/sounds/569572/),
  described as GarageBand. Fit the available attacks, body colour and decay;
  published-acoustics assumptions remain necessary outside its short phrase.

Single-note cuts start about 5 ms before attack, exclude the next pluck and use a
50 Hz highpass (40 Hz for the guzheng bass) against room rumble. There are no documented dynamic layers. Report the
selected note count and range, the same-corpus HEAD/after log-mel and MFCC distance,
data sizes and render cost. Compare a fitted commuted waveguide with spectral
resynthesis and retain the closer method. Existing controls keep their names and
units; no bend control is added for an ordinary plucked phrase.

Acceptance names in `packages/music-core/tests/instruments/asia.test.ts`:

- `koto decodes its recording fit and renders deterministically`
- `guzheng decodes its recording fit and renders deterministically`
- `pipa decodes its recording fit and renders deterministically`
- `Asian plucks change their body colour without moving the string pitch`
- `Asian pluck position changes the harmonic balance without moving the string pitch`
- `pipa wheel strokes vary with the event seed and remain repeatable`
- `pipa tremolo repeats plucks while the key is held and stops on release`
- `short reference cuts do not prematurely silence a held Asian pluck`

The external demo config is `b-plan/instruments/demos/asia.json`. Its previous
renderer is the owner's HEAD export at
`samples/head-export/9683441320/packages/music-core`, using the same preset name.
The output is `music-library/instrument-demos-v2/plucked/<preset>-{real,ours,previous,phrase}.mp3`.
The `real` filename means the approved reference, including the software/provenance
caveats above. It does not certify an acoustic recording.

## Result, 2026-10-24

All three presets retain spectral resynthesis: measured harmonic and noise envelopes,
partial phases, dispersion and beating. Body controls use the fixed-frequency modes;
register-loss estimates guide pitches outside the corpus. A per-key cents table corrects
the perceived pitch of the stiff partials without flattening their spectrum.

Short cuts continue beyond their last reliable envelope point with bounded measured
slopes and acoustic register-loss estimates. Their file endings never become a
measured damper closing. The residual noise fades by at least 60 dB/s. This prevents
held koto/pipa notes ending at the next pluck in the reference phrase; koto's
whole-corpus distance rises by 0.03 dB compared with the prematurely cut model.
Pipa tremolo re-excites the fitted pluck with event-seeded timing and strength variation.

Scores below are log-mel envelope dB / MFCC, lower is closer. Before and after use
the **same final corpus**. They measure the fitted notes, not independent held-out notes.

| Preset    | Corpus (one observed layer, labelled mf) | HEAD          | Shipped      | Fitted commuted trial | Runtime data                | Render ms/note-second |
| --------- | ---------------------------------------- | ------------- | ------------ | --------------------- | --------------------------- | --------------------- |
| `koto`    | 11 notes, MIDI 50–82                     | 8.52 / 42.37  | 3.87 / 15.51 | 5.27 / 23.35          | 4,849 + 565 = 5,414 bytes   | 15.11                 |
| `guzheng` | 15 notes, MIDI 38–74                     | 17.26 / 73.99 | 1.91 / 7.68  | 5.26 / 24.39          | 13,132 + 558 = 13,690 bytes | 18.51                 |
| `pipa`    | 5 notes, MIDI 59–69                      | 9.61 / 43.42  | 3.38 / 12.94 | 5.17 / 23.38          | 3,061 + 505 = 3,566 bytes   | 16.50                 |

Data sizes include the binary envelopes and JSON body/tuning data. Cost is the best
of five default middle-register renders at 44.1 kHz, on this loaded host, within the
family's 35 ms/note-second budget. The trial measures the spectral engine directly;
the shipped column includes the preset's tuning correction, level and release.

- Koto: ten zacate notes outweigh one short D3 from Mondschein90. The longer solo's
  variable tuning and isolated attacks are more plausible as an acoustic performance
  than the explicitly software-generated DSK melody; its actual provenance remains
  unknown. A4 is still the worst fitted note at about 5.0 dB. Adjacent-string tails,
  pitch movement and short cuts limit decay estimates and the upper register.
- Guzheng: selected the plain plucks in the first 133 seconds, excluding the overt
  presses, repeated attacks and sweeps. The cleaner C4 at 50.98 seconds replaced the
  contaminated one at 43.99 seconds. G4 is the worst remaining note, about 3.7 dB.
  Room/sympathetic tails remain; bends and genuine dynamic layers are uncalibrated.
- Pipa: five notes from the short GarageBand riff. The earlier E4 at 2.32 seconds
  replaced a later cut with a strong preceding-string tail. E4 and A4 remain about
  4.1 dB. There is no acoustic-authenticity claim, measured wheel-stroke corpus or
  measured dynamic layer; bass, treble and wheel technique retain acoustic assumptions.

`tests/instruments/asia.test.ts`: 46 passed with at most two workers. Package `tsc`
and scoped ESLint pass. Twelve sitar renders (four pitches, three velocities) are
sample-identical to HEAD. No new parameter names or labels are required.

Rebuild with `bun tools/analyze/asia.ts corpus`, then `fit`, then `compare`, from
`packages/music-core`; each accepts an optional preset name. The cut recipes are
tracked in that tool; original-file timestamps and item IDs are in each corpus index.
The fit searches the worst notes first over a small decay/noise grid and compares
the encoded candidate, preserving the lowest envelope distance.

The HEAD export has its own data cache, so the demo run preloads its disk loader:

```sh
bun --preload ../../../samples/asia-work/previous-data.ts \
  scripts/realism-demos.ts \
  ../../../b-plan/instruments/demos/asia.json \
  ../../../music-library/instrument-demos-v2
```

That external preload imports `src/synth/data-disk.ts` from the configured HEAD root
and calls `loadDataFromDisk()`. All 15 MP3 files (matched reference/current/HEAD notes
and current/HEAD phrases) were generated and probed; all three records are in the index.
