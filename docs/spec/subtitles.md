<!-- SPDX-License-Identifier: Apache-2.0 -->

# Subtitles

Beta. A light kind of its own for subtitle files (decision of 2026-11-18, approved to build on
2026-12-23): a table of cues with an optional linked video or sound, timing tools, checks and
conversion. This page holds what is built: the shared package. The editor, its agent operations
and the CLI and MCP tools add their sections with their code.

`packages/subtitles-core` (Apache-2.0, no DOM) is the one reader and writer of subtitle files:

- `.` (`cues.ts`): plain cue lists for the video editor's captions and speech (`readSubtitles`,
  `writeSrt`, `writeVtt`, `writeAss`, `wordsToCues`; [video.md](video.md) 10, [tts.md](tts.md) 5).
- `/document`: a whole file, kept as it is (`readDocument`, `writeDocument`, `convertDocument`,
  `convertText`, `newDocument`, `subtitleFormat`, `plainText`).
- `/file`: the same as bytes (`openSubtitles`, `subtitleBytes`).

Both readers find SRT and WebVTT cues with the same code (`blocks.ts`).

## 1. The document

Formats: `srt`, `vtt` (WebVTT), `ass`, `ssa`, `sbv`, `ttml` (`.dfxp` too), `lrc`. A document is
immutable: its cues (`id`, `start` and `end` in ms, `text`) and the file's text around them
(`head`, one `lead` before each cue, `tail`). A cue keeps the file's own text of it (`src`); a
cue without `src` is new.

A cue's text is in the format's own markup, so a tag the editor does not know stays in sight and
stays in the file. Only what every format writes its own way is shown the same: a line break is
`\n` (`\N` in ASS, `<br/>` in TTML, `[br]` in SBV), and a WebVTT or TTML character reference is
its character, unless that would read as markup (`&lt;b`).

## 2. Nothing is lost on Save

- A document that is not edited is written byte for byte, line ends included, mixed ones too.
- An edited cue changes only what was edited: one time leaves the other time, the text, the
  settings and the other fields as they are. A time is written the way the file writes it
  (decimal mark, hours, number of decimals), with more decimals or hours only when it needs them.
- What stands between cues (notes, styles, regions, `Comment:` events, embedded fonts, XML
  around the paragraphs) is always written, in the file's order, also when the cue beside it is
  deleted or moved.
- SRT numbers that run in order go on running in order after a cue is added, deleted or moved;
  other numbers stay. This is the one case in which a cue nobody edited changes.
- A new ASS or TTML cue takes the style of the cue before it. A copy of a cue (`src.at` is -1,
  the second half of a split) keeps its settings and fields and not its identifier.
- **SRT** and **SBV** read without numbers, without a blank line between cues, with points for
  commas, short times and `->`; a blank line inside a cue's text belongs to the text. Digits
  right above a time line are the cue's number when a blank line is above them or they go on
  from the number before; else they are text.
- A line that looks like a time line and cannot be read stays in the file and is listed in
  `badTimes`, for the interface to say so. So does a TTML paragraph without times.
- **TTML** reads clock times, frames, ticks and offsets, and adds the `begin` of the elements
  around a paragraph. A cue moved to before its container starts takes the times off the
  containers and gives every cue its own. A file that is not well-formed XML is refused
  (`SubtitleReadError`). Typed tags that do not match are written as text.
- **LRC** holds a start for each line. A line ends where the next one starts, or at a stamp
  without text; the last line shows for 5 s until its end is edited. A line with several stamps
  is several cues, and stays one line while none of them is edited. `[offset:]` is counted in
  the times shown and out again on Save.

## 3. Another format

Text goes through basic markup: `<i>`, `<b>` and `<u>` survive in every format that has them
(ASS `{\i1}`, TTML spans). A converted document keeps its cues' ids.

## 4. What a format cannot hold

`convertDocument` names it, by code, in `losses`; an empty list means nothing is lost:
`styles`, `positions`, `speakers`, `effects`, `wordTimes`, `notes`, `names` (cue identifiers),
`metadata`, `markup` (italic, bold, underline), `characters` (braces and backslashes in ASS),
`lineBreaks` and `overlaps` (LRC), `precision` (ASS and LRC have hundredths of a second),
`badTimes`. For its own format it names what an edit put into an LRC file that LRC cannot hold.
A Save or Save As that loses something names it and asks first; an AI's save returns it as
notices.

## 5. Encodings

An edited file stays in the encoding it was read in (UTF-8, UTF-16, GB18030, Big5, Shift-JIS,
EUC-KR, Windows-1252), byte-order mark included. `subtitleBytes` answers null when that encoding
lacks a character of the edited text; the caller then asks where to save and writes UTF-8.
`exact: false` says that some bytes meant nothing in the encoding, so writing the file again
changes them: Save asks then too.

## Acceptance

`packages/subtitles-core/tests/document.test.ts`, by test name: `keeps every byte, with LF, CRLF
and mixed line ends`, `an odd SRT reads whole`, `an SRT keeps the bytes of every other cue`,
`SRT numbers that ran in order go on so, others stay`, `a WebVTT keeps notes, styles and
settings, also when the cue after a note is deleted`, `an ASS file keeps styles, comments, fonts
and the fields of a line it changes`, `a TTML file reads its clocks, frames, durations and
containers, and stays XML`, `an LRC line ends at the next one or at an empty stamp, and its
offset holds`, `every format turns into every other with its times, text and basic styles`,
`names what the other format cannot hold`, `a gb18030 file stays in its encoding`.
