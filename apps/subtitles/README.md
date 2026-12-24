<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/subtitles

The Subtitle editor (Svelte 5): a table of cues, the chosen cue's fields, timing tools, checks,
find and replace, and a linked video or sound with its waveform. The shell mounts it in its page
for the `subtitles` kind (`apps/web/src/page-editors.ts`). The files, the edits, the checks and
the op catalogue are in `@gladoffice/subtitles-core`; this app only draws and calls them.

## Public API

- `.`: `mountEditor(container, context)` (the editor contract of `@gladoffice/platform`).
- `./agent/surface`: `subtitleTools` and the agent surface (`subtitles_read`, `subtitles_apply`,
  `subtitles_check`, `guide`), loaded with the first agent call.

## Layout

- `src/mount.svelte.ts`: opening and saving, with what a save would lose.
- `src/controller.svelte.ts`: the document, its history, the selection and the linked media.
- `src/SubtitleEditor.svelte`, `src/CueTable.svelte` (only the rows in view are in the page),
  `src/CueFields.svelte`, `src/TimeField.svelte`.
- Loaded on use: `src/MediaPane.svelte` with `src/wave.ts`, `src/TimingDialog.svelte`,
  `src/FindBar.svelte`, `src/ask-losses.ts`, `src/ShortcutsList.svelte`, `src/command-search.ts`.
- `src/i18n.ts`, `src/locales/`: the editor's strings.

## Test

- `bun run --filter @gladoffice/subtitles test` and `bun run --filter @gladoffice/subtitles typecheck`

E2E: `e2e/web/subtitles.spec.ts`.

## Rules

- A document is immutable, and an edit is a function of the core package: the file is unedited
  while the document is the very object it was read into.
- A linked video or sound is never stored and never leaves the page.
- Colours only from theme tokens (the kind colour is `--kind-subtitles*`).
- UI strings by key in `src/locales/`; translations are not written by coding agents.

Spec: [docs/spec/subtitles.md](../../docs/spec/subtitles.md) (9. The editor).
