<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/music-core

The DOM-free core of GladOffice music: the score model and `.gladmusic` format (with JSON
Schema), the op catalogue shared by the editor, its agent and the CLI, check, harmonizer,
arranger, MusicXML/MIDI/ABC interchange, the synthesizer, sound effects, WAV and FLAC. It
runs in the browser, Workers and Node, with no DOM and no Web Audio. The editor is
`apps/music`, the pieces `@gladoffice/music-library`, audio documents `@gladoffice/audio-core`.

## Public API

- `.`: the model, `parseMusicFile`, `serialize`, `gladmusicJsonSchema`, `MUSIC_OP_NAMES`, `applyMusicOps`,
  `checkScore`, `ACCOMPANIMENT_STYLES`, `renderScore`, `MusicRenderer`, `encodeWav`, and
  `importMusicXml`, `importMidi`, `importAbc` with their `export*` pairs.
- `./engine`: the synthesizer engine. `./data`: loading its data files on demand.
- `./conform`: film timing, `conformPlan(anchors, options)` (a bar plan and its ops from a film's
  anchors) and `scoreTimeline(doc)` (each played bar's start second, tempo and meter).
- `./sfx`, `./sfx-ids`: sound effects for slides (`sfx-ids` also has each sound's category and tags, `SFX_CATEGORIES`). `./sfx-search`: `searchSfx(query, names, lang)`, the sound effects library's search, and `sfxBrowseOrder(uses?)`, its order without a query (docs/spec/libraries.md, 8; the counts in `src/sfx/usage.json`, written by the template build). `./flac`: the FLAC encoder.

## Layout

- `src/`: `model.ts`, `file.ts`, `ops.ts`, `check.ts`, `arrange.ts`, `harmonize.ts`, `styles.ts`, …
- `src/interchange/`: MusicXML, MIDI, ABC. `src/synth/`: engine, instruments, master. `src/sfx/`.
- `models/`: per-preset data files (`.bin` spectral models, `.json` body responses), fetched on use.
- `schema/gladmusic-<n>.json`: the published JSON Schema per schema version. `tests/`: unit tests.
- `scripts/`: schema writer, MusicXML import, demos, bench. `tools/analyze/`, `tools/lilypond/`: model building.

## Test

- `bun run --filter @gladoffice/music-core test` and `bun run --filter @gladoffice/music-core typecheck`
- `bun run --filter @gladoffice/music-core schema` (rewrites schema/gladmusic-4.json); E2E: `e2e/web/music*.spec.ts`

## Rules

- Generated, do not edit by hand: `schema/gladmusic-4.json` (`scripts/write-schema.ts`) and the
  `models/` files (written by the analysis tools in `tools/analyze/`).
- No DOM and no Web Audio. Model data stays out of JS chunks (hashed assets, loaded on use).
- Models come only from public-domain or unrestricted recordings; never CC-BY; no audio ships.

Spec: [docs/spec/music.md](../../docs/spec/music.md) ([score-model](../../docs/spec/music/score-model.md), [format-ops](../../docs/spec/music/format-ops.md),
[synthesizer](../../docs/spec/music/synthesizer.md)), `docs/spec/music-*.md`, [docs/spec/sound-effects.md](../../docs/spec/sound-effects.md).
