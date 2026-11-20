<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/cutout

Remove Background for every editor's pictures: the shared dialog, the colour method
(clear a picked background colour) and the one-click subject cut-out (U²-Net small in
onnxruntime-web, in a worker). Everything loads on first use. An editor opens the dialog and
applies the returned picture through its own undoable change; this package changes no
document. The picture editor (`@gladoffice/image-editor`) uses the same dialog on a layer.

## Public API

- `.`: `openRemoveBackground({ src, lang, signal?, target? })` resolves with
  `{ dataUrl, pixels }` on Apply, or `null` on Cancel or abort.
- `./colour`: `removeBackground`, `cornerColor` (pure pixel functions).
- `./mask`: `resample`, `modelInput`, `subjectMask`, `feather` (pure plane work, no model;
  `@gladoffice/living-photo` resamples with it).
- `./subject`: `findSubject`, `isStored` (the worker client of the one-click cut-out).
- The model is served from the build's `cutout/<hash>/` folder and onnxruntime-web from the
  shared `ort/<hash>/` folder, both through `@gladoffice/heavy-files`
  (`apps/web/config/heavy-files.ts` declares them).

## Layout

- `src/RemoveBackgroundDialog.svelte`: the dialog. `src/colour.ts`, `src/mask.ts`: pixel work.
- `src/client.ts`, `src/worker.ts`, `src/protocol.ts`: the worker, its messages and the model's name.
- `src/i18n.ts`, `src/locales/`: strings (English bundled). `tests/`: unit tests.
- `assets/`: `u2netp_fp16.onnx` and its licences; `assets/inpaint/`: the licence of the picture
  editor's AI fill model (MI-GAN 512, fp16), whose file is the `inpaint` release pack in
  `inpaint/` (not in git; `bun run assets:fetch`). Both recorded in `ASSET-MODIFICATIONS.md`.
- `@gladoffice/cutout/folder`: the page's URLs of the models' folder (`cutout/<hash>/`) and the
  runtime's (`ort/<hash>/`), and the AI fill model's name, shared by Remove Background and the
  picture editor's AI fill (both open onnxruntime through `@gladoffice/heavy-files/ort`).

## Test

- `bun run --filter @gladoffice/cutout test` and `bun run --filter @gladoffice/cutout typecheck`

E2E: `e2e/web/remove-background.spec.ts`. Note: the root `test:all` and `typecheck:all`
do not run this package; `test` and `typecheck` at the root do.

## Rules

- The model and runtime are never precached or bundled; the page loads them on first use.
- UI strings through `src/locales/` keys; translations are not written by coding agents.
  Colours only from theme tokens (`packages/ui/src/tokens.css`).

Spec: [docs/spec/editors.md](../../docs/spec/editors.md) (Remove Background), [docs/spec/architecture.md](../../docs/spec/architecture.md) (Heavy files on use).
