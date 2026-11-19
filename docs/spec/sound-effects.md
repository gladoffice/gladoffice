<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sound effects on slides

Owner request, 2026-10-23, before launch: slide transitions and animation effects can play a
sound, as in PowerPoint. Every sound is made by GladOffice's own synthesizer
(`packages/music-core`, docs/spec/music/synthesizer.md, Synthesizer) from a recipe: no audio file ships,
nothing is fetched. A deck keeps its sounds through PowerPoint, the HTML export and `.glad`.

## Sounds

101 sounds: the first 22 below, the useful ones of PowerPoint's built-in list, a few modern
interface sounds and three for the humour motion families (docs/spec/motion/families-and-choreographies.md, 3.12). `id` is what files and the
AI use; the label's artboard dictionary key is the label with the `|sound` context
(`Push|sound`: "Push" is also a transition), listed in `sound/labels.ts` `SOUND_LABELS`; the file name is the name
written into a PowerPoint file (PowerPoint's own for its built-ins, so PowerPoint's Sound
menu shows them by their usual name). Every sound has an author (`author` in the list, as
templates have `author` and pieces `meta.composer`): the recipe's writer: "GPT 6.1 Sol xhigh" for Applause, "Claude Opus 5.5" for the others.
Every sound is synthesized; five are analysed from reference recordings (Analysed recipes).

| `id`             | Label          | File name        | Length | What it is                                                                                    |
| ---------------- | -------------- | ---------------- | ------ | --------------------------------------------------------------------------------------------- |
| `applause`       | Applause       | `applause.wav`   | 3.2 s  | a fitted auditory texture of overlapping hand claps in a room                                 |
| `arrow`          | Arrow          | `arrow.wav`      | 0.6 s  | a short rising whoosh, then a wooden thunk                                                    |
| `breeze`         | Breeze         | `breeze.wav`     | 2.0 s  | soft filtered noise that rises and falls                                                      |
| `camera`         | Camera         | `camera.wav`     | 0.37 s | a digital SLR's shutter (Nikon D70S): fitted clicks                                           |
| `cash-register`  | Cash register  | `cashreg.wav`    | 1.7 s  | an antique register's keys and mechanism, then its bell ("ka-ching")                          |
| `chime`          | Chime          | `chime.wav`      | 2.0 s  | three bell tones, falling                                                                     |
| `click`          | Click          | `click.wav`      | 0.08 s | a dry tick                                                                                    |
| `coin`           | Coin           | `coin.wav`       | 0.6 s  | the two-note square-wave pickup                                                               |
| `drum-roll`      | Drum roll      | `drumroll.wav`   | 3.0 s  | a snare roll that grows, ending on a cymbal crash                                             |
| `hammer`         | Hammer         | `hammer.wav`     | 0.64 s | two hammer blows on a nail in wood                                                            |
| `laser`          | Laser          | `laser.wav`      | 0.5 s  | a falling zap                                                                                 |
| `push`           | Push           | `push.wav`       | 0.6 s  | a low swish with a soft bump                                                                  |
| `typewriter`     | Typewriter     | `typewriter.wav` | 1.6 s  | keys at an uneven pace, then the carriage bell                                                |
| `whoosh`         | Whoosh         | `whoosh.wav`     | 0.8 s  | a band of noise sweeping up and down                                                          |
| `wind`           | Wind           | `wind.wav`       | 2.4 s  | low gusting noise                                                                             |
| `pop`            | Pop            | `pop.wav`        | 0.15 s | a bubble pop: a fast falling sine                                                             |
| `page-turn`      | Page turn      | `pageturn.wav`   | 1.27 s | a page slid, its edge fluttering, then a light slap: paper texture with crinkle               |
| `sparkle`        | Sparkle        | `sparkle.wav`    | 1.2 s  | high bell partials in a quick random run                                                      |
| `success`        | Success        | `success.wav`    | 1.0 s  | a bright major arpeggio                                                                       |
| `boing`          | Boing          | `boing.wav`      | 0.9 s  | a spring: a wobbling falling tone                                                             |
| `record-scratch` | Record scratch | `scratch.wav`    | 0.7 s  | a vinyl scratch back and forth                                                                |
| `thud`           | Thud           | `thud.wav`       | 0.5 s  | a heavy impact: a sub-bass body, a 150-600 Hz wooden knock and a transient, lightly saturated |

Left out: PowerPoint's Bomb, Explosion, Suction and Voltage (rarely wanted, and loud), a
"tap" (the same as Click) and a "ding" (the same as Chime).

The other 79 are the SFX1 set (SFX1 below), listed after these 22.

Since 2026-11-18 the sounds are also a library with categories, search and an address of
its own, `#/sounds` (libraries.md, 4).

### How they are made

- `packages/music-core/src/sfx/ids.ts` is the list above (ids, labels, file names,
  lengths, authors) with no signal code, so the editor
  can import it cheaply. `src/sfx/recipes.ts` holds one recipe per sound, the 17 hand-made
  ones built from the synthesizer's primitives (sine and FM oscillators,
  PolyBLEP pulses, seeded noise, one-pole and state-variable filters, exponential
  envelopes). `@gladoffice/music-core/sfx` exports `renderSfx(id, sampleRate)` (mono
  `Float32Array`), `sfxWav(id)` and `sfxFromWav(bytes)`; the editor imports it lazily.
- **Deterministic:** each recipe's randomness comes from `mulberry32(hash32('sfx:' + id))`;
  a sound renders the same every time at a given rate. Renders are cached per id and rate.
- **Lengths** (the first 22): under 2.5 s, except Applause and Drum roll (at most 3.5 s).
- **Finishing**, the same for every sound but a loop (SFX1, Loops): a DC blocker (one-pole high-pass at 20 Hz), a
  2 ms raised-cosine fade-in and a 30 ms fade-out (15 ms for sounds under 0.2 s), then
  loudness normalisation: K-weighting as in ITU-R BS.1770 (its two filters, from the RBJ
  formulas at any rate), the loudest 400 ms window brought to −16 LUFS, with the peak held
  at −1 dBFS or below. A short sound (Click, Pop) reaches the peak ceiling before the target.
- **Thud on small speakers** (owner, 2026-10-23: inaudible on a laptop): besides its
  sub-bass body it has a wooden knock (150 Hz falling from 190 Hz with harmonics, noise
  resonances at 320 and 560 Hz), a short transient at 2.4 kHz and a gentle `tanh`
  saturation that lowers its crest so the knock comes through. `laptopLoudness` (a 4th-order
  high-pass at 200 Hz, then the loudness above) measures it at about −21 LUFS, as loud as
  the other sounds on a laptop, with about 30 % of its energy still under 120 Hz.
- **Files** (PowerPoint and the HTML export) are 22,050 Hz 16-bit mono WAV, as PowerPoint's
  own sounds are. `encodeWav` takes an optional `LIST/INFO` chunk, written after the data:
  `ISFT` "GladOffice" and `ICMT` `gladoffice-sfx:<id>`, so an imported file can be told
  to be GladOffice's sound `<id>` (`sfxFromWav`).

### Analysed recipes

Owner, 2026-10-23: five hand-made recipes (Applause, Camera, Cash register, Hammer, Page
turn) did not sound like the real thing. They were briefly replaced by CC0 recordings, then
(the same day, owner's decision) by recipes analysed from those recordings, so that no
recorded audio ships. The recordings are **reference recordings used for tuning** only:
not in the repository, not in the product.

| `id`            | Reference (recordist, CC0 1.0 or public domain as its page says)                                                                                               | Cut           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| (clap types)    | Joseph SARDIN, "Applause #1, #2, #3" (sparse clapping), BigSoundBank 1765, 1766, 1767, https://bigsoundbank.com/applause-1-s1765.html (and -2-s1766, -3-s1767) | every clap    |
| `applause`      | AudioSea, https://freesound.org/people/AudioSea/sounds/583130/                                                                                                 | 0.05-3.25 s   |
| `camera`        | Joseph SARDIN, "Trigger camera SLR type (Nikon D70S)", BigSoundBank 2394, https://bigsoundbank.com/trigger-of-camera-1-s2394.html                              | 0-0.37 s      |
| `cash-register` | kyles, https://freesound.org/people/kyles/sounds/452572/                                                                                                       | 32.25-33.95 s |
| `hammer`        | Julien_Matthey, https://freesound.org/people/Julien_Matthey/sounds/118341/                                                                                     | 0.85-1.49 s   |
| `page-turn`     | Joseph SARDIN, "Pages that turn #4", BigSoundBank 2211, https://bigsoundbank.com/pages-that-turn-4-s2211.html                                                  | 0.03-1.3 s    |

- **Method, reproducible:** `scripts/sfx-recordings.ts <sources> <out>` cuts and levels the
  downloaded sources (each sound's high-quality Freesound preview; kept on the owner's
  machine in `samples/sfx-refs/`) into reference WAVs; `scripts/sfx-models/build_models.py
<refs>` (Python with numpy) measures them and writes `src/sfx/models.ts`; `score.ts`
  measures how close a render is.
- **Models** (`src/sfx/modelled.ts`), all noise and sines from the sound's seeded PRNG:
  - _events_ (camera, hammer, cash register): the onsets where the 1 ms level jumps; for
    each half-octave band one decay (from a grid) and a level per onset, fitted to the
    band's envelope by non-negative least squares; bands 45 dB under the loudest dropped.
    The cash register's bell is measured partials (1720.6 and 1738.8 Hz, 4323.5 and
    4353.1 Hz, 7611 and 7629.8 Hz, each with its level, attack and decay), the mechanism
    fitted with the bell notched out.
  - _hand claps_ (`clapfit.py`, `clap.ts`, `claps.ts`): onset detection segments all
    148 claps (48 / 60 / 40). Each clap is measured for onset rise, broad cavity centre/Q,
    each cavity's filtered decay, direct decay, skin-noise colour and room decay. A shared 0.5–2 ms pressure excitation
    feeds two broad resonant filters, with a short skin-noise decay, a minimum-phase
    residual colour filter and measured early reflections. These recordings' fitted
    cavities are lower than the usual 0.8–3 kHz: 543/1180, 407/1062 and 555/972 Hz;
    Q is 1.58–7.20 (the resonators' amplitude decay is Q/(πf)). Per-type frequency
    variation is drawn from the measured distribution; contact timing varies by 10 %.
    No waveform or recorded impulse response is stored: colour coefficients are fitted
    filters, excited by fresh seeded noise. Six scoring rounds, then stopped.
  - _auditory texture_ (applause, `applausefit.py`, `applause.ts`): the reference passes
    through 30 ERB-spaced bands from 50 Hz to 10 kHz. The analysis measures envelope
    mean, variance, skew, kurtosis, cross-band correlations and power in 20 logarithmic
    modulation bands from 0.5–200 Hz, removing the overall 100 ms swell/fade before
    fitting. The compact approximation to [McDermott & Simoncelli (2011)](https://mcdermottlab.mit.edu/papers/McDermott_Simoncelli_2011_sound_texture_synthesis.pdf)
    uses a Gaussian copula: six shared random modulation processes (72.8 % of covariance)
    plus per-band residual processes, mapped through measured log-envelope quantiles.
    Those quantiles carry the heavy-tailed marginal statistics. This is a stochastic
    fit, not the original paper's complete iterative constraint solver. Fresh random
    phases replace the reference's timing; only its slow swell/fade is retained.
    A dense field of the new synthesized hand claps (320/s, with no person's repeated
    beat) supplies the carrier phase/contact structure, with a 0.55 s room. Its ERB
    envelopes are replaced by the fitted stochastic processes, and two offline gain
    corrections match the actual TypeScript render. Three scoring rounds, then stopped.
  - _texture_ (page turn): noise in half-octave bands whose levels follow the reference's
    per 10 ms; above 4 kHz the noise is sparse crinkle grains (1.5 ms) at the density
    measured per frame (micro-transients above 3 kHz), so the slide, the flutter of the
    edge and the slap keep their crinkle.
- `models.ts` holds the other four measurements. `claps.ts` and `applause-model.ts`
  hold the new clap filters and auditory texture parameters: 25,080 bytes as JSON,
  10,262 bytes gzip (25,303 bytes of TypeScript source). No audio is shipped.
  Three uncached local Bun renders of the 3.2 s sound took 0.85–2.49 s at 22.05 kHz
  (median 1.28 s), and 1.08–1.36 s at 44.1 kHz (median 1.32 s), on a busy machine.
  Subsequent previews use the existing per-rate render cache.
- Reproduce the analyses with Python (numpy, scipy, ffmpeg):
  `clapfit.py <refs> <scratch>` and `applausefit.py <refs> <scratch>`.
  `compare-claps.ts <scratch>` re-synthesizes every reference onset at its original level;
  `clapfit.py --calibrate <scratch>` fits the residual colour from the rendered spectrum.
  `compare.ts <refs> <scratch>` renders the shipped sounds;
  `applausefit.py --calibrate <refs> <scratch>` fits ERB gains to that TypeScript output.
  Individual measurements and full correlation/modulation matrices stay in scratch,
  outside the repository. `build_models.py` rebuilds the other four sounds and retains
  the separately tuned clap and applause tables.
- Listening comparisons live outside the repository in `music-library/sfx-demos/compare/`:
  `clap-{1765,1766,1767}-{real,ours}.mp3` preserve each reference's full onset timing;
  `clap-{real,ours}.mp3` contain nine varied claps. Applause uses `applause-{real,ours}.mp3`;
  the previous crowd render is retained as `applause-ours-v3.mp3`.
- **Score** (`score.ts`, the instrument tools' measure): after equal RMS, the
  loudness-weighted mean over frames of the RMS difference of the log-mel spectra
  (`envelope`, dB) and of the MFCC 1-12 distance (`mfcc`), frames floored 60 dB under the
  reference's peak; `texture` adds the RMS difference of the two mean log-mel spectra (dB),
  the timbre without the timing. Lower is closer.

Scores after this focused attempt (envelope dB / MFCC / texture dB, 2026-10-24).
The unchanged ear proxy counts peaks of the 2 ms RMS above 1 kHz, more than 6 dB
above the surrounding 20 ms. Applause: ours **15.31/s**, reference **12.19/s** (+25.6 %;
within ±30 %), texture **2.40 dB** (target ≤3). Earlier clappers: 36.56/s and texture
4.86 dB. No listening verdict is inferred from these metrics; owner A/B review remains
useful. Sparse-clap proxy values include quiet room reflections, so they are not clap
onset counts (the detector segments about 2.5 actual claps/s):

| Single-clap reference | Onsets | Envelope / MFCC / texture | Prominent peaks/s ours / real |
| --------------------- | ------ | ------------------------- | ----------------------------- |
| 1765                  | 48     | 4.38 / 21.32 / 0.96       | 5.86 / 15.90                  |
| 1766                  | 60     | 4.68 / 24.06 / 1.41       | 3.30 / 15.53                  |
| 1767                  | 40     | 4.68 / 22.94 / 1.08       | 7.90 / 15.47                  |
| Nine varied claps     | 9      | 5.00 / 26.10 / 2.33       | —                             |

| `id`                       | Analysed recipe                                 | Hand-made recipe before            |
| -------------------------- | ----------------------------------------------- | ---------------------------------- |
| `applause`                 | 6.08 / 26.83 / 2.40 (auditory texture)          | 6.5 / 31.6 / 4.1                   |
| `camera`                   | 4.49 / 20.13 / 2.81 (against the new reference) | 29.6 / 60.8 / 24.9 (old reference) |
| `cash-register`            | 6.68 / 30.20 / 4.79                             | 18.8 / 84.9 / 14.9                 |
| `hammer`                   | 4.68 / 22.91 / 3.09                             | 29.1 / 76.5 / 27.1                 |
| `clap` (nine varied claps) | 5.00 / 26.10 / 2.33                             | -                                  |
| `page-turn`                | 4.64 / 19.81 / 1.72 (against the new reference) | 16.7 / 63.4 / 12.9 (old reference) |

## SFX1: 79 more sounds

Owner approval, 2026-11-19: the package SFX1 (made by Dot, 2026-11-18) adds 79 synthesized
sounds for videos, slides and audio documents. Like the first 22 they are our own recipes,
pure TypeScript DSP on `dsp.ts` and the sound's seeded PRNG (Apache-2.0; no recording, sample, impulse
response or wavetable is used); author "GPT 6.2 Astra xhigh".

- **Where:** one module per sound, `packages/music-core/src/sfx/sfx1/<id>.ts` (it exports
  `info`, its row, and `recipe(sr, rng, seconds)`, the signature of `recipes.ts`), each with its
  unit test `<id>.test.ts`. The package's kit sits beside them unchanged: `sfx1/types.ts`,
  `sfx1/render.ts` (`renderSfx1`, the product's rendering), `sfx1/measure.ts` (the package's
  checks) and `sfx1/expect-sound.ts` (the tests' common expectations), and `sfx/loop.ts`.
- **The list:** `sfx1/ids.ts` holds the 79 rows (id, category, label, file name, length,
  `loop`, tags, author) with no signal code; `ids.ts` appends them to `SFX`, so every
  consumer of the list (the library, the Animate panel's menu, the Audio editor, the video
  sound lanes, the AI's ids, PowerPoint and HTML export) has them. A test keeps each module's
  `info` equal to its row. Ids, labels and file names are unique across all 101.
- **Rendering:** `renderSfx` takes an SFX1 sound's recipe from `sfx1/recipes.ts` (a map of the
  79 modules); the seed is `sfx:<id>` as for every sound. The recipes are in the same lazy
  `@gladoffice/music-core/sfx` module as the first 22, so nothing loads before a sound is
  previewed, inserted or played; `sfx-ids` stays data only.
- **Lengths:** a one-shot is at most 3.5 s; a loop 4 to 10 s.
- **Loops** (12, ids ending in `-loop`; `loop: true` in the row): `clock-tick-loop`,
  `rain-loop`, `wind-loop`, `waves-loop`, `stream-loop`, `crickets-loop`, `fire-loop`,
  `room-tone-loop`, `crowd-loop`, `cafe-loop`, `office-loop`, `city-loop`. A loop's recipe
  renders `seconds + LOOP_FADE` (0.25 s) and `seamless` folds the extra into the start with
  an equal-power crossfade, so its last sample runs on into the first. It is finished with
  `finishLoop` (`loop.ts`) instead of `finish`: the mean removed instead of the DC blocker,
  no fades, then the same −16 LUFS target and −1 dBFS ceiling, measured on the loop played
  twice. The seam check (`measure.ts` `loopSeam`): the step from the last sample to the first
  under 1.5 × the loop's own 99th-percentile step, the 50 ms either side of the join within
  6 dB in level and brightness, and neither end more than 12 dB under the loop.
- **Where a loop loops:** a loop sound added to a video's sound lane is a looped clip
  (`loop: true`): lengthened, it repeats (video.md, Audio tracks); the AI's `addAudioClip`
  makes it a loop too unless the op says `loop: false`, so it fills the video (video.md, AI). Elsewhere it plays once,
  at its length: the library's ▶ preview, a slide's transition or effect sound (PowerPoint's
  `stSnd loop` is not modelled, PowerPoint above), the Audio editor's insert (plain samples)
  and a new Audio document from the library. Not built: looping a slide sound until the next
  sound, or repeating a loop to a chosen length when inserting it into an Audio document.
- **New category `ambience`** (room tone, crowd murmur, café, office, city traffic), last in
  the library's rail (libraries.md, 4).
- **Names:** each label is an artboard dictionary key `<Label>|sound`, as for the first 22, in
  English; the other dictionaries hold the English text until a translation package
  replaces it (i18n.md, `tools/i18n-untranslated.mjs`). So does the category's name,
  `category_ambience`, in the library's own dictionary.

| `id`                 | Label              | Category    | Length     |
| -------------------- | ------------------ | ----------- | ---------- |
| `click-soft`         | Soft click         | interface   | 0.06 s     |
| `button-press`       | Button press       | interface   | 0.14 s     |
| `toggle-on`          | Toggle on          | interface   | 0.12 s     |
| `toggle-off`         | Toggle off         | interface   | 0.12 s     |
| `notification`       | Notification       | interface   | 0.7 s      |
| `message`            | Message            | interface   | 0.4 s      |
| `alert`              | Alert              | interface   | 0.9 s      |
| `confirm`            | Confirm            | interface   | 0.35 s     |
| `error`              | Error              | interface   | 0.45 s     |
| `warning`            | Warning            | interface   | 0.75 s     |
| `typing`             | Typing             | interface   | 2.5 s      |
| `key-press`          | Key press          | interface   | 0.1 s      |
| `swipe`              | Swipe              | interface   | 0.25 s     |
| `hover`              | Hover              | interface   | 0.08 s     |
| `level-up`           | Level up           | interface   | 1 s        |
| `delete`             | Delete             | interface   | 0.4 s      |
| `send`               | Send               | interface   | 0.45 s     |
| `whoosh-short`       | Short whoosh       | transitions | 0.4 s      |
| `whoosh-long`        | Long whoosh        | transitions | 1.6 s      |
| `whoosh-deep`        | Deep whoosh        | transitions | 1 s        |
| `swoosh`             | Swoosh             | transitions | 0.5 s      |
| `swish`              | Swish              | transitions | 0.25 s     |
| `rise`               | Rise               | transitions | 1.5 s      |
| `riser`              | Riser              | transitions | 3 s        |
| `drop`               | Drop               | transitions | 1.2 s      |
| `downlifter`         | Downlifter         | transitions | 2 s        |
| `impact`             | Impact             | transitions | 1.6 s      |
| `hit`                | Hit                | transitions | 0.5 s      |
| `reverse-swell`      | Reverse swell      | transitions | 1.5 s      |
| `glitch`             | Glitch             | transitions | 0.6 s      |
| `jingle-success`     | Success jingle     | music       | 1.6 s      |
| `fail-sting`         | Fail               | music       | 1.8 s      |
| `ta-da`              | Ta-da              | music       | 1.8 s      |
| `win`                | Win                | music       | 2 s        |
| `suspense-sting`     | Suspense           | music       | 2.5 s      |
| `harp-gliss`         | Harp glissando     | music       | 1.6 s      |
| `gong`               | Gong               | music       | 3.5 s      |
| `rimshot`            | Rimshot            | music       | 1.2 s      |
| `slide-whistle-up`   | Slide whistle up   | cartoon     | 1 s        |
| `slide-whistle-down` | Slide whistle down | cartoon     | 1 s        |
| `bonk`               | Bonk               | cartoon     | 0.4 s      |
| `zip-away`           | Zip away           | cartoon     | 0.5 s      |
| `wobble`             | Wobble             | cartoon     | 1 s        |
| `paper-crumple`      | Paper crumple      | objects     | 1 s        |
| `paper-rustle`       | Paper rustle       | objects     | 1.2 s      |
| `page-flip`          | Page flip          | objects     | 0.635 s    |
| `pen-click`          | Pen click          | objects     | 0.15 s     |
| `scribble`           | Scribble           | objects     | 1.4 s      |
| `bubble`             | Bubble             | objects     | 0.25 s     |
| `bubbles`            | Bubbles            | objects     | 1.5 s      |
| `cork-pop`           | Cork pop           | objects     | 0.5 s      |
| `coin-drop`          | Coin drop          | objects     | 1.4 s      |
| `coins`              | Coins              | objects     | 1 s        |
| `desk-bell`          | Desk bell          | objects     | 2 s        |
| `doorbell`           | Doorbell           | objects     | 2 s        |
| `door-knock`         | Door knock         | objects     | 0.9 s      |
| `door-close`         | Door close         | objects     | 0.9 s      |
| `footsteps`          | Footsteps          | objects     | 3 s        |
| `clock-tick-loop`    | Clock ticking      | objects     | 4 s (loop) |
| `phone-vibrate`      | Phone vibrate      | objects     | 1.4 s      |
| `zipper`             | Zipper             | objects     | 0.7 s      |
| `glass-clink`        | Glass clink        | objects     | 1.2 s      |
| `rain-loop`          | Rain               | nature      | 8 s (loop) |
| `wind-loop`          | Wind loop          | nature      | 8 s (loop) |
| `waves-loop`         | Waves              | nature      | 8 s (loop) |
| `wave-crash`         | Wave crash         | nature      | 3.5 s      |
| `stream-loop`        | Stream             | nature      | 6 s (loop) |
| `birdsong`           | Birdsong           | nature      | 3 s        |
| `bird-chirp`         | Bird chirp         | nature      | 0.6 s      |
| `crickets-loop`      | Crickets           | nature      | 6 s (loop) |
| `thunder`            | Thunder            | nature      | 3.5 s      |
| `thunder-distant`    | Distant thunder    | nature      | 3.5 s      |
| `fire-loop`          | Fire               | nature      | 6 s (loop) |
| `heartbeat`          | Heartbeat          | people      | 2.4 s      |
| `room-tone-loop`     | Room tone          | ambience    | 6 s (loop) |
| `crowd-loop`         | Crowd murmur       | ambience    | 8 s (loop) |
| `cafe-loop`          | Café               | ambience    | 8 s (loop) |
| `office-loop`        | Office             | ambience    | 8 s (loop) |
| `city-loop`          | City traffic       | ambience    | 8 s (loop) |

Acceptance (test names, music-core):

- `<id> passes the common sound checks and renders the same every time` (each of the 79
  recipe tests, with one check of the sound's own kind)
- `every SFX1 module's info is its row of the list`
- `ids, labels and file names are unique across the library`
- `every SFX1 sound renders through renderSfx with its length and a category of the library`
- `every loop is seamless and keeps its level across the join`
- `the loops are the twelve -loop sounds`
- `a loop sound becomes a looped clip on a video's sound lane` (artboard)

## Model

```ts
/** a built-in sound's id, or a sound brought by an opened file */
type EffectSound = SfxId | { name: string; src: string } // src: data:audio/wav;base64,…
interface Page {
  transitionSound?: EffectSound // plays when the page appears (with or without a transition)
}
interface ElementAnimation {
  sound?: EffectSound // plays when the effect starts
}
```

- The transition sound is the page's own field, as `advanceAfter` is: PowerPoint keeps both
  in `<p:transition>` and allows a sound without a transition.
- An imported sound keeps its file name and its bytes as a data URL; it is shown, played,
  saved and exported as it came. Nothing else creates one.
- **`.glad`:** both fields are optional. A string must be a known id; an object needs a
  `name` (a string of at most 200 characters) and a `src` that is a base64 `data:audio/`
  URL. A malformed sound is dropped when the file opens; the JSON Schema leaves both alone
  (it constrains only what decides whether a file opens).
- **Apply to all pages** copies the transition sound with the transition. A visual style never
  changes sounds. Auto-animate adds none.

## UI (Animate panel)

- **Page transition** section, under the transition's options: a **Sound** row: a dropdown
  with None (the default), then the 101 sounds sorted by their label in the UI language, and,
  when the page has an imported sound, that sound as "{name} (from the file)"; next to it a
  ▶ button that plays the chosen sound once (disabled for None). The row shows whether or
  not the page has a transition, in presentations (the document category of the Animate
  panel) and wherever a sound is already set. Picking is one undo step.
- **Effect parameters:** the same row for the edited effect, after Duration and Delay, for
  effects that start with the page or on a click (loops, hover and scroll effects have no
  sound).
- Picking a sound never plays it: **sounds never play while editing**, except the ▶ button.
  Canvas previews (picking an effect, Preview, Preview page) are silent.
- Under the row a small line names who made the chosen sound ("By Claude Opus 5.5"); the
  dropdown's tooltip says the same.
- Buttons and the dropdown show the pointer cursor; colours come from the theme tokens.
  Every string is a key of the artboard dictionary.

## Audio editor

The Audio editor inserts any of these sounds as an ordinary clip from its **Sound effects**
button's popover, and its AI, CLI and MCP do so with the `insertSound` op (docs/spec/audio.md,
Editor › Sound effects, and AI). The sound is rendered with `renderSfx` at the audio
document's rate; once inserted it is plain samples, with no link back to its id.

## Playing in Present

- The show plays a page's transition sound when the page appears going forward (a click, a
  key, Advance after, a link, a zoom), whatever the motion level (a sound is not motion).
  Going back shows the page finished, silent.
- An effect's sound plays when its step starts: its delay counted, in the automatic
  sequence or in its click group. A By Paragraph build plays it once, at its first
  paragraph; an effect on a group once, not per child; a chart build once. Loops, hover and
  scroll steps never play one. With the motion level off (the document's No animation, or
  the viewer's Motion setting) effects do not animate and play no sound
  (the show and the exported deck schedule none then); the transition sound still plays.
- The timeline gives the first step of an automatic or click effect its `sound` (a key: the
  id, or `file:` plus a hash of an imported sound's bytes). The player is not changed (its
  exported runtime has a 14 KB budget): the show and the exported deck schedule each
  sounding step of the group they start, at its delays summed as the player sums them
  (`stepSounds`), and drop what is pending when the page changes.
- **Mute:** the show's toolbar has a Mute toggle (`aria-pressed`, a speaker icon) next to
  the show tools; the choice lasts for the session. Muted, nothing is played or rendered.
- Audio: one `AudioContext`, made when the show first plays a sound (the show starts from a
  click, so it may play). Built-in sounds are rendered at 48 kHz whatever the context's
  rate (the context resamples them), once a session, and kept as `AudioBuffer`s. Imported
  sounds are decoded with `decodeAudioData`. Sounds overlap; nothing stops a sound early.
  A sound that would start more than 500 ms after its moment is dropped, not played out of
  sync.
- **Ready before they play:** a page's sounds and the next page's are made ready when the
  page is shown (rendered in idle time, the sound code loaded only then): in the editor
  (the page on the canvas, so the first page of a show is ready before it starts), in
  Present, in the presenter view and in a video's preview (a scene and the next one). A
  show never renders every sound of a deck at once when it starts, so a page's first
  sound meets the 500 ms rule. A document without sounds loads none of it.
- **Presenter view** (editors/presentation.md, Presentation › presenter view) plays the same sounds,
  each once: in the audience window while it is open (the `AudioContext` is made in that
  window), else in the presenter view, never in both; its toolbar has the same Mute
  toggle. Media play commands sound only in the audience window while it is open.

## PowerPoint

Mapping (ECMA-376 Part 1, 19.5.73 `snd`, 19.5.94 `sndAc`, 19.5.81 `subTnLst`, 19.5.71
`sndTgt`; as PowerPoint writes them):

- **Transition:** inside `<p:transition>`, after the effect:
  `<p:sndAc><p:stSnd><p:snd r:embed="rIdN" name="applause.wav"/></p:stSnd></p:sndAc>`. In
  an `mc:AlternateContent` transition both the Choice and the Fallback carry it. A sound
  without a transition writes a `<p:transition>` holding only the sound.
- **Effect:** in the effect's own `<p:cTn presetClass=…>`, after its `childTnLst`:

  ```xml
  <p:subTnLst><p:audio><p:cMediaNode showWhenStopped="0">
    <p:cTn id="9" display="0" masterRel="sameClick">
      <p:stCondLst><p:cond evt="begin" delay="0"><p:tn val="5"/></p:cond></p:stCondLst>
      <p:endCondLst><p:cond evt="onStopAudio" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>
    </p:cTn>
    <p:tgtEl><p:sndTgt r:embed="rIdN" name="applause.wav"/></p:tgtEl>
  </p:cMediaNode></p:audio></p:subTnLst>
  ```

  (`5` is the effect's cTn id; ids stay unique in the slide's timing tree). An effect that
  becomes several PowerPoint effects (By Paragraph, a chart build) carries it on the first.

- **Media:** the WAV is a part `ppt/media/soundN.wav` (`N` after the highest media number),
  `<Default Extension="wav" ContentType="audio/wav"/>`, and a slide relationship of type
  `…/officeDocument/2006/relationships/audio`. Bytes equal to a media part already in the
  package reuse it, and an existing audio relationship to it is reused.
- **Import:** the first `<p:snd>` of a slide's transition and the `<p:sndTgt>` of each main
  sequence effect (in the engine's effect order) are read with their relationship's bytes.
  A WAV that names itself GladOffice's sound (`sfxFromWav`) becomes that id; any other is
  kept as `{ name, src }`. `p:endSnd` (stop the previous sound) and `stSnd loop` are not
  modelled: an untouched slide keeps them, a rewritten one drops them.
- **Saving onto the original deck:** an unchanged transition, sound and timing leave the
  slide's bytes alone. A changed transition or sound rewrites `<p:transition>`; a changed
  effect or effect sound rewrites the timing and then the effect sounds: every sound
  `subTnLst` in the main sequence is removed and the current ones are written.
- Everything is written in `packages/pptx-artboard` (`sounds.ts`); no engine package changes.

## HTML export

- A deck's HTML export writes each sound it uses once to `sounds/<id>.wav` (an imported one
  to `sounds/file-<hash>.<ext>`, its type's extension), gives the runtime `SOUNDS` (key → path) and each slide its
  `data-sound`. The page plays a slide's sound when it appears going forward and an
  effect's sound when its step starts (the same schedule), with `new Audio(path)`.
- **After a user gesture only:** nothing plays until the viewer has clicked, pressed a key
  or touched the page, so the first slide at load is silent and no browser blocks or warns.
- Websites, apps and designs carry no sounds.

## Video export

The video export (WebCodecs through Mediabunny, docs/spec/editors/design-animation.md, Video and animated GIF
export) writes the sounds into the video's sound track as the show plays them
(docs/spec/video.md, section 4):

- `export/video/audio-plan.ts` (pure) lists every sound on the video's clock: a page's
  `transitionSound` at the page's start (the first page's too, as the show plays it going
  forward), each effect sound at its step's start (automatic steps by their delays, click
  builds at the plan's click times; a step after a scene's end plays nothing), clips with
  a Play command while they play (a Pause keeps the place, a Stop goes back to the start,
  the page's end stops them; a page's background music is such a clip, at its volume and
  loop) and a video document's audio clips (only when every scene is exported, in order:
  they are on the whole video's clock).
- `export/video/audio-read.ts` reads each source once (built-in sounds rendered by
  `@gladoffice/music-core/sfx` at 48 kHz, files decoded by the browser at 48 kHz,
  `@gladoffice/audio-core` resampling any other rate); `audio-mix.ts` places each sound
  with its volume, linear fades, trim and loop, soft-limits the sum below 0 dBFS and cuts
  it at the video's end. The mix is made a second at a time as the encoder takes it.
- The encoder writes AAC in MP4 when `AudioEncoder.isConfigSupported` accepts it, else
  Opus (MP4 or WebM); no audio encoder is bundled. Without either, with MediaRecorder and
  for a GIF the file has no sound and the notice says so; a sound that cannot be decoded
  is left out and named in the notice (a video clip without sound is not named).
- The Export dialog's **Sound** (Video only) is on when the document has any sound.

## AI

- `setTransition` takes `sound`: an id, or `null` for none (with `effect: "none"` a page
  can have a sound and no transition). `addAnimation` and `setAnimation` take `sound` the
  same way. Unknown ids are rejected with the list.
- `design read` shows a page's `transitionSound` and an effect's `sound` as the id, or an
  imported one as `{ name }` (never its bytes).
- `guide animation` lists the sound ids.

## Later: `.gladsound` documents

Owner decision (2026-10-24), after launch, not built:

- Sound effects become declarative JSON documents, `.gladsound`, made of building
  blocks that `music-core` interprets: oscillators, noise, bells and partials, measured
  band envelopes, filters, envelopes, repeats with seeded randomness, and reverb.
- **No executable code.** A `.gladsound` holds data only, never JavaScript: opening
  someone else's script would run arbitrary code.
- The built-in recipes are rewritten in this form. Users open one, tweak it, save it
  as their own sound and use it in Slides.
- The music editor opens a `.gladsound` in a sound view (waveform, layer list,
  parameter sliders, play, export WAV), not on a staff. Later still: an effects track in
  a song that triggers sounds on beats.

## Acceptance (test names)

- `sfx every sound renders deterministically` (music-core)
- `a synthesized hand clap has a sharp broadband onset, a short body and little bass`
- `previewing applause produces a room texture with the measured prominent clap density`
- `sfx every sound is short and lasts its listed length`
- `sfx every sound peaks under -1 dBFS, is normalised to the common loudness, has no DC
offset and fades in and out without a click`
- `every sound has an author`
- `the thud is clearly audible on laptop speakers and still heavy`
- `sfx wav files say which GladOffice sound they are`
- `a glad file keeps transition and effect sounds and drops malformed ones`
- `apply to all pages copies the transition sound`
- `the timeline gives an effect's first step its sound and loops none`
- `the steps of a group sound as they start, their delays summed`
- `the sound menu lists none and every sound sorted by label` (component)
- `the preview button plays the chosen sound and picking plays nothing` (component)
- `the show plays the transition sound going forward, not back, and not when muted`
- `a page's sounds and the next page's are rendered when it is shown, in idle time`
- `a show readies the sounds of the page it shows and the next, not the whole deck at once`
- `the player renders built-in sounds at 48 kHz whatever the context's rate`
- `a sound more than 500 ms late is dropped`
  (component)
- `slide ops set and clear transition and effect sounds`
- `a transition sound exports as p:sndAc with an embedded wav and its file name`
- `an effect sound exports in the effect's subTnLst with a fresh cTn id`
- `transition and effect sounds round-trip through PowerPoint`
- `an imported sound keeps its bytes and name through import, save and export`
- `a deck with sounds passes the OOXML schema check`
- `the deck HTML export carries the sounds it uses and plays them only after a gesture`
- E2E, Chromium (written, not yet run): `the sound menu previews a sound and the show has a
mute toggle` (`e2e/web/slide-sounds.spec.ts`)
