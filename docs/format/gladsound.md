<!-- SPDX-License-Identifier: Apache-2.0 -->

# The `.gladsound` format (schema 1)

A `.gladsound` file says how a sound effect is made: a click, a whoosh, a bell. It is a short
JSON file with a list of layers, and GladOffice's synthesizer renders it. It holds data only:
no script, no recording and no address, so opening one runs nothing and fetches nothing.

|               |                                          |
| ------------- | ---------------------------------------- |
| Extension     | `.gladsound`                             |
| Media type    | `application/vnd.gladoffice.sound+json`  |
| Encoding      | UTF-8 JSON (a leading byte order mark is ignored) |
| Version field | `"schema": 1` and, for a file that uses what a minor version added, `"minor"` (this version is 1.0) |
| JSON Schema   | [gladoffice.com/schema/gladsound.json](https://gladoffice.com/schema/gladsound.json) (pinned: [gladsound-1.0.json](https://gladoffice.com/schema/gladsound-1.0.json)) |
| Reader, writer | `readSoundFile`, `writeSoundFile` (`packages/music-core/src/sfx/sound-file.ts`) |

**Status: final.** Changes are additive from this version on. How the app uses the format is in
[docs/spec/sound-effects.md](../spec/sound-effects.md), `.gladsound` documents.

## A minimal file

```json
{
  "format": "gladsound",
  "schema": 1,
  "layers": [
    {"recipe": "tone", "params": {"freq": "A5", "decay": 0.1}}
  ]
}
```

One short sine at 880 Hz that dies away.

## A fuller one

```json
{
  "format": "gladsound",
  "schema": 1,
  "meta": {"title": "Dropped coin", "authors": [{"name": "Ada"}], "license": "CC0-1.0"},
  "seconds": 1.2,
  "seed": 7,
  "layers": [
    {
      "recipe": "bell",
      "params": {"freq": 2400, "decay": 0.12},
      "repeat": {"count": 5, "every": 0.16, "jitter": 0.4, "stepDb": -5, "varyCents": 30}
    },
    {
      "recipe": "noise",
      "gainDb": -18,
      "params": {"filter": "high", "freq": 5000, "decay": 0.01}
    }
  ]
}
```

A small bell that bounces five times, each time softer, and a scratch of noise as it lands.

## The file

| Key          | Value |
| ------------ | ----- |
| `format`     | always `"gladsound"` |
| `schema`     | the major version, `1` |
| `minor`      | optional; the minor version, a whole number (absent: 0) |
| `meta`       | optional; the common metadata ([README.md](README.md), Common metadata) |
| `seconds`    | optional; the sound's length, 0.005 to 30. Absent: to the end of its last layer, 30 at most |
| `loop`       | optional; `true` for a sound that is played round: what passes its end sounds on at its start |
| `seed`       | optional; a whole number 0 to 4294967295 (absent: 0). All noise and variation come from it, so a file gives the same samples every time |
| `layers`     | 1 to 32 layers (below), heard together |
| `extensions` | optional; an object for data of other programs |

The sound is mono. Its loudness is not in the file: the sum of the layers is brought to −16 LUFS
(its loudest 400 ms), with no sample above −1 dBFS and, unless it is a loop, its ends faded (2 ms in,
30 ms out). Where the sound is used sets how loud it plays there.

Write `format` first: a program tells the file by it from its first 1,024 bytes.

## A layer

| Key      | Value |
| -------- | ----- |
| `recipe` | `tone`, `noise`, `pluck`, `bell`, `impact` or `tick` (below) |
| `at`     | optional; seconds from the sound's start, 0 to 30 (absent: 0) |
| `gainDb` | optional; the layer's peak against the other layers', −60 to 12 dB (absent: 0) |
| `params` | optional; the recipe's parameters, those that are not its defaults |
| `repeat` | optional; the layer more than once (below) |

`repeat`:

| Key         | Value |
| ----------- | ----- |
| `count`     | how often in all, 1 to 200 |
| `every`     | seconds from one to the next, 0.001 to 30 |
| `jitter`    | optional; 0 to 1: each may move by up to this part of half of `every`, either way |
| `stepDb`    | optional; dB added with each, −24 to 24 (an echo is negative) |
| `varyDb`    | optional; each is up to this many dB louder or softer, 0 to 24 |
| `varyCents` | optional; each is up to this many cents higher or lower, 0 to 2400 |

All the layers' hits together may take at most 300 seconds of sound to make.

## Recipes

Times are seconds. A frequency is Hz from 20 to 20000, or a string: a note name (`"A4"`, `"C#5"`,
`"Bb3"`) or a MIDI number (`"69"`).

Every recipe has `attack` (a smooth rise, 0 to 10), `length` (0.005 to 20) and `release` (a smooth end
inside `length`, 0 to 2).

| Recipe   | What                                         | Parameters (default) |
| -------- | -------------------------------------------- | -------------------- |
| `tone`   | a sine or a stack of harmonics, with a glide | `freq` 880, `toFreq` (as `freq`), `glide` (as `length`), `curve` `"exp"`, `harmonics` [1], `attack` 0.005, `decay` 0.25, `length` (attack + 5·decay; 1 without decay), `release` 0.01, `vibratoHz` 0, `vibratoCents` 0, `amHz` 0, `amDepth` 0 |
| `noise`  | noise through a filter that may move         | `filter` `"band"`, `freq` 1000, `toFreq` (as `freq`), `glide` (as `length`), `curve` `"exp"`, `q` 1.5, `attack` 0.005, `decay` 0.15, `length` (as `tone`), `release` 0.01, `amHz` 0, `amDepth` 0 |
| `pluck`  | sines that die away, each in its own time    | `freq` 523.25, `partials` [[1, 1, 0.28], [3.93, 0.35, 0.05], [9.2, 0.12, 0.02]], `attack` 0.002, `length` (attack + 5·longest), `release` 0.01 |
| `bell`   | sines at uneven ratios, the higher ones shorter | `freq` 880, `ratios` [1, 2.76, 5.4, 8.93], `amps` [1, 0.6, 0.35, 0.2], `decay` 0.9, `attack` 0.002, `length` (attack + 5·decay), `release` 0.02 |
| `impact` | a falling low sine and a burst of noise      | `freq` 90, `toFreq` 38, `pitchDecay` 0.09, `decay` 0.26, `noiseLow` 1200, `noiseHigh` 12000, `noiseDecay` 0.07, `noiseLevel` 0.5, `attack` 0.001, `length` (attack + 5·the longer decay), `release` 0.02 |
| `tick`   | a very short sine and noise                  | `freq` 3000, `decay` 0.004, `noiseLow` 2500, `noiseHigh` 10000, `noiseDecay` (as `decay`), `noiseLevel` 0.5, `attack` 0.0005, `length` (attack + 8·the longer decay, 0.02 at least), `release` 0.003 |

- `decay` (0 to 30) is a time constant: the level is e^(−t/`decay`) after the attack; 0 holds it.
- `glide` (0 to 10) is how long the frequency takes from `freq` to `toFreq`, then it stays. `curve` is
  `"linear"` in Hz, `"exp"` even in octaves, or `"smooth"`, which starts and ends gently.
- `harmonics`: the levels, 0 to 1, of harmonics 1, 2 and so on; at most 16.
- `partials`: at most 16 of [ratio to `freq` 0.1 to 40, level 0 to 1, time constant 0.001 to 30].
- `ratios` and `amps`: at most 16 each, 0.1 to 40 and 0 to 1.
- `filter` is `"band"`, `"low"` or `"high"`, `freq` its centre or edge, `q` 0.3 to 30 its sharpness.
- `vibratoHz` 0 to 40, `vibratoCents` 0 to 1200; `amHz` 0 to 200 and `amDepth` 0 to 1 make the level flutter.
- `pitchDecay` 0.001 to 30, `noiseDecay` 0 to 30, `noiseLevel` 0 to 2, `noiseLow` and `noiseHigh` the
  edges of the noise's band.

## Versions, and what a reader does not know

- A higher `schema` is refused: the file needs a newer GladOffice.
- A higher `minor` opens. Whatever the reader does not know, at any level, is **kept**: it is left as it
  is, written back when the file is saved, and named as a warning. So a file of a newer minor may be
  changed and saved without losing anything; it may sound different until GladOffice is updated.
- A minor adds only fields and recipes. It never gives a field that exists a new value (a curve, a
  filter) or a wider range: an older reader would refuse the file as damaged.
- A `recipe` the reader does not know (a letter or digit, then up to 99 letters, digits, `.`, `_`, `:` or
  `-`) keeps its layer, which is silent.
- A field the format defines with a value outside its range refuses the file, and the error names its
  path (`layers[0].params.decay`).
- Data of another program goes in `extensions`, under a name of its own.

This is the one difference from the other formats ([README.md](README.md), Versions and
extensions), which refuse an unknown field: a sound is short, is often written by hand or by an
AI agent, and is worth playing even when one field in it says nothing here.

## Layout

GladOffice writes the keys in the order of the tables above, then the unknown ones; two spaces an
indent; an object or a list on one line where it fits 96 characters, else a field or an item a line, an item always on one; each layer on lines of its
own; and a final newline. The same document always gives the same bytes.
