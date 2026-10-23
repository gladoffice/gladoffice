<!-- SPDX-License-Identifier: Apache-2.0 -->

# Keys and mallets realism

The seven voices in `keys.ts` are synthesized from measured partial envelopes and
shaped noise. No recording or excitation waveform ships. Each instrument's parameter
file is loaded on demand and stays below 50 KiB. Mallet modes have independently
measured frequencies and decay envelopes, including inharmonic modes; dynamics blend
the measured soft, medium and hard strikes. Pitch interpolation follows the measured
registers. The vibraphone retains its motor depth and rate controls.
`decay` is a multiplier of the measured envelopes after 35 ms (default 1),
`brightness` shifts the measured dynamic layers, and `noise` scales the measured
mallet or mechanism residual. The motor defaults to off, as in the Iowa reference.

The harpsichord uses the same measured envelopes as harmonic cycle tables, generated
with repeatable quill phases and interpolated over time. The generated cycles are
cached weakly with their decoded model note. Mallets retain their free
mode frequencies. Four bandpass excitation filters pool the twelve measured noise
bands by power; their contact tail follows `attack`. This keeps the ringing in the
measured modes. Neighbouring bars left ringing in a chromatic run are excluded from
the played bar's fundamental region. Every model note includes its measured
fundamental, even when it is too broad to pass the spectral prominence threshold.
The xylophone retains all twelve spectral residual bands, omitting bands more than
45 dB below its strongest mode, to preserve the hard-rubber strike and its short ring.

References are University of Iowa MIS for marimba (yarn), xylophone (hard rubber),
vibraphone (pedal down) and glockenspiel (plastic, sounding pitch); VCSL Italian
harpsichord (CC0); and individually verified CC0 celesta and music box recordings.
Recordings, source pages and licence quotations stay outside the repository in
`samples/iowa/` or `samples/free/`. Analysis is reproducible with
`tools/analyze/keys.ts <corpus> 1`; `--notes 54,57` refits selected pitches in the
existing model. The format is GKM1: time grid, band centres, note/dynamic, modal
frequency ratios and whole-dB modal/noise envelopes. No phases or PCM are stored.

Playback ranges are sounding MIDI pitches: marimba 36–96, xylophone 65–108,
vibraphone 48–89, glockenspiel 72–112, celesta 60–108, music box 60–108 and
harpsichord 29–89. Outside recorded registers the end model is transposed.

Acceptance tests in `tests/instruments/keys.test.ts`:

- `harpsichord decodes its parameter model and renders the selected note deterministically`
- `celesta decodes its parameter model and renders the selected note deterministically`
- `musicBox decodes its parameter model and renders the selected note deterministically`
- `vibraphone decodes its parameter model and renders the selected note deterministically`
- `marimba decodes its parameter model and renders the selected note deterministically`
- `xylophone decodes its parameter model and renders the selected note deterministically`
- `glockenspiel decodes its parameter model and renders the selected note deterministically`
- `muting mallet noise preserves the tuned fundamental`
- `vibraphone tremolo modulates the level at tremoloRate`
- `marimba decays faster than vibraphone`
- `xylophone is brighter than marimba`
- `marimba treble bars decay faster and a harder mallet adds the fourth partial`
- `harpsichord coupler adds an octave string with little velocity sensitivity`
- `celesta, musicBox and glockenspiel reproduce their measured inharmonic modes`
- `every playable semitone retains its tuned fundamental with finite output and a silent tail`
- `releasing a key damps every instrument and long holds stop within ten seconds`
- `parameter endpoints produce finite bounded notes without clicks`

The family budget stays 30 ms per rendered note-second. Scores compare every corpus
note against the real recording, RMS matched, using the existing 3 s log-mel/MFCC
metric; these are fits to the reference corpus, not independent listening validation.
