<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/subtitles-core

The one reader and writer of subtitle files (docs/spec/subtitles.md): SRT, WebVTT, ASS, SSA, SBV,
TTML and LRC. Used by the video editor's captions, speech, Code & Text's Save As and the CLI.

## Public API

- `.`: cue lists in ms. `readSubtitles` (SRT and WebVTT; with `basicTags` the text keeps `<i>`,
  `<b>` and `<u>`), `writeSrt`, `writeVtt`, `writeAss` (a karaoke tag per word when a cue has
  `words`), `wordsToCues` (speech's word times as cues).
- `./document`: a whole file kept byte for byte but for what is edited. `subtitleFormat`,
  `readDocument`, `writeDocument`, `newDocument`, `convertDocument` (with the `losses` it names),
  `convertText`, `plainText`, `tidy`.
- `./file`: bytes in and out in the file's own encoding: `openSubtitles`, `subtitleBytes`.

## Layout

- `src/blocks.ts`: where the cues of an SRT, WebVTT or SBV file are; `src/ass.ts`, `src/ttml.ts`,
  `src/lrc.ts`: the other formats; `src/join.ts`: cues put back between the file's own text.
- `src/markup.ts`: cue text to basic markup and back; `src/losses.ts`: what a format cannot hold.
- `tests/`.

## Test

- `bun run --filter @gladoffice/subtitles-core test` and
  `bun run --filter @gladoffice/subtitles-core typecheck`

## Rules

- No DOM. The video editor loads `.` only; `./document` stays out of its chunks.
- A document is immutable, and `src` of a cue is never edited: a save compares with it.
