<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-video

The video viewer: play an MP4, WebM, MOV or M4V, step frames, grab a frame, cut a part and
save it as WebM, MP4 or GIF. It is not the Video editor (new Video documents, behind
`FEATURE_VIDEO`; [video.md](../../docs/spec/video.md)), which this package does not gate on.

## Public API

- `.`: `mountEditor(container, context)` and `EXTENSIONS` (`mp4`, `webm`, `mov`, `m4v`);
  the viewer module loads from there on use.
- `./formats`: which Save As formats this browser can encode (probed, nothing loaded).
- `./gif`: Save As GIF's writer with gifenc (DOM-free).
- `./gif-settings`: its width and frame-rate choices, start values, limits and size (no
  gifenc).
- `./video-gif`: a video file's GIF in a browser (a hidden `<video>` sought frame by
  frame); the CLI runs it on its design page (`convert clip.mp4 --to gif`).
- `./media`: the Mediabunny readers and writers used, also by the 3D editor's video export.

`apps/scene3d` imports `./formats`, `./gif`, `./gif-settings` and `./media`; `packages/cli`
imports `./gif-settings` and `./video-gif`.

## Layout

- `src/viewer.svelte.ts`, `src/VideoView.svelte`: the viewer on the shared frame.
- `src/cut.ts`: the cut's range logic; `src/plan.ts`: what a WebM or MP4 Save As writes
  (copied or re-encoded streams), both DOM-free.
- `src/encode.ts`: writing the part (WebCodecs through Mediabunny, else MediaRecorder);
  `src/hidden-video.ts`: the hidden copy it and the GIF seek or record.
- `src/ask-gif.ts`, `src/GifDialog.svelte`: Save As GIF's Width and Frame rate dialog.
- `src/reader.ts`: what the agent reads; `src/i18n.ts`, `src/locales/`: dictionaries.
- `tests/`: cut, plan, formats, GIF and reader tests.

## Tests

- `bun run --filter @gladoffice/viewer-video test` and `bun run --filter @gladoffice/viewer-video typecheck`
- E2E: `e2e/web/file-menu-actions.spec.ts` (Save As), `e2e/web/video.spec.ts`.
- CLI: `packages/cli/tests/video-gif.test.ts` (`convert clip.mp4 --to gif`).

## Rules

- Every encoder and muxer loads only on its own Save As (viewers.md, Budgets).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Video, Budgets).
