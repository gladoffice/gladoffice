<!-- SPDX-License-Identifier: Apache-2.0 -->

# Measured orchestral percussion

This pass owns `percussion.ts`, its modal helper and analysis tool, three model files
and `tests/instruments/percussion.test.ts`. Gong is unchanged. No audio ships: only
modal frequencies, level envelopes and noise envelopes, under 50 KB per instrument,
loaded through `Voice.data`.

Taiko uses the CC0 Singapore Wind Symphony live recording to measure its low head,
body boom and stick attack, with `tools/analyze/bands.ts taiko percussion-taiko
--modes 3 --max-hz 700 --highpass 25`. Three prominent modes settle at 291, 439 and
593 Hz. `pitch` defaults to the measured 291 Hz and spans 50-360 Hz; it transposes
both the modes and diffuse spectrum. Overlapping strokes and room reflections limit
how well this ensemble recording identifies one isolated drum, particularly a large
bass taiko. The old assertion that 80% of its energy lies below 150 Hz did not describe
this recording; the pitch-control test now measures the audible frequency shift.

Timpani uses spt3125's CC0 64 cm drum, yarn mallet, centre strike. Measured levels,
decays and contact spectrum are retained. Five pitched modes use ratios 1, 1.50,
1.98, 2.44 and 2.94; the principal is exactly the played note. Short axisymmetric
modes retain their measured ratios. `strike` is radius divided by head radius: 0 is
the measured centre; default 0.75 models the normal playing position. The position
response is an estimate, not a second measured recording. The first overtone has a
nodal circle about a quarter of the way out; between there and about 0.73 the estimate
would turn negative, so that mode stays a faint -60 dB instead (every `strike` from 0 to
0.9 renders finite sound). Report both default and centre scores.

Steelpan uses Jack Learman's real Trinidad pan recordings (Unlicense/public domain).
Modal envelopes and stick noise are measured across pitch and dynamics; the principal,
octave and twelfth are tuned. Eight modal frequencies use the harmonic series; the
measured frequencies still determine which recorded peaks supply their envelopes.
The fundamental is raised when an overtone would mask the intended note. Diffuse
noise keeps its measured contact spectrum, then decays with a 0.12 s T60 after 40 ms;
retaining the complete residual produced octave errors in soft high notes. The full
residual measured 5.29 dB / 23.97, but did not pass the pitch requirements.

Acceptance tests:

- `taiko data decodes and renders deterministically`
- `timpani data decodes and renders deterministically`
- `steelpan data decodes and renders deterministically`
- `timpani strike position changes the centre thud into a pitched edge stroke`
- `timpani has its five tuned membrane modes`
- `timpani renders finite sound at every strike position, including halfway to the edge`
- `steelpan rings with tuned octave and twelfth partials`
- Existing pitch, level, release, decay, finite-range and 25 ms per note-second checks
  remain in `percussion.test.ts`.

Exact licence quotations and provenance live outside the repository in
`samples/free/{taiko,timpani,steelpan}/SOURCE.txt`. Comparisons are written to
`music-library/instrument-demos-v2/percussion/` outside the repository.

The modal analyser is `tools/analyze/percussion.ts timpani|steelpan`; its `corpus`
mode imports the independently licensed steelpan files listed in the external
`selected.json`. Envelopes are stored as half-dB parameter bytes in base64, never PCM.
Data sizes: taiko 2,677 bytes, timpani 1,128 bytes, steelpan 46,317 bytes. Rendered noise
and every modal oscillator remain procedural and deterministic.

The only new public parameter is timpani `strike` (label: **Strike position**), range
0-0.9, step 0.01, default 0.75. All three brightness defaults are 0.5, the measured
spectrum. The compact modal model is loaded on demand; one transposed band grid per
source replaces its previous pitch grid, so coefficient caching cannot grow with a
score's note count.

Corpus distances (envelope dB / MFCC; lower is closer):

| Preset                            | Before        | After        | Notes |
| --------------------------------- | ------------- | ------------ | ----- |
| taiko                             | 12.93 / 51.54 | 5.85 / 20.96 | 6     |
| timpani, normal playing position  | 10.59 / 55.53 | 8.26 / 40.21 | 3     |
| timpani, recorded centre position | 10.59 / 55.53 | 3.80 / 20.57 | 3     |
| steelpan                          | 10.65 / 46.32 | 6.25 / 28.27 | 69    |

The normal-position timpani score compares a different strike position against the
centre reference; it is intentionally reported separately. The steelpan's upper
register remains the largest error (mf MIDI 82: 12.26 dB); coupled and split modes
are approximated by tuned partials and a diffuse transient. Notes above MIDI 83
extrapolate the highest measured register.

Steady Node CPU cost (best of eight after warmup on the shared host): approximately
12, 23 and 15 ms per note-second for taiko, timpani and steelpan. Wall-clock timing
checks remain sensitive to the host's concurrent jobs; retain their 25 ms threshold.
