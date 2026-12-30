<!-- SPDX-License-Identifier: Apache-2.0 -->

# Music: command line, performance, release and acceptance

Part of [music.md](../music.md).

## Command line and MCP (phase 2)

Outside agents (Claude Code, Codex, any MCP client) get music the way they get documents
and designs: a `music` command in `packages/cli` and one MCP tool per verb, every one
running in the CLI process on the same `music-core` the editor uses. Nothing is sent
anywhere. The loop is the other domains' loop: read → guide → apply → check → render.

| MCP tool               | Command                                                                                                                                                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `music_read`           | `music read <file> [--section id]`                                                                                                                         | A one-line summary (title, tempo, key, meter, sections, bars, tracks, seconds, issues) and the score text the in-app AI reads (`scoreText`, now in `music-core`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `music_apply`          | `music apply <file> --ops <file\|-> [--dry-run] [--out p] [--force]`                                                                                       | One atomic batch of `applyMusicOps`: every op of the catalog; a rejected op answers the other `*_apply` tools' envelope (`op N (name) rejected: …`, `detail.failures`, `detail.batch`, `reason`, `suggestion`); `detail.check` counts the checker's findings after the batch                                                                                                                                                                                                                                                                                                                                                                |
| `music_check`          | `music check <file> [--sound]`                                                                                                                             | `checkScore` as the shared check envelope (`issues[]` with `code`, `level`, `path` "section a bar 3", `message`; `counts`; `checks`); a file that does not parse is one `parse` error; with `--sound` also `detail.sound`, the rendered score in figures (synthesizer.md, Sound measurements), as lines without `--json`                                                                                                                                                                                                                                                                                                                    |
| `music_create`         | `music create --out <p> [--title t] [--key k] [--bpm n] [--meter n/d] [--chords "C G \| Am F"] [--style s] [--abc f]`                                      | A new song from the editor's starter (`apps/music/src/starter.ts`): eight bars C–G–Am–F twice, or the given chords (one bar per chord, or bars split by `\|` with their chords spread over the beats); key, tempo and meter through `setGlobal`; `style` is `pop` (the starter's band), `ballad`, `ambient` or `piano`, each an op batch on the starter; or the song from ABC notation (`--abc`)                                                                                                                                                                                                                                            |
| `music_render`         | `music render <file> --out <p> [--format f] [--bits 16\|24] [--start s] [--end s]`                                                                         | Audio rendered with the editor's synthesizer and master: WAV 16/24-bit, MP3 (the editor's `rusty_mp3` WASM through audio-core's `encodeAudio`, the encode path the app's export uses; stereo CBR 192 kbit/s, or `kbps` where `renderMusic` is given one), M4A (AAC-LC 192 kbit/s by the bundled fdk-aac WASM through `encodeAudio`, the encoder the app uses where the browser has none; no browser needed), FLAC 24-bit (16 with `--bits 16`), and the score as PDF, SVG or PNG (Score PDF and image; `--no-accompaniment` leaves the auto tracks out). `detail` has seconds, sample rate, peak and RMS in dBFS for audio, pages for a PDF |
| `music_harmonize`      | `music harmonize <file> --section id [--bar n] [--to-bar n] [--track id] [--voice n]`                                                                      | `suggestChords`: one chord per slot with its degree, score and up to three alternatives; nothing is written (`harmonize` and `setChord` ops apply them)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `music_library_search` | `music search [query] [--style l] [--mood l] [--use l] [--instrument l] [--place l] [--author l] [--tempo l] [--length l] [--loop] [--limit n] [--lang x]` | The library view's search and filters (`queryLibrary`, music-library.md › Agent tools): lists are comma-separated, a piece matching any value of each; `--author` names a model, found at every effort (music-library.md › Author filter)                                                                                                                                                                                                                                                                                                                                                                                                   |
| `music_library_open`   | `music open <id> --out <p> [--force]`                                                                                                                      | Copies a library piece into a new `.gladmusic`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `convert`              | `convert <file> --to musicxml\|mid\|midi\|abc\|gladmusic`                                                                                                  | `.gladmusic` → MusicXML (`.musicxml`), MIDI (`.mid` or `.midi`) or ABC (`.abc`); `.musicxml`, `.mxl`, `.xml`, `.mid`, `.midi`, `.abc` → `.gladmusic`. The import or export report is `detail.report` and a `music_deviations` warning                                                                                                                                                                                                                                                                                                                                                                                                       |
| `guide`                | `guide music [group\|op]`                                                                                                                                  | The op groups (notes, expression, lyrics, clipboard, harmony, structure, tracks, sound, song) and each op's typed fields, generated from the zod schemas `applyMusicOps` validates with                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

- `info` on a `.gladmusic` gives the `music read` summary (title, tempo, key, meter,
  sections, bars, tracks, issues), as for the other formats (2026-10-28).
- `music_apply` advertises `ops` without the op names, as `design_apply` does (2026-11-19); the
  ops and their fields are in `guide music [group]` and the resource `gladoffice://guide/music`.
  `GuideDomain` lists `music`.
- The MCP server's instructions name music and its loop: `music_read`, `guide("music",
<group>)`, `music_apply`, `music_check`, `music_render`; a new song is `music_create`
  or `music_library_search` + `music_library_open`.
- **Render formats.** Ogg Opus needs WebCodecs `AudioEncoder`, which Node does not
  have: `--format ogg` answers `unsupported` with the reason and points to MP3 or WAV.
  FLAC is `music-core`'s encoder (`@gladoffice/music-core/flac`), as in the editor. PDF
  and SVG are the editor's score export (`@gladoffice/music/score-export`) run in the
  CLI's jsdom: jsdom has no canvas, so music glyphs are measured from Bravura's outlines
  and words with the Times metrics (Score PDF and image, Command line and MCP), the Bravura bytes are read from
  `dist/bravura.woff2` or the checkout, and the PDF's words are in the standard Times
  faces (not embedded; characters outside WinAnsi are left out), since the CLI does not
  ship the GladOffice fonts. PNG is the PDF's pages (2026-12-11 trial: one tall image came
  out as a 611 × 4,096 strip): each page laid out as the PDF lays it out (paper, margins,
  title, page number) as an SVG, then drawn at 2× in a local Chrome, Chromium or Edge (the
  diagram renderer's headless page), 1,190 × 1,682 px on A4 and 1,224 × 1,584 px on
  Letter. A score of one page writes `--out`; a longer one writes `<stem>-1.png`,
  `<stem>-2.png`, … beside it, and `--page n` writes page n alone to `--out`. `detail`
  has `pages` (the score's) and `files`. Without a browser it answers `unsupported` with
  the reason and points to SVG or PDF. The format comes from `--format`, else from the
  output's extension. The summary counts "1 page", "2 pages". A render never deletes
  files: page files of the same family (`<stem>-<n>.png`, n a whole number) that this
  render did not write, left by an earlier and longer render, are named in a
  `stale_pages` warning instead (not with `--page`, which writes `--out` alone). Names
  match without case, as on Windows and macOS; a folder that may be written but not listed
  names none, and the render still succeeds.
- **Stems.** `music render --stems` (`music_render` with `stems`) writes every track that
  sounds as its own sound file beside `--out`: `--out stems/song.wav` gives `song 01 Piano.wav`,
  `song 02 Bass.wav`, … in the score's order, as `audio render --labels` names its files. What a
  stem holds is in synthesizer.md, Stems. All are as long as the same render of the mix: to the
  score's end with its 20 ms fade, or with `--tail` to the end of the last sound. WAV, FLAC, MP3
  and M4A with `--bits` as for the mix; `--start`, `--end`, `--reference` and `--mix` are
  refused. `--include-muted` renders muted tracks and those another solo silences too, and is
  refused without `--stems`. Each is
  rendered, encoded and written before the next starts; every destination is checked before the
  first is written. `detail` has `files`, `seconds`, `gainDb` and `leftOut` (the tracks without
  a file); a `stems_lowered` warning says that a track was too loud for its file, so all
  were written quieter (decision 2026-12-23). Stems of an earlier render that this one did not
  write (`song NN ….wav` beside them) stay, named in a `stale_stems` warning, as PNG pages do.
- **Library search, words.** The query is every word after `search`, quoted or not
  (`music search bach minuet` asks for both words, as `"bach minuet"` does).
- **Library search, human mode.** Without `--json`, `music search` prints the pieces as a
  table (id, title, key, BPM, length), the title cut at 40 characters; the description
  and facets are in `--json`'s `detail.pieces` only.
- **Data files.** The synthesizer's data files (`packages/music-core/models/`) are read
  from the checkout, or from `dist/music-models/` beside the npm bundle, which
  `build.mjs` copies with `rusty_mp3.wasm`. The library (57 MB) is not in the npm
  package: it is read from the checkout (`packages/music-library/library`) or from
  `GLADOFFICE_MUSIC_LIBRARY`; without either, the library tools answer `file_not_found`
  with that suggestion. The bundle replaces Vite's `import.meta.glob` and
  `import.meta.env` so the library's labels fall back to English there.
- **ABC notation** (`interchange/abc.ts`): `convert` takes `.abc` both ways (the first
  tune; its title, else the file name), and `music create --abc <file.abc>` (MCP
  `music_create` with `abc`, the notation inline) makes the new song from it instead of
  the starter, a handy way for agents to write melodies. With `--abc` only `--title`
  applies; `--key`, `--bpm`, `--meter`, `--chords` and `--style` are refused (the ABC
  header sets them). The import report is `detail.report` and a `music_deviations`
  warning, as for `convert`.
- LilyPond is an external GPL program that only the import tool runs; the CLI does not
  convert `.ly`.
- **Live mode** needs no music code: `live_connect` mirrors the workspace control, so an
  outside agent already has `live_music_library_search`, `live_music_library_open`,
  `live_document_new {kind: "music"}`, and `live_tab_inspect` / `live_tab_execute` with the
  music editor's own tools (`music_read`, `music_apply`, `music_check`,
  `music_harmonize`, `guide`). Each `music_apply` there is one undoable step of the open
  editor, as the in-app AI's.

Acceptance (`packages/cli/tests/music.test.ts` unless named):

- `music create writes the starter song, which renders to sound`
- `music create takes key, tempo, meter, chords and style`
- `music create refuses an unknown key, chord, meter or style`
- `music read gives the summary and the score text the in-app AI reads`
- `music apply runs every op group in one atomic batch`
- `music apply rejects an op with its index, reason and usage and writes nothing`
- `music check lists the checker findings`
- `music render writes a non-silent WAV and an MP3`
- `music render MP3 takes the given bitrate` (`renderMusic(doc, 'mp3', { kbps: 128 })` writes 128 kbit/s frames)
- `music render writes M4A (AAC-LC) with the bundled encoder, without a browser`
- `music render refuses ogg with the reason`
- `music render --stems writes a file per track, and together they are the mix`
- `music render --stems leaves muted tracks out, or not, and refuses a part of the song`
- `music render --stems writes stems too loud for their files at one lower level and says so`
- `music render writes FLAC, a PDF score and an SVG score`
- `convert turns gladmusic into MusicXML and MIDI and back`
- `convert takes ABC notation both ways`
- `music create builds a song from ABC notation`
- `music harmonize suggests chords with alternatives and writes nothing`
- `music search finds library pieces by words and facets`
- `music search prints a table in human mode`
- `music search takes its words quoted or not and ranks a title word above the composer alone`
- `music render writes one PNG per page of the PDF, or the page asked for` (or says it needs
  a local browser)
- `music render names the older page files it did not write and deletes none`
- `music open copies a library piece into a new file`
- `guide music lists the op groups and one group's fields`
- `mcp music tools: create, apply, check, render and convert over the protocol`
  (`packages/cli/tests/mcp.test.ts`)
- `the MCP server lists the same tools as the in-app catalog`
  (`packages/cli/tests/agent-catalog-parity.test.ts`, now with music)

## Film timing: anchors, bar times and clean stops (sound tools, 2026-11-21)

Owner-approved Alpha work (2026-11-21) from the stage 2 run 07 (an anchor table of a matched
cut: a score written by hand with 5/8 and 6/8 bars, a ritardando bar and a rest bar so every
cut is on a downbeat; the bar times learnt by rendering a click track). Time is in seconds
from the score's start.

- **`music_conform`** (`music conform [file] --anchors <json|file> [--pulse s] [--tempo bpm]
[--apply] [--out p] [--force]`; `conformPlan(anchors, options)` in
  `packages/music-core/src/conform.ts`, pure): a bar plan from the film's anchors
  `[{t, role: "hit"|"accent"|"stop", silenceBefore?}]`.
  - The pulse is an eighth note. Given `pulse` (s) or `tempo` (quarter notes a minute, pulse =
    30 / tempo), it is used; otherwise it is the longest pulse, with a tempo from 60 to 180,
    on whose grid from the first anchor the most anchors sit within 2 ms (`grid`).
  - Bars count eighths, grouped in 2s and 3s with the 3s last (4 = 2+2, 5 = 2+3, 6 = 3+3,
    7 = 2+2+3, 8 = 2+3+3), at most 8 eighths a bar (a longer span is several bars). Every
    `hit` starts a bar; a hit less than 4 eighths after the bar's start, and every `accent`,
    starts a group inside it (an accent one eighth from a group start cannot, and says so).
    A pickup bar (or bars) runs from 0 s to the first anchor; one closing bar of 6 eighths
    follows the last anchor.
  - An anchor off the grid (a `hit` or `stop`, such as a lock-up at 11.9467 s): the bar before
    it slows (a ritardando bar: its tempo is computed so the next bar line lands on the
    anchor), and the grid goes on from it. `silenceBefore` (s) puts a rest bar of that length
    right before the anchor; its section gets `setSectionMix {cutTails: true}` so the
    gap is silent (Format › setSectionMix), and with `file` the score's auto tracks rest
    there (`setTrackPattern {pattern: null}`), since they would go on with the chord. On the grid within 2 ms, a span's tempo is set so
    its bar lines are exact.
  - The answer: `pulse`, `tempo`, per bar its number, section, start and end seconds, time
    signature, grouping, tempo, `rest` and `rit` flags and its anchors (`beat`: the eighth of
    the bar, from 1; `group`: the group it starts, or none; `errorMs`), and `ops`: the
    `music_apply` batch that writes the plan as new sections (`cue1`, `gap1`, `cue2`… or the
    next free ids; bars added, `setBar` time signature and tempo where they change, the form
    set to them; the score's other sections stay in the file, out of the form). Without
    `file` the ops are for a new score (`music_create`); with `apply` (and `file`) they are
    applied as one atomic batch (all ops or none), in place or to `out`, and `detail.check` counts the
    checker's findings, as `music_apply`. Every anchor's error is 0 by construction (tempo
    stored to 6 decimals: under 0.001 ms over a minute).
  - Anchors not increasing, a `t` below 0, a role outside the three, a `silenceBefore` longer
    than the span before its anchor or a tempo outside 20-300 BPM are refused with the anchor's
    index and `reason: "invalid_argument"`.
- **`music_read` timeline** (`music read --timeline`, MCP `timeline: true`;
  `scoreTimeline(doc)` in `packages/music-core/src/conform.ts`): each played bar in form
  order (repeats written out) with its section, bar, start second, tempo at its start and
  meter, one line each (`3 a/3 3.000 s 6/8 100 bpm`), plus the score's end second; JSON in
  `detail.timeline`. Without the flag the summary gives only the score's length in seconds.
- **`music_render` end.** Without `end`, a render stops at the score's end (its last bar
  line) with a 20 ms fade (`RENDER_END_FADE_SECONDS`), so a 2-bar score of 4 s renders 4 s, not
  7 s with the reverb tail; `tail: true` (`--tail`) keeps the release and reverb tail as
  before. `end` renders exactly to that second, as before.
- **`music_apply` cascades and quiet.** An op rejected only because an earlier op of the batch
  was rejected (it names a track or section id the earlier `addTrack`, `addSection` or
  `duplicate_*` op would have made) is not reported on its own: the root failure says
  `N later ops refer to it` with their indexes (`dependents`), and `detail.batch` still
  counts them as failed. `quiet: true` (`--quiet`) leaves out `detail.records` (one line per
  op) and gives `detail.applied` counts by op name instead.

Acceptance (`packages/music-core/tests/conform.test.ts` for the planner and the timeline,
`packages/cli/tests/music-conform.test.ts` for the commands):

- `conform finds the 0.3 s pulse of the stage 2-07 anchors and puts every hit on a downbeat`
- `conform puts close hits and accents on group starts of 2+3 bars`
- `conform reaches an off-grid stop with a ritardando bar and a rest bar of silenceBefore`
- `conform plan written with its ops lands every anchor within 0.1 ms of the score's bar times`
- `conform takes a given pulse or tempo and groups long spans into bars of at most 8 eighths`
- `conform refuses anchors that do not increase, unknown roles and a silence longer than its span`
- `scoreTimeline gives each played bar's start second, tempo and meter in form order`
- `music conform prints the plan and its ops and writes nothing without --apply`
- `music conform --apply writes the plan into the file atomically`
- `mcp music_conform plans and applies over the protocol` (`packages/cli/tests/mcp-workflows-music.test.ts`)
- `music read --timeline lists each bar's start second`
- `music render without --end stops at the score's end with a short fade; --tail keeps the tail`
- `music apply reports a cascade failure once with the count of later ops that refer to it`
- `music apply --quiet gives counts instead of per-op records`

## Performance (measured)

Targets: first full render of the sample under 3 s in the Worker, a one-bar edit under
300 ms before playback can start, no main-thread task over 50 ms while rendering, the lazy
bundle about 100 KiB Brotli without the font.

Measured 2026-10-23 on this machine (a shared laptop CPU that was scaling between 0.4 and
1.5 GHz; load average about 2.5 for these numbers, 10-20 earlier in the day), in
Chromium on the production preview (a Playwright script: open the sample, edit three bars,
play):

| What                                                      | Measured                                                                                                 |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| First full render of the sample (71.2 s of audio), Worker | 690-760 ms (3.7 s under load 15, before the voice cache)                                                 |
| Opening the file until playback can start                 | 1.6-1.7 s                                                                                                |
| One-bar edit: key press until the new audio is ready      | 190-300 ms, the 60 ms debounce included (Worker 56-197 ms)                                               |
| Main-thread tasks over 50 ms                              | none while editing or playing; three while opening (66-113 ms: loading the chunks and the first systems) |
| Same render in Node (`bun scripts/bench.ts`), under load  | full render 1.4-9 s, one-bar edit 250-660 ms                                                             |

Idle-machine re-run, **2026-10-26**, branch `fix/release-perf`. Lighthouse finished
before the synth measurements began; no build or other test ran alongside them.
One-minute load was 0.78 before the single-worker speed tests, 0.36–0.41 at the
three score-benchmark starts, and 0.25 before the browser playback measurements
(0.73 after playback).

- Existing voice speed checks, sequential files and one Vitest worker:
  `bun run --filter @gladoffice/music-core test tests/instruments -t 'renders within'
--maxWorkers=1 --no-file-parallelism`. All **82 checks passed** (including the two
  reference voices in the harness), within their unchanged 20–40 ms per note-second
  family limits; 18 files passed and one file had no matching test.
- Existing real-file benchmark, `bun packages/music-core/scripts/bench.ts`, three
  fresh processes using `fixtures/music/morning-light.gladmusic` (71.18 s of audio):

| What                              | Three-run range | Median | Earlier loaded-machine result / reference target |
| --------------------------------- | --------------: | -----: | ------------------------------------------------ |
| `renderScore`, full               |      584–602 ms | 592 ms | 1.4–9 s in Node; full-render target 3 s          |
| `MusicRenderer`, first update     |      344–354 ms | 354 ms | No separate earlier Node figure                  |
| One-bar edit, nine edits in total |        32–44 ms |  37 ms | 250–660 ms in Node; edit target 300 ms           |

Every edit rendered exactly one segment. These Node/Bun timings exclude browser
Worker startup, model downloads and the UI's 60 ms debounce; they do not replace
the older browser full-render and edit timings above.

Production Chromium playback on port 4291, same converter-bearing build as the
Lighthouse check: `e2e/web/music-playback.spec.ts`, three sequential repetitions.
`music Canon plays within a second, shows preparing, and seeks to 1:00` passed all
three. Play to the first native audio node was **38 / 33 / 26 ms**, median **33 ms**
(previous production preview: 159–161 ms under load 12–32; first-use target about
1 s). Seeking while playing to 1:00 and from stopped to 1:30 both kept playing from
the requested position. No synth regression was found; synthesis code, cache keys
and speed limits are unchanged.

Bundle (Brotli, `dist/gladoffice-build.json`): the editor with music-core and tonal
39.5 KiB; VexFlow (`vexflow/core`, the notation chunk, loaded by `import()` after the
editor) 76.9 KiB; the render Worker 11.9 KiB; CSS 1.8 KiB; together 130.1 KiB for music
alone. zod (18.2 KiB) is shared with Code & Text, and the Svelte runtime and platform
chunks with every in-page editor. Bravura is 241 KiB (WOFF2, not compressed further).
The initial shell JavaScript went from 81,719 to 81,975 bytes Brotli (+256 bytes: the
Music card's four strings, its tile glyph, the kind's registration and the control tool's wording; no music code).

What made it fast enough: segments cached per track × bar; repeated notes and drum hits
rendered once (a voice cache keyed by content); wavetable lookups instead of `Math.sin`
per sample; an unrolled feedback-delay-network reverb instead of the first FFT
convolution (5 s for the sample); after an edit, only the changed span's reverb
difference is computed (the reverb is linear), cut 1.5 × the decay after it ends.

Playback latency (Progressive playback), measured 2026-10-25 on the library's Canon (4:32,
six tracks) in headless Chromium, on this shared machine under a load average of 12-32
(other agents' builds and OMR runs), from the click on Play to the first
`AudioBufferSourceNode.start`, clicking as soon as the score is drawn:

| What                                           | Before (one full render) | After (progressive) |
| ---------------------------------------------- | ------------------------ | ------------------- |
| Open the Canon, press Play, production preview | 29.3-30.5 s              | 159-161 ms          |
| Piano → violin on a track, press Play, preview | 21.8-25.0 s              | 342-385 ms          |
| Open the Canon, press Play, dev server         | 36.6 s                   | 139-366 ms          |
| Piano → violin, press Play, dev server         | 22.4 s                   | 200-492 ms          |
| Seek to 1:00 right after an instrument change  | (no seeking)             | 147-1,360 ms        |

The four data files the Canon needs take 70-670 ms to fetch the first time (in parallel,
before Play since they are preloaded); the whole render still takes 18-49 s here (the
spectral strings), but it now runs behind playback. The e2e test logs the latency
(`music Canon plays within a second, shows preparing, and seeks to 1:00`).

## Out of scope for phase 1

Ties across bars in the UI, AI composing beyond the generic ops,
SoundFont instruments, Firefox and WebKit E2E.

## Beta release

Decided by the owner, not built yet:

- **Singing voice** (Beta release; 2026-10-24/25). The choir sings vowels only today;
  the paused work is on `feat/music-voice`. First a small, licence-clean "retro robot"
  singer: formant or articulatory synthesis, lyrics turned into phonemes by a dictionary
  plus rules, no AI. English uses a permissively licensed pronunciation dictionary
  (CMUdict-style); Chinese uses pinyin rules. Dictionaries under CC-BY-SA, such as
  CC-CEDICT, are not usable, and neither is anything CC-BY (2026-10-24). A
  natural-sounding singer needs an AI model or a sung corpus with clean licences, and is
  built only if such data is found. Imported lyrics are kept already (schema 4);
  singing them waits for this voice.
- **MuseScore `.mscz`** (Beta release; 2026-10-25). `.mscz` is a zip holding `.mscx` XML,
  undocumented and different between MuseScore 3.x and 4.x. MuseScore Studio is GPL
  (version 3 for MuseScore 4) and GladOffice is Apache-2.0: its code is never copied or
  adapted. The reader and writer are written clean-room, from files MuseScore saves and
  from public third-party descriptions, never from its source. Import comes first, for
  the common content (notes, voices, key and time, dynamics, ties, slurs, lyrics), with
  the rest reported as deviations. Until then users export MusicXML from MuseScore.

## Acceptance (test names)

- `music ops addTrack adds notes and auto tracks with their role's defaults`
- `music ops addTrack and duplicateTrack respect the track limit`
- `music ops deleteTrack removes its notes and overrides and keeps one track`
- `music ops duplicateTrack copies notes, overrides, instrument and mix`
- `music ops moveTrack reorders the tracks`
- `music ops setTrackName renames a track, trims the name and rejects a blank one`
- `music ops setTrackName is one undoable step and keeps the track's id, notes and sound`
- `setTrackClef sets, clears and rejects a clef`
- `a track without a clef takes it from its notes or its instrument's range`
- `MusicXML writes and reads each track's clef`
- `ABC writes and reads a voice's clef`
- `setChord writes the root and the bass in upper case`
- `music names translate default and standard part names with their numbers and keep typed names`
- `music names translate the instrument names of renamed library tracks`
- `music e2e renames a track in its header and its settings, with undo, redo, save and reload`
- `music e2e a renamed track exports its name to MIDI and MusicXML`
- `music ops freezeTrack writes the arranger's events and renders bit-identically`
- `music ops freezeTrack rejects off-grid events and bars that differ between passes`
- `music arrange plays a blended chord as one event`
- `music arrange arpeggio never plays the same pitch twice in its pool`
- `music file round-trips lyrics and blended chords`
- `music parse refuses a lyric on a rest, a repeated verse and a blend without a chord`
- `music clipboard copies a notes range across bars and pastes it over another bar`
- `music clipboard insert pushes later notes and cuts at the bar line`
- `music clipboard copies whole bars across tracks and pastes or inserts them`
- `music clipboard cut is a copy and a delete in one undoable batch`
- `music clipboard payload is versioned JSON and rejects other payloads`
- `music clipboard writes and reads a MusicXML fragment`
- `music ops setBarNotes writes a melody across bars from compact text`
- `music ops setBarNotes writes one voice and keeps the others`
- `music ops setBarNotes pads a short bar with rests`
- `music ops setBarNotes refuses an overfull bar and says how many beats are free`
- `music ops setBarNotes refuses a bad pitch, duration or mark with field, expected and got`
- `setBarNotes reads the file grammar's examples, velocities and partial ties`
- `setBarNotes refuses a voice segment with the voice option`
- `music ops setBarNotes refuses text past the section's end`
- `music_read prints each bar's events as the file writes them`
- `music score text round-trips through setBarNotes over the test fixtures`
- `music score text round-trips through setBarNotes over library pieces`
- `music ops paste takes note names and duration strings in a clip`
- `music ops paste refuses a bad note name in a clip with field, expected and got`
- `music_apply setBarNotes round-trips the library pieces' bars` (packages/cli/tests/music-notes.test.ts)
- `music ops moveNotes moves pitches diatonically and chromatically, spelled in the key`
- `music ops moveNotes moves an onset within the bar`
- `music ops deleteNote with a pitch removes one pitch of a chord`
- `music ops moveNotes with a pitch moves one pitch of a chord`
- `music lyrics split a phrase on spaces, hyphens and melismas`
- `music ops setLyric and setLyrics write verses and skip rests and tied notes`
- `musicxml imports and exports lyrics with verses, syllabic and extend`
- `music harmonizer gives Twinkle Twinkle I, IV-I, IV-I, V-I`
- `music harmonizer ends Ode to Joy with a half cadence and an authentic cadence`
- `music harmonizer harmonizes a minor tune with i, iv, V and i`
- `music harmonizer is deterministic and scores its alternatives`
- `music ops harmonize replaces the chords of the range in one step`
- `music ops transposePiece moves every note, chord symbol and key`
- `music ops transposePiece spells the new key with the fewest accidentals`
- `music ops transposePiece leaves drum-voice notes tracks and rejects pitches out of range`
- `music ops setGlobal bpm scales every written tempo by the same ratio`
- `music ops setGlobal bpm rounds scaled tempos and clamps them to 20-300`
- `music ops setGlobal with keepTempos leaves the written tempos`
- `music ops stretchRhythm doubles every note value and re-bars the song`
- `music ops stretchRhythm halves note values, merging bars in pairs`
- `music ops stretchRhythm keeps ties, lyrics, chords and tuplets consistent`
- `music ops stretchRhythm on a bar range moves the bars after it`
- `music ops stretchRhythm refuses to halve values shorter than a 64th`
- `music ops stretchRhythm refuses a tuplet that would cross a bar line`
- `music ops stretchRhythm halving after doubling gives the song back`
- `music ops setGlobal bpm leaves the written tempos when the old tempo is not valid`
- `music ops stretchRhythm results always open as a .gladmusic file`
- `music ops stretchRhythm refuses to split a two-note tremolo across a bar line`
- `music ops stretchRhythm never drops grace notes and refuses an overfull bar`
- `music ops stretchRhythm keeps onsets when halving an underfull bar`
- `music ops stretchRhythm refuses to pad a bar inside a tied note`
- `music ops stretchRhythm keeps written rests`
- `music ops stretchRhythm refuses chords that round onto one beat across a bar line`
- `music ops stretchRhythm scales a ramp that overlaps the range`
- `music ops stretchRhythm keeps voltas and pattern overrides on every new bar`
- `music apply stretches the rhythm and scales the written tempos` (packages/cli/tests/music.test.ts)
- `music metronome clicks each beat, accents beat 1 and follows tempo changes`
- `music metronome counts in one or two bars at the opening tempo and meter`
- `music metronome clicks dotted quarters in 6/8 and counts a pickup back from its end`
- `music render adds the metronome only when asked`
- `music ops for editing are undoable and round-trip through the file`
- `music surface reads lyrics and blended chords`
- `music MIDI maps every preset and GM family deterministically`
- `music MIDI reads running status, sysex and type 0 channels`
- `music MIDI splits type 1 tracks by source track and channel`
- `music MIDI refuses type 2, SMPTE and malformed files clearly`
- `music MIDI imports tempo, meter, key changes and explicit pickups`
- `music MIDI quantizes early and late notes and reports moved endpoints`
- `music MIDI detects triplets and closes every tuplet group`
- `music MIDI combines chords, fills eight voices and drops the shortest ninth overlap`
- `music MIDI imports drum hits as per-bar auto patterns`
- `music MIDI attaches pedal and reports dropped controllers once per track`
- `music MIDI keeps pedal and mid-bar tempo times exactly`
- `music MIDI round-trips grid notes, tempo, meter and keys`
- `music MIDI exports the unchanged morning-light file as a valid SMF`
- `music MIDI exports arranged repeats, expressions, pedal and stepped tempo`
- `music MIDI reports format losses (lyrics too) and refuses exhausted melodic channels`
- `music ABC reads header fields, keys with modes and explicit accidentals`
- `music ABC reads lengths, broken rhythm, rests, ties, slurs and chords`
- `music ABC reads triplets and general tuplets and flattens the rest`
- `music ABC maps chord symbols, annotations and decorations`
- `music ABC reads repeats, endings, inline fields and partial bars`
- `music ABC reads voices, overlays, instruments and parts`
- `music ABC aligns lyrics with verses, hyphens, holds and skips`
- `music ABC picks a tune by X number and reports the others`
- `music ABC reports what it cannot keep and never invents notes`
- `music ABC round-trips feature fixtures deep-equal`
- `music ABC exports the Canon and reads back every note`
- `music ABC exports the starter and reads back every note`
- `music ABC exports chord symbols between notes on spacers`
- `music ABC reports export losses`
- `music ABC to MusicXML keeps the notes`
- `music MIDI preserves partial triplet beats and completing bars`
- `music MIDI handles silent files, collapsed notes and missing offs`
- `music MIDI retains the longer overlap and keeps chord velocities`
- `music MIDI shares sustain across source tracks and exports the final lift`
- `music MIDI allocates all fifteen melodic channels around percussion`
- `music MIDI plays tremolos, ornaments, accents and pizzicato`
- `music file round-trips every schema 3 mark`
- `music file round-trips every schema 4 field`
- `music parse refuses a chordVel of the wrong length and pedalAt out of order`
- `music arrange rolls arpeggios, shortens staccatissimo and accents marcato`
- `music arrange plays chord velocities and pedal marks inside an event`
- `music import explains only harmless deviations by rule`
- `musicxml keeps more than four voices per staff and numbers voices per measure`
- `musicxml imports unpitched percussion as drum tracks with General MIDI keys`
- `musicxml lengthens an overfull measure instead of dropping notes`
- `musicxml silences a notehead-less placeholder and gives its turn to the sounding note`
- `musicxml keeps a measure that ends early in every part short`
- `musicxml completes cross-staff tuplets with rests`
- `musicxml keeps the notes of a tuplet nested in another and of a tuplet a rounding slip overlaps`
- `musicxml leaves the after-grace of one staff sounding when the other staff has a cue note`
- `musicxml keeps a triplet whose third note is marked as a new start`
- `musicxml closes adjacent quarter-and-eighth triplets written without a normal type`
- `musicxml keeps arpeggios, staccatissimo, marcato and chord-member velocities`
- `musicxml applies the pedal to every staff at its exact time and merges stop-start into change`
- `musicxml keeps the level when a level and an accent dynamic meet`
- `music notation draws voices 5 to 8 like voices 3 and 4`
- `music notation ties voices 5 to 8 across a bar line`
- `music notation rolls a chord with a wavy line before it`
- `music notation draws a pedal mark inside an event at its time`
- `music notation draws a drum-voice notes track on a percussion staff`
- `music notation lays out a bar longer than its time signature`
- `music file round-trips several sources and a repair record`
- `music file round-trips a corrected OMR reading`
- `music parse refuses an ornament without its auxiliary and stray tremolo pairs`
- `music arrange plays extreme dynamics and accents with a recovery`
- `music arrange connects slurred notes and leaves the last one alone`
- `music arrange ramps a text crescendo like a hairpin`
- `music arrange splits measured, unmeasured and paired tremolos`
- `music arrange realises trills, turns and mordents from stored auxiliaries`
- `music arrange switches pizzicato and arco in play order`
- `music arrange places mid-bar tempo changes`
- `music arrange raises espressivo and accents marcato until the next dynamic or 8 bars`
- `music check reports an open slur`
- `music ops setExpression sets and clears schema 3 marks`
- `music ops transpose moves ornament auxiliaries`
- `music synth plays pizzicato short and plucked`
- `music synth enters slurred string notes without a new attack`
- `music synth keeps a slurred note within 6 dB of its bowed level on every pitch`
- `music synth holds a long bowed note between two recordings of different lengths`
- `music synth holds a long wind or brass note on every pitch`
- `music synth keeps a slurred quena note within 6 dB of the same note blown separately`
- `music synth speaks a separate double bass note from C4 to G4 within its first half second`
- `music synth starts a separate cello note from C4 to F5 without a noise tick`
- `music synth speaks a short separate stroke faster and starts it without a click`
- `music synth lets an accent fall back to the level after it`
- `musicxml keeps slurs, nested and across bars, and exports them`
- `musicxml keeps text crescendos with dashes and real wedges apart`
- `musicxml keeps extreme and accent dynamics and cross-checks sound dynamics`
- `musicxml keeps tremolos, ornaments with accidentals and wavy lines`
- `musicxml keeps pizz., arco, octave shifts, words, rehearsal marks and mid-bar tempos`
- `music notation draws slurs, nested and across systems`
- `music notation leaves a slur without a partner undrawn`
- `music notation draws a slur from one hand's staff to the other's`
- `music notation draws text crescendos with dashes and keeps wedges`
- `music notation draws tremolos, ornaments, techniques, ottavas, words and rehearsal marks`
- `music surface reads schema 3 marks`
- `music notation draws short notes, rests and double dots`
- `music notation draws a bracketed triplet numbered 3`
- `lyrics stand below a triplet bracket under the staff`
- `music notation draws grace groups before the main note`
- `music notation leaves a dangling grace to the check warning`
- `music notation draws a chord on one stem with per-key accidentals`
- `music notation aligns voices with opposite stems across staves`
- `music notation moves a rest of one voice clear of the other voice notes, by whole staff spaces`
- `music notation draws imported staccato dots by the notehead, away from the stem, in a space`
- `music notation draws key and time changes and sizes bars by length`
- `music notation draws a narrower pickup that carries the opening time signature`
- `music notation prints only the tempo changes a player needs`
- `music notation draws voltas and repeat barlines`
- `music score keeps schema 2 notation in a repeated bar written once`
- `music notation draws dynamics, hairpins, articulations and pedal marks`
- `music notation continues hairpins and tempo ramps across systems`
- `music score splits auto tracks at changing bar lengths`
- `music cursor and loop follow a tempo change and a 3/4 bar`
- `maps loop bands back through a tempo ramp and a pickup`
- `keeps the sounding length of a centred 3/4 measure rest`
- `music editor edits 64ths, 32nds and dotted 16ths with MuseScore keys`
- `music surface reads schema 2 notes, voices and bar changes`

- `music audio exports only supported compressed formats`
- `music ogg writes CRC, packet lacing, continued pages and EOS granules`
- `music opus resampling preserves stereo pitch and rejects images`
- `music opus uses encoder pre-skip and trims the final granule`
- `music mp3 encodes stereo audio into decodable CBR frames`
- `music compressed export runs in a worker without detaching playback`
- `music imports notation into a new gladmusic tab and shows its report`
- `music direct imports save gladmusic under the source basename with a fresh id`
- `music export menu writes every format through the shell`
- `music flac writes a valid STREAMINFO with the PCM's MD5`
- `music flac quantizes like the WAV export`
- `music flac decodes bit-exactly in FFmpeg`
- `music flac compresses tonal audio and stays near the PCM size for noise`
- `music score PDF lays the systems out on pages with title and page numbers`
- `music score PDF uses Letter where the locale does and A4 elsewhere`
- `music score PDF packs systems with print spacing`
- `music score PDF has no saved times: two exports give the same bytes`
- `music score exports lay the score out as written, with or without accompaniment`
- `music score PDF opens in pdf.js with its title in the text layer`
- `music score image draws music glyphs as paths on white paper`
- `music score PDF turns SVG paths, colours and transforms into PDF geometry`
- `music import cancellation and failure preserve the current score`
- `music kinds route notation files and keep generic XML as text`

- `music progressive render chunks equal the full render to the bit`
- `music progressive render from the start leaves the renderer ready to patch an edit`
- `music progressive render from a later place matches the full render below -90 dB`
- `music progressive render with the compressor off equals the full render`
- `music player preloads data files on open and on a preset change`
- `music player plays the first chunk and schedules later chunks back to back`
- `music player shows preparing until audio arrives and then plays by itself`
- `music player seeks while playing and sets the start while stopped`
- `music player clamps a seek to the active loop`
- `music player asks the worker to render from a seek first`
- `music render worker streams chunks for a long score and patches a small edit`
- `music layout maps a cursor x back to its tick`
- `music Canon plays within a second, shows preparing, and seeks to 1:00`
- `music MIME types are available to file dialogs and MusicXML cannot be renamed as text`
- `desktop music associations register each notation MIME type`

- `musicxml imports staves, voices, chords, grace, ties and tuplets losslessly`
- `musicxml preserves bar changes, expression, navigation and harmony`
- `musicxml reports unsupported semantics with source part and measure`
- `musicxml fills and reports unwritable timing mechanically`
- `musicxml reads timewise scores and guarded MXL containers`
- `musicxml refuses malformed XML and forged zip bombs`
- `musicxml exports auto tracks as quantized notes with barline ties`
- `musicxml spells pitches from the key signature: flats in flat keys, sharps in sharp keys`
- `musicxml batch writes native files and JSON line reports`
- `musicxml round-trips unedited CC0 OpenScore scores with every source note: lc6019054.mxl`
- `musicxml round-trips unedited CC0 OpenScore scores with every source note: lc6486443.mxl`
- `musicxml preserves short rests, dotted values, forward gaps and bar-end directions`
- `musicxml reads text crescendos as hairpins and lets a new hairpin end the last`
- `musicxml leaves cue notes silent`
- `musicxml closes a hairpin left open at the end and leaves out a slur start with no stop`
- `musicxml reads D.C. al Fine with a Fine bar without a report`
- `musicxml reports ninth voices and nested tuplets, ramps a lone rit., and keeps partial chord ties`

- `worker render errors reject pending samples and playback without leaving rendering busy`
- `the real render worker reports a tempo that is not a number and renders the corrected score`
- `worker error and messageerror events reject pending consumers and allow a later render (error)`
- `worker error and messageerror events reject pending consumers and allow a later render (messageerror)`
- `a setting that is not a number blocks synthesis and recovers after correction`
- `WAV export plays a file whose tempo is out of range clamped and keeps its tempo`
- `render errors follow the current dictionary and clear after correcting settings`
- `stop cancels Play waiting for its first render`
- `stop and disposal cancel Play waiting for audio activation (stop)`
- `stop and disposal cancel Play waiting for audio activation (dispose)`
- `disposal rejects pending render consumers`
- `auto-only scores have a finite empty melody layout`
- `auto-only scores show their accompaniment staves`
- `transposes selected notes by an octave with Ctrl or Command arrows`
- `bar toolbar actions use the selected bar and disable without a selection`
- `toolbar buttons keep an icon and a name when narrow screens hide their labels`
- `music toolbar buttons are never blank at 390 px` (`e2e/web/music.spec.ts`)
- `keyboard users switch tracks and add or edit a chord at the selected beat`
- `native controls keep Space and Enter while score Space toggles playback`
- `chord editors and context menus flip and clamp inside the viewport`
- `music check exposes structured issue values, ranges and locations`
- `issue tooltips format codes and locations using the current dictionary`
- `existing warnings, chord errors and full-score hints follow live language changes`
- `music feedback overlays use shared light and dark tokens while paper stays fixed`
- `music file round-trips the sample score byte-identically`
- `music parse rejects a tuplet group that does not close`
- `music file round-trips every schema 2 feature`
- `music ops keep every voice of every bar exactly full`
- `music ops make and remove a triplet`
- `music ops change a duration inside a tuplet within the group`
- `music ops insert and delete a grace note without bar time`
- `music ops setBar changes the time signature and re-fills the bars it governs`
- `music ops setExpression sets and clears marks`
- `music check reports a voice that is not full, a dangling grace note and an open hairpin`
- `music check pairs a cross-staff slur within its part`
- `music arrange plays a triplet in the time of two`
- `music arrange expands repeats and voltas`
- `music arrange follows D.C. al Fine and D.S. al Coda`
- `music arrange plays chords on one stem and ties each pitch`
- `music arrange shortens a pickup bar`
- `music arrange follows time-signature changes within a section`
- `music arrange maps tempo changes, ramps and fermatas to seconds`
- `music arrange scales velocities by dynamics and hairpins`
- `music arrange shortens staccato, raises accents and holds notes under the pedal`
- `music arrange plays grace notes before their main note`
- `music arrange plays after-graces at the end of the note before them`
- `music arrange plays two voices and joins ties within a voice`
- `music synth places notes through the tempo map`
- `music parse rejects unknown schema versions and malformed bars`
- `music parse rejects duplicate chord beats with the bar path`
- `music parse refuses an unknown field and names its path`
- `music file round-trips extensions byte-identically at the envelope, track and section`
- `music parse refuses extensions that are not a JSON object`
- `music ops carry extensions through and duplicateSection and duplicateTrack copy them`
- `music schema file matches the zod schema`
- `music ops keep every bar exactly full`
- `music ops transpose diatonically within the key`
- `music ops reject an unknown chord symbol with the op index and usage`
- `music ops are atomic`
- `music ops enforce bar limits atomically and round-trip at capacity`
- `music ops enforce section limits atomically and round-trip at capacity`
- `music ops enforce implicit form growth atomically and round-trip at capacity`
- `music ops enforce the form limit atomically and round-trip at capacity`
- `music ops allow adding a section with the maximum bar count`
- `music check reports underfull bars, unknown chords and notes out of range`
- `music arrange expands auto tracks from chords and patterns`
- `music arrange preserves harmony changes from unsorted chord entries`
- `music arrange joins tied notes across a bar line`
- `music arrange drops a tie across an underfull bar without moving the next note`
- `music arrange keeps the sample bass events unchanged`
- `music arrange preserves bass hits from earlier repetitions and mid-bar chords`
- `music arrange traverses bass patterns linearly for a long sustained chord`
- `music sample has 27 bars and lasts the reference length within a beat`
- `music synth renders deterministically for the same score and seed`
- `music master compression brings a quiet solo opening within 3 to 5 dB of a loud ensemble`
- `music master compression never clips with the limiter and keeps loud peaks`
- `music master compression renders deterministically and equals partial and incremental renders`
- `music master compression off is bit-identical to the schema 3 chain`
- `music file writes compression only when it is stored`
- `music ops setMaster stores compression only when it is not the default`
- `music import mix spreads a string quartet like the stage`
- `music import mix keeps a solo piano centred and voice with piano close`
- `music import mix seats mixed ensembles, lowers inner voices and the bass`
- `music import mix never changes notes and is reported as information`
- `music MIDI import gets the default mix per source track`
- `the master tab turns gentle compression off and on and sets its amount`
- `music synth partial render equals the matching slice of a full render`
- `music synth keeps the sample's peak below 0 dBFS`
- `music renderer re-renders only the changed track and bar`
- `every preset is in exactly one menu family`
- `every preset declares whether it is monophonic`
- `every preset has an author`
- `every preset parses with its parameters and keeps an unknown one, which check reports`
- `check reports a preset parameter outside its range`
- `the schema file lists every preset`
- `a family voice renders through renderVoice as its family tests render it`
- per voice: `<preset> renders deterministically`, `<preset> is in tune within 10 cents
over its range`, `<preset> has a common level at velocity 1`, `<preset> has no DC
offset`, `<preset> starts and ends without a click`, `<preset> decays after the attack`
  / `sustains while held` / `dies away`, `<preset> renders within <budget> ms per note-second`
- `every preset, preset family and parameter has an English label`
- `music wav encodes 16-bit and 24-bit headers correctly`
- `music surface applies ops as one undoable step`
- `music surface undoes a run only while it is the latest change`
- `music editor opens the sample, plays, edits a note and exports wav and mp3` (E2E, Chromium)
- `music editor exports FLAC, a PDF score and score images` (E2E, Chromium)
- `music editor makes no third-party requests` (E2E: no jsDelivr font fetch)
- `check-web-build keeps music out of the initial shell bundle`
- `music marks: a slur runs from the first selected note to the last with a free number`
- `music marks: remove slur takes both ends of every slur touching the selection`
- `music marks: S toggles the slur over exactly the selection`
- `music marks: tremolo and ornaments go on every selected note, rests skipped`
- `music marks: a level dynamic marks the first note, an accent every selected note`
- `music marks: pizz. and arco mark the first selected note`
- `music marks: 8va spans the selection and ends on the next event`
- `music marks: a hairpin or text crescendo spans the selection`
- `music marks: expression words and rehearsal marks at the first selected note`
- `music marks tab edits the selection through undoable ops`
- `music marks: slur, trill and pizz. are saved and undone`
