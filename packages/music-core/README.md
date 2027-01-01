<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/music-core

The DOM-free core of GladOffice music: the score model and the compact `.gladmusic` format, the op catalogue shared by the editor, its agent and the CLI, check, harmonizer,
arranger, MusicXML/MIDI/ABC interchange, the synthesizer, sound effects, WAV and FLAC. It
runs in the browser, Workers and Node, with no DOM and no Web Audio. The editor is
`apps/music`, the pieces `@gladoffice/music-library`, audio documents `@gladoffice/audio-core`.

## Public API

- `.`: the model, `parseMusicFile`, `serialize`, `readMusicText`, `writeMusicText`, `MUSIC_OP_NAMES`, `applyMusicOps`,
  `checkScore`, `ACCOMPANIMENT_STYLES`, `renderScore`, `MusicRenderer`, `encodeWav`, and
  `importMusicXml`, `importMidi`, `importAbc` with their `export*` pairs; the song's metadata
  helpers `byline`, `composersText`, `withComposers`, `freeLicenseOf`, `fromSourceRecord` and
  `soundTags` (`src/file-meta.ts`).
- `./file-text`: `readMusicText` and `writeMusicText` without the zod gate (the file's grammar).
- `./practice` (the score at a slower speed), `./record-take` (a take from a MIDI keyboard onto the
  grid), `./played-notes` (tied events as one note), `./sound-file` (`.gladsound` documents read,
  written and rendered).
- `./engine`: the synthesizer engine. `./data`: loading its data files on demand.
- `./stems`: `scoreStems(doc, options)`, each track of a score rendered alone, one at a time. `./stem-files`: `writeStems`, the loop that hands every stem to a writer, for the editor and the CLI.
- `./conform`: film timing, `conformPlan(anchors, options)` (a bar plan and its ops from a film's
  anchors) and `scoreTimeline(doc)` (each played bar's start second, tempo and meter).
- `./sfx`, `./sfx-ids`: sound effects for slides (`sfx-ids`: the ids alone, for a first open; `./sfx-list`: each sound's name, category and tags, `SFX_CATEGORIES`; `./sfx` loads the recipes by group, `loadSfx`; docs/spec/sound-effects.md, A library of over 1,000 sounds). `./sfx-find`: `findSounds(query)`, the agents' search. `./sfx-search`: `searchSfx(query, names, lang, positions?)`, the sound library's search, and `sfxBrowseOrder(uses?)`, its order without a query (docs/spec/libraries.md, 8; the counts in `src/sfx/usage.json`, written by the template build). `./flac`: the FLAC encoder.

## Layout

- `src/`: `model.ts`, `file-text.ts` (the grammar), `file.ts` (the strict gate), `file-version.ts` (the version, no imports), `file-meta.ts` (`meta`: the common metadata and `transcription`), `preset-compat.ts` (renamed and removed presets and parameters: the alias tables, the fallback preset, `effectiveParams`), `file-schema.ts` (the JSON Schema; `file-schema.json` is its generated copy, `bun run gen:gladmusic-schema`), `ops.ts`, `check.ts`, `arrange.ts`, `harmonize.ts`, `styles.ts`, …
- `src/interchange/`: MusicXML, MIDI, ABC. `src/synth/`: engine, instruments, master. `src/sfx/`.
- Instrument sounds as data (docs/spec/music.md): `src/synth/voice-data.ts` (the voice format, engine 1's node vocabulary, `presetVoice`), `src/synth/voice-check.ts` (the strict check of a kept voice, loaded on use: `openMusicFile`, `loadVoiceCheck`; `@gladoffice/music-core/voice-check`), `src/synth/voice-render.ts` (the engine that plays a voice; `renderVoice` by preset), `src/synth/core-voices.ts` (the eight original presets as graphs), `src/played-track.ts` (`trackVoice`: a kept voice or the preset's; `keepSounds`). `scripts/voice-render-check.ts` renders the music library with a baseline music-core and this one and compares the samples.
- `src/sing/`: the robot singer's words (docs/spec/music/singer.md): `verse.ts` and `phrases.ts` (score to phrases), `words.ts` with `english.ts`, `spelling.ts` (rules for French, Portuguese, Spanish, Italian, German; those of eight more languages are `models/sing-<lang>.txt`, and `tools/sing-spelling-error.ts` measures them) and `letters.ts` (words to phones), `phones.ts`. `./arpabet`, `./letter-to-sound` and `./lexicon-en` (the English words, from `tools/sing-data.ts`) are shared with `packages/tts`. The voices `singer` and `singerHigh` are in `src/synth/instruments/singer.ts`; what sings is one lazy part (`singing.ts` through `on-use.ts`), which `loadDataFor` loads for a score with a singer.
- `models/`: per-preset data files (`.bin` spectral models, `.json` body responses, the singer's Chinese readings `sing-zh.txt` from `tools/sing-data.ts`, its spelling rules, written by hand), fetched on use.
- `tests/`: unit tests.
- `scripts/`: MusicXML import, demos, bench. `tools/analyze/`, `tools/lilypond/`: model building.

## Test

- `bun run --filter @gladoffice/music-core test` and `bun run --filter @gladoffice/music-core typecheck`
- E2E: `e2e/web/music*.spec.ts`

## Rules

- Generated, do not edit by hand: the `models/` files (written by the analysis tools in `tools/analyze/`).
- No DOM and no Web Audio. Model data stays out of JS chunks (hashed assets, loaded on use).
- Models come only from public-domain or unrestricted recordings; never CC-BY; no audio ships.

Spec: [docs/spec/music.md](../../docs/spec/music.md) ([score-model](../../docs/spec/music/score-model.md), [format-ops](../../docs/spec/music/format-ops.md),
[synthesizer](../../docs/spec/music/synthesizer.md)), `docs/spec/music-*.md`, [docs/spec/sound-effects.md](../../docs/spec/sound-effects.md).
