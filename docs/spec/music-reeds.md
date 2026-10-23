<!-- SPDX-License-Identifier: Apache-2.0 -->

# Reed instruments

The realism revision belongs to `src/synth/instruments/reeds.ts`. No recordings ship.
Accordion and Highland bagpipe use CC0 recordings, reduced to harmonic
envelopes in on-demand model files, with procedural musette beating and drones.
Bandoneon uses an additive free-reed model when no verifiable CC0/public-domain
acoustic single notes are available. Its two sounding ranks are an octave apart,
following the instrument construction described by the Italian Bandoneon Academy;
pressure-dependent reed attacks follow Cottingham's free-reed acoustics. These
principles do not constitute a measured bandoneon spectrum.

Recordings, item-page licence quotes and corpus preparation stay outside the
repository in `samples/free/{accordion,bagpipe}/` and `samples/notes/`.
Each model must remain under 50 KB and rendering under 30 ms per note-second.

Acceptance tests in `tests/instruments/reeds.test.ts`:

- `accordion decodes its model and renders deterministically`
- `bagpipe decodes its model and renders deterministically`
- `bandoneon sounds octave reed ranks deterministically`
- `accordion has stronger musette beating than bandoneon over half a second`
- `bagpipe drones sound below 250 Hz throughout a held top chanter note`
- `bagpipe drone pitch follows its tonic independently of the chanter`
- `accordion holds interpolated notes beyond their reference durations`
- `bellows swell grows the free reeds after their initial attack`

The listening comparison is generated with `scripts/realism-demos.ts` and the
external `b-plan/instruments/demos/reeds.json` config. Scores compare matching
notes and loudness over the entire reference corpus. Sparse pitch coverage,
recording tuning, and unavailable references must be disclosed with the results.

## References and preparation

- Accordion: Jeff Stauffer, Hohner button accordion, November 2023; processing by
  michael02022, FreePats Button Accordion HN 2024-03-29.
  <https://freepats.zenvoid.org/Organ/accordion.html> states: "Published under the
  terms of the Creative Commons CC0 1.0 public domain dedication."
  The 17 main FLAC files (not the release-only files) use the SFZ's MIDI key centres,
  47–79. The corpus highpasses at 40 Hz and trims to 5 ms before onset. The recorded
  tuning is retained in the reference; synthesis uses equal temperament.
- Bagpipe: IowaSpaceWizard's Great Highland bagpipe samples,
  <https://freesound.org/people/IowaSpaceWizard/packs/29644/>. Every downloaded item
  page states "Creative Commons 0": 527268, 527269, 527270, 527272, 527273, 527274,
  527275, 527276, 527277, 527278. The original uploader expressly notes that the
  chanter was not tuned. These are high-quality MP3 previews of acoustic recordings;
  the author's MIDI demo, 527271, is excluded.
  Nine chanter notes are highpassed at 60 Hz, trimmed to onset, and limited to 4.5 s.
  MIDI numbers 68, 71, 73, 75, 76, 78, 80, 81, 83 are assigned from measured concert pitches,
  not the traditional Highland fingering names. `bagpipe-chanter` fits the chanter;
  `bagpipe` compares it over the separately recorded real drones (item 527270,
  seconds 10–14.5), mixed at 0.6 of the chanter's first-half-second RMS. The reference
  is explicitly a mix of two real recordings, not a simultaneous performance.
  `reeds-drones.json` contains the RMS-normalised amplitudes of 32 harmonic bands
  around multiples of 122.35 Hz, measured over seconds 5–20 of the drone recording.
  The synthesis generates those harmonics at `pitch - 24` MIDI; it ships no cycles.
- Bandoneon: no verified CC0/public-domain acoustic single-note corpus found.
  Fupicat's CC0 WinBandoneon jingle does not establish an acoustic source and is
  excluded. [Cottingham (2011)](https://doi.org/10.1063/1.3563819) informs the
  airflow-gating model; the [Italian Bandoneon Academy](https://www.accademiaitalianadelbandoneon.it/specifiche-tecniche?lang=en)
  describes the octave-separated steel reeds. No recordings or text from those
  publications are redistributed.

Fit with `bun tools/analyze/reeds.ts accordion` and `bun tools/analyze/reeds.ts bagpipe`.
The corpus has one observed dynamic per instrument; no additional dynamics are
claimed. Musette sidebands are generated from the played pitch and `detune`, and
bandoneon retains `detune` as the small offset of its upper octave. Existing control
names are reused. Bagpipe `pitch` defaults to MIDI 71 (bass drone MIDI 47) to match
this chanter's concert register; its parameter range is 48–83.

## Rendering

The shared spectral decoder and pitch/dynamic interpolation feed 1,024-point Fourier
tables, generated with the shared inverse FFT from the measured harmonic amplitudes
at each envelope knot. The voice crossfades these tables over time. They are calculated
at runtime and contain no recorded cycles. Each model caches only its last generated
note, replacing that entry when pitch, dynamic or sample rate changes. The model itself
contains no tables. Recorded tonal residuals are excluded instead of being rendered as
broadband noise; this gave a closer accordion match and avoids the full spectral noise
engine's cost. Release uses the existing release control. Envelopes hold after each
source note's own sustain knot when interpolating neighbouring reference pitches.

Generate the drone amplitudes with `bun tools/analyze/reeds.ts drones` from the external
CC0 drone file. No new parameter names need translation.
