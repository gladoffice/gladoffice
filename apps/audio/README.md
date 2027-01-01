<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/audio

The Audio editor (Svelte 5): waveforms, selection and edits, effects, several tracks,
volume and pan curves, labels, recording from the microphone, speech to text, playback through
Web Audio, and Save As in WAV, FLAC, MP3, Ogg Opus and M4A. A project is a `.gladaudio`; a
synthesized sound is a `.gladsound`, whose layers it edits. The shell mounts it in its page for the `audio` kind
(`apps/web/src/page-editors.ts`). The document model, the edits, the effects and the op
catalogue are in `@gladoffice/audio-core`; this app only drives and draws them.

## Public API

- `.`: `mountEditor(container, context)` (the editor contract of `@gladoffice/platform`).
- `./agent/surface`: the agent surface.
- `./sound-library`: `SoundBrowser.svelte`, the sound library's view for the shell's library dialog
  (`lang`, `category?`, `query?`, `href?`, `onView?`, `onpick({ id, name })`, `busy?`; docs/spec/libraries.md, 4).
- `./sound-file`: `soundFile(id, name)`, a built-in sound rendered at 48 kHz as `<name>.wav`.

## Layout

- `src/mount.svelte.ts`, `src/AudioEditor.svelte`, `src/Track.svelte`, the dialogs: the UI.
- `src/controller.svelte.ts`: state and commands; every edit is an op of `@gladoffice/audio-core/ops`.
- `src/decode.ts`, `src/player.ts`, `src/recorder.ts`, `src/view.ts`: open, play, record, timeline maths.
- `src/effects.ts`, `src/effect-run.ts`, `src/effect.worker.ts`: effects run in a worker.
- `src/LabelStrip.svelte`: the labels under the ruler, loaded once the document has one (docs/spec/audio.md, Labels).
- `src/SoundPicker.svelte`: the Sound effects button's popover of built-in sounds, loaded when it first opens (names from `@gladoffice/music-library/sound/label-names`, sounds from `@gladoffice/music-core/sfx` on use), ending with the Sound library… link.
- `src/TrackCurve.svelte`: a track's curve lane; `src/SoundLayers.svelte`: a `.gladsound`'s layers;
  `src/transcribe.ts`: Transcribe speech (`@gladoffice/stt`); `src/project.ts`: `.gladaudio`; `src/score.ts`: a score as a track.
- `src/sound-library/`: the sound library's view, its own dictionary and `soundFile`.
- `src/formats.ts`, `src/encode/`: Save As formats, the M4A writer, WebCodecs, the encode worker.
- `src/agent/`: the agent surface (`audio_read`, `audio_apply`, `audio_check`), loaded on first call.
- `src/i18n.ts`, `src/locales/`: the editor's strings.
- `tests/`: editor, agent, formats and muxer tests.

## Test

- `bun run --filter @gladoffice/audio test` and `bun run --filter @gladoffice/audio typecheck`

E2E: `e2e/web/audio.spec.ts` and the other `e2e/web/audio-*.spec.ts`.

## Rules

- First open at most 150 KiB Brotli; every encoder, noise reduction and stretch load on use.
- Colours only from theme tokens (`packages/ui/src/tokens.css`; the kind colour is `--kind-audio*`).
- UI strings by key in `src/locales/`; translations are not written by coding agents.
- The microphone is asked for only when the user presses Record.

Spec: [docs/spec/audio.md](../../docs/spec/audio.md) (Editor, Formats, AI, Budgets).
