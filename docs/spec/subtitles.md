<!-- SPDX-License-Identifier: Apache-2.0 -->

# Subtitles

Beta. A light kind of its own for subtitle files (decision of 2026-11-18, approved to build on
2026-12-23): a table of cues with an optional linked video or sound, timing tools, checks and
conversion. This page holds the shared package, its operations, the CLI and MCP tools (1 to 8)
and the editor (9).

`packages/subtitles-core` (Apache-2.0, no DOM) is the one reader and writer of subtitle files:

- `.` (`cues.ts`): plain cue lists for the video editor's captions and speech (`readSubtitles`,
  `writeSrt`, `writeVtt`, `writeAss`, `wordsToCues`; [video.md](video.md) 10, [tts.md](tts.md) 5).
- `/document`: a whole file, kept as it is (`readDocument`, `writeDocument`, `convertDocument`,
  `convertText`, `newDocument`, `subtitleFormat`, `plainText`).
- `/file`: the same as bytes (`openSubtitles`, `subtitleBytes`).
- `/edit`: edits (6); `/check`: findings (7); `/ops`: the agents' catalogue over both (8).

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
  other numbers stay, and a new cue or a copy gets one no other cue has. This is the one case in which a cue nobody edited changes.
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
  (`SubtitleReadError`) with the line where reading stopped. Typed tags that do not match are
  written as text.
- **LRC** holds a start for each line. A line ends where the next one starts, or at a stamp
  without text; the last line shows for 5 s until its end is edited. A line with several stamps
  is several cues, and stays one line while none of them is edited. An empty stamp that ends no
  line stays, unless an edit leaves it inside a line, which it would end early. `[offset:]` is counted in
  the times shown and out again on Save. A line whose stamp is before a positive offset starts
  at 0, as players show it (one that is over by then has no length). A stamp cannot be below 0, so
  an edit that puts a cue where a negative offset leaves no stamp takes the offset off
  (`[offset:0]`) and counts it in every stamp of the file.

## 3. Another format

Text goes through basic markup: `<i>`, `<b>` and `<u>` survive in every format that has them
(ASS `{\i1}`, TTML spans). A converted document keeps its cues' ids.

## 4. What a format cannot hold

`convertDocument` names it, by code, in `losses`; an empty list means nothing is lost:
`styles`, `positions`, `speakers`, `effects`, `wordTimes`, `notes`, `names` (cue identifiers),
`metadata`, `markup` (italic, bold, underline), `characters` (braces and backslashes in ASS),
`emptyCues` (LRC: a stamp without text is only the end of the line before it), `lineBreaks` and
`overlaps` (LRC; also two lines of one start with ends of their own),
`precision` (ASS and LRC have hundredths of a second),
`badTimes`. For its own format it names what an edit put into an LRC file that LRC cannot hold.
The words of a TTML CDATA section are text, and a WebVTT block with times on its second line is a
cue even when its name starts with NOTE, STYLE or REGION.
A Save or Save As that loses something names it and asks first; an AI's save returns it as
notices.

## 5. Encodings

An edited file stays in the encoding it was read in (UTF-8, UTF-16, GB18030, Big5, Shift-JIS,
EUC-KR, the Windows ones), byte-order mark included. `subtitleBytes` answers null when that encoding
lacks a character of the edited text; the caller then asks where to save and writes UTF-8.
`exact: false` says that the text may not be what the file says: some bytes mean nothing in the
encoding, or the encoding is only a guess (`isDoubtful`, [conversions.md](conversions.md), 1), as
for Cyrillic, Greek, Turkish, Arabic, Hebrew, Thai and Central European files, which are not
detected. Such a file is never written over unless a person says so. `openSubtitles` takes the
encoding the user chose instead. A TTML file written in UTF-8 says so in its XML prolog.

## 6. Edits

Pure functions, a document in and a new one out, the same one when nothing changes. Times land on
the format's grid (`grid`). An edit that cannot be done throws `SubtitleEditError` with a `code`.

- Split: at a place in the text (the caret) or at a time, and the other follows from it (the time
  in proportion to the characters); without either near the middle, at a line break, else between
  words (`Intl.Segmenter`, so Chinese and Thai too). Tags and ASS overrides open at the cut are
  closed in the first half and opened again in the second; karaoke, fades and moves are not.
- Merge: only cues next to each other; the first keeps its place, id and settings.
- Shift, stretch (a factor, for another frame rate) and sync (two cues and when they have to
  start) move word times in WebVTT and LRC text too. An edit that would put a cue before 0 is
  refused. Durations inside a line (ASS karaoke, TTML spans) are not stretched.
- Replace looks outside markup only, by text or regular expression.

## 7. Checks

`times` (the end is not after the start), `empty`, `order`, `overlap`, `gap` (under 80 ms and not
0: a flash), `speed` (over 20 characters a second, 11 in Chinese, Japanese and Korean) and `line`
(over 42 characters, 20 in those). Characters are counted without markup, line breaks and
combining marks. The limits are parameters. ASS and SSA lines overlap only within one style and
have no order.

## 8. Operations, CLI and MCP

One catalogue (domain `subtitles`, times in seconds): group `cues` (`setCue`, `addCue`,
`deleteCues`, `splitCue`, `mergeCues`, `sortCues`, `replaceText`) and `timing` (`shift`,
`stretch`, `sync`). A cue id stays through a batch; the written file counts from 1 again.

- `gladoffice subtitles read|apply|check`, MCP `subtitles_read`, `subtitles_apply`,
  `subtitles_check`. A read lists 500 cues and says where to go on.
- `apply` writes in place in the file's encoding, or `--out` in the format its extension names.
  Warnings: `subtitle_losses` names what that format cannot hold; `encoding_changed` says the
  file was written in UTF-8; `encoding_doubtful` (`read` and `convert` too) that the text does not
  read well (5), and such a file is not written in place. `addCue` first makes a file that does not exist.
- `convert` turns every format into every other, a cue without a length left out.

## 9. The editor

`apps/subtitles` (kind `subtitles`), a page editor on the shared File menu, Quick access, menu
bar and toolbar. `.srt` and `.vtt` open in it, with Code & Text as the other choice of Open
with; ASS, SSA, SBV, TTML (`.dfxp`) and LRC open in it alone. A new document is
`Untitled.srt`. Its name is **Subtitle editor**. It has no Home card: it is the first entry of
Home's Other viewers/editors page, with New Subtitles and Open file (viewers.md, Shell; decision
2026-12-31). File › New, the New tab menu, the command palette and `#/new/subtitles` make a new
one too.

- **Cues**: a table (number, start, end, text, characters a second, findings) that draws only the
  rows in view. Several cues can be selected. The selected cue's start, end, length and text are
  edited under the table, in the format's own markup; typing in one cue is one undo step.
- **Edit**: add, split (at the caret while the text is edited), merge, delete, sort by time, find
  and replace. **Timing**: shift, change speed (from one frame rate to another) and sync at two
  cues, for all cues, the selected ones, or the selected one and all after it.
- **Problems**: the findings of 7 show at their cue; the status line counts them, and Next
  problem goes to the next one.
- **Media** (Timing › Link video or sound): a file of the user's, for the session only and never
  stored. The cue at the playhead shows on the picture. A sound of up to 20 minutes is decoded at
  8 kHz for the waveform, on which the selected cue's ends can be dragged. The browser decodes a
  file in one piece, 460 MB for 20 minutes, so a longer one, or a file over 200 MB, is read and
  decoded in pieces (Mediabunny, loaded for it) and only the lowest and highest sample of each
  millisecond is kept. Without a waveform (over 6 hours, or not decodable) the player works alone.
  `[` and `]` put the selected cue's start and end at the playhead. A selected cue moves the
  playhead while nothing plays.
- **Opening** says how many lines have times that cannot be read; they stay in the file. A file
  that is not plainly UTF-8 or UTF-16 shows its encoding in the status line, where another one can
  be chosen while nothing is edited, from the list of Code & Text; when the text does not read
  well (5), opening says so.
- **Save** gives an unedited file back byte for byte. A Save that would lose something (4, or
  text that does not read well, or a character the encoding lacks) says what and goes
  on only through Save As, so the opened file is never written over without the user choosing
  it. Save As in a format that cannot hold something names it before the file is chosen; what was
  accepted for a file is not asked again. Another format is written in UTF-8. An AI's save and
  Duplicate ask nothing and return the same sentences as notices, and an AI's save over a file
  that does not read well is refused; a recovery copy that lost something makes
  the restored tab ask where to save.
- **AI**: `subtitles_read`, `subtitles_apply` (one undo step), `subtitles_check` and `guide`,
  over the catalogue of 8. Deleting more than half of the cues asks first.

Not in it: transcribing ([stt.md](stt.md)) and
translation.

## Acceptance

`packages/subtitles-core/tests/document.test.ts`, by test name: `keeps every byte, with LF, CRLF
and mixed line ends`, `an odd SRT reads whole`, `an SRT keeps the bytes of every other cue`,
`SRT numbers that ran in order go on so, others stay`, `empty LRC stamps that end no line stay`,
`an empty LRC stamp that would end a moved line early goes`, `the second half of a split SRT cue gets a number no other cue has`, `a WebVTT keeps notes, styles and
settings, also when the cue after a note is deleted`, `an ASS file keeps styles, comments, fonts
and the fields of a line it changes`, `a TTML file reads its clocks, frames, durations and
containers, and stays XML`, `an LRC line ends at the next one or at an empty stamp, and its
offset holds`, `an LRC offset larger than the first stamps gives no time before 0`, `a cue without
text is named as a loss of LRC`, `every format turns into every other with its times, text and basic styles`,
`names what the other format cannot hold`, `a gb18030 file stays in its encoding`, `a file in an encoding that is only guessed says so, and
reads in the one chosen`.
`packages/subtitles-core/tests/edit.test.ts` and `ops.test.ts`: `splits at a caret or a time and
keeps the tags of both halves whole`, `shifts all or some cues, word times too, and never before
zero`, `an LRC offset leaves no cue late and refuses no change of speed`, `replaces outside markup only`, `reads speed and line length by script, without markup`,
`every op of the catalogue runs, by its example or here`. `packages/cli/tests/subtitles.test.ts`:
`edits in place and leaves the rest of the file as it is`, `writes another format and names what
it cannot hold`, `keeps a GB18030 file in its encoding, and in UTF-8 what that lacks`, `says when
the encoding is only guessed, and does not write over such a file`.
`apps/subtitles/tests/editor.test.ts` and `save.test.ts`: `draws only the rows in view of 5,000
cues`, `typing in a cue is one undo step`, `a typed time or length is of the cue it was typed for,
whichever row is pressed next`, `splits at the caret`, `shifts the chosen cues`,
`a cue added among cues out of order ends where the earliest later one starts`,
`an unedited file is saved byte for byte`, `a Save that would lose something goes on through
Save As`, `Save As names what the format cannot hold`, `a recovery copy that lost something asks
where to save`, `an AI's save and a Duplicate ask nothing and say what was lost`, `a file that does not read
well says so, and reads again in the encoding chosen`, `a file that does not read well is written
over only when a person says so`, `a TTML file that is not XML is refused with its line`.
`wave.test.ts`: `a sound too long or too large to decode at once is decoded in pieces`. `agent.test.ts`: `reads
the cues and edits them as one undo step`. `e2e/web/subtitles.spec.ts`: `opens an SRT, edits a cue and
saves only that`, `Save As in LRC names what it loses before the file`.
