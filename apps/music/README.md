<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/music

The Music editor (Svelte 5) for `.gladmusic`: the score drawn with VexFlow, note, chord
and lyrics entry, guitar and bass tablature, a piano roll and a drum grid, recording from a MIDI keyboard or a hummed melody,
tracks and their instruments, playback through the in-browser synthesizer in a Worker, import of
MusicXML, MuseScore, MIDI and ABC, export as audio, as one file per track and as score PDF or
image, and the agent surface. The shell mounts it in its page. Score model, ops and
synthesizer are `@gladoffice/music-core`; the pieces are `@gladoffice/music-library`.

## Public API

- `.`: `mountEditor(container, context)` (the editor contract of `@gladoffice/platform`).
- `./audio-encode`: compressed audio export (MP3, Ogg, M4A, FLAC) in a short-lived Worker,
  also used by the artboard's background music.

## Layout

- `src/mount.svelte.ts`, `src/MusicEditor.svelte`, `ScoreView`, `roll/PianoRoll`, `IssueList`, `Panel`, `PianoKeyboard`, …: the UI.
- `src/controller.svelte.ts`, `src/entry.ts`: state, commands, note entry (each edit one op batch).
- `src/notation.ts`, `layout.ts`, `full-score.ts`: drawing; `player.svelte.ts`, `render-worker.ts`: playback.
- `src/import-score.ts`, `src/import-worker.ts`, `src/score-export.ts`, `src/score-pdf.ts`,
  `src/audio-formats.ts`, `src/audio-encode.ts`, `src/audio-worker.ts`, `src/aac-encode.ts`:
  import and export (the format list at open, the encoder when an export starts).
- `src/roll/`, `src/DrumGrid.svelte`, `src/hum/`, `src/midi-in.ts`, `src/stems.ts`: the piano roll, the
  drum grid, Record melody, MIDI input and the export per track; `src/late/`: what loads after opening.
- `src/agent/surface.ts`: `music_read`, `music_apply`, `music_check`, `music_harmonize`, `guide`.
- `src/strings.ts` (English, defines the keys), `src/i18n/<lang>.ts`: the editor's strings.
- `tests/`: editor, notation, playback, export, agent and schema tests.

## Test

- `bun run --filter @gladoffice/music test` and `bun run --filter @gladoffice/music typecheck`

E2E: `e2e/web/music.spec.ts` and the other `e2e/web/music-*.spec.ts`; `home-music.spec.ts`.

## Rules

- Every edit, the user's or the agent's, goes through music-core ops as one undoable step.
- Colours only from theme tokens; strings by key, translations not written by coding agents.

Spec: [docs/spec/music.md](../../docs/spec/music.md), mainly [music/editor.md](../../docs/spec/music/editor.md)
and [music/interchange.md](../../docs/spec/music/interchange.md).
