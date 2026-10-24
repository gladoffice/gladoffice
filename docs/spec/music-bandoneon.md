<!-- SPDX-License-Identifier: Apache-2.0 -->

# Bandoneon reference fit

Only `bandoneon` changes in this revision. Its sustained spectral model is
`packages/music-core/models/reeds-bandoneon.bin`, loaded on demand and smaller than
50,000 bytes. It contains partial envelopes, never recorded audio or phases.
The author is `GPT 6.1 Sol xhigh`.

The owner chose dorhel's San Telmo market recording, Freesound item 90033. Its own
page states "Creative Commons 0" and links CC0 1.0. The source includes piano and
pedestrians. Only short, stable single-note stretches with a dominant harmonic
series, no new piano attack and little crowd energy may enter the corpus. The
external source folder records the precise cuts, harmonic clearance and duration.
Neither accompaniment nor crowd residual is synthesized as reed noise.

No San Telmo cut passed: other sustained pitches and piano remain in the
inspected candidates. The owner-approved fallback is [Cuarentena by Franco
Marenco](https://archive.org/details/aporee_52765_60284), whose own page says
"Usage Public Domain Mark 1.0". Four dominant-note sustain cuts retain 1.45 seconds:
33.50–33.75, 43.25–43.50, 46.60–47.15 (D4), and 48.90–49.30 (E-flat4).
They are highpassed at 60 Hz. Harmonic excess power accounts for 68.6–74.3 percent
of 100–6000 Hz excess energy; this is not studio SNR or proof of zero interference.
The drifting low tones around 19 seconds are rejected as traffic.

The reference constrains only a narrow, distant reed spectrum. Its arbitrary
sustain boundaries do not establish bellows attack or release. It cannot establish
matched dynamics, the full playable range, separate reed-rank levels or dry room
response. Repeated D4 spectra are combined by their median harmonic amplitudes;
neither room residual nor recorded phases ship. Unmeasured anchors at MIDI 36, 48,
60, 65, 72, 84 and 91 retain the previous procedural pulse/chamber spectrum and
octave-rank balance, normalized to the same RMS. All anchors interpolate in dB.
These anchors are acoustics priors, not claimed measurements. Cottingham's free-reed acoustics and the
Italian Bandoneon Academy's octave-rank description continue to inform the
bellows controls and octave-rank detuning. Scores are against the retained cuts,
not against a clean studio corpus.

Acceptance tests in `tests/instruments/reeds.test.ts`:

- `bandoneon decodes its model and renders deterministically`
- `bandoneon sounds octave reed ranks deterministically`
- `bandoneon holds its measured spectrum beyond the short reference cuts`
- `bandoneon tone and brightness controls change the rendered sound`
- `bandoneon detune moves the upper octave rank`

The existing family checks enforce tuning, sustained level, click-free release
and the 30 ms per note-second render budget. Parameter names remain unchanged.
The listening comparison uses the current HEAD export for `previous`, the same
reference cuts and loudness for `real` and `ours`, plus a generated phrase.
Reproduce it with the external `b-plan/instruments/demos/bandoneon.json` config.
Rebuild the corpus with `bun tools/analyze/bandoneon.ts corpus` and fit with
`bun tools/analyze/bandoneon.ts fit --refine`. Refinement visits the worst measured
pitch first, changes only five harmonic groups and retains a change only when
both mean envelope and MFCC distances improve over all four cuts. The score's
recording-dependent hiss floor and this very small corpus limit interpretation.
