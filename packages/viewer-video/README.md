<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-video

The video viewer: play an MP4, WebM, MOV or M4V, step frames, grab a frame, cut a part and
save it as WebM, MP4 or GIF. It is not the Video editor (new Video documents, behind
`FEATURE_VIDEO`; [video.md](../../docs/spec/video.md)), which this package does not gate on.

## Public API

- `.`: `mountEditor(container, context)` and `EXTENSIONS` (`mp4`, `webm`, `mov`, `m4v`);
  the viewer module loads from there on use.
- `./formats`: which Save As formats this browser can encode (probed, nothing loaded).
- `./gif`: Save As GIF with gifenc.
- `./media`: the Mediabunny readers and writers used, also by the 3D editor's video export.

`apps/scene3d` imports `./formats`, `./gif` and `./media`.

## Layout

- `src/viewer.svelte.ts`, `src/VideoView.svelte`: the viewer on the shared frame.
- `src/cut.ts`: the cut's range logic; `src/plan.ts`: what a WebM or MP4 Save As writes
  (copied or re-encoded streams), both DOM-free.
- `src/encode.ts`: writing the part (WebCodecs through Mediabunny, else MediaRecorder).
- `src/reader.ts`: what the agent reads; `src/i18n.ts`, `src/locales/`: dictionaries.
- `tests/`: cut, plan, formats, GIF and reader tests.

## Tests

- `bun run --filter @gladoffice/viewer-video test` and `bun run --filter @gladoffice/viewer-video typecheck`
- E2E: `e2e/web/file-menu-actions.spec.ts` (Save As).

## Rules

- Every encoder and muxer loads only on its own Save As (viewers.md, Budgets).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (Video, Budgets).
