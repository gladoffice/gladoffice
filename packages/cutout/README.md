<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/cutout

Remove Background for every editor's pictures: the shared dialog, the colour method
(clear a picked background colour) and the one-click subject cut-out (U²-Net small in
onnxruntime-web, in a worker). Also the image editor's AI Upscale & Enhance (Real-ESRGAN
general x4v3: 2×, 4× or Enhance at the same size), in the same worker and runtime.
Everything loads on first use. An editor opens a dialog and applies the returned picture
through its own undoable change; this package changes no document. The image editor
(`@gladoffice/image-editor`) uses the same dialogs on a layer.

## Public API

- `.`: `openRemoveBackground({ src, lang, signal?, target? })` resolves with
  `{ dataUrl, pixels }` on Apply, or `null` on Cancel or abort.
- `./colour`: `removeBackground`, `cornerColor` (pure pixel functions).
- `./mask`: `resample`, `modelInput`, `subjectMask`, `feather` (pure plane work, no model;
  `@gladoffice/living-photo` resamples with it).
- `./subject`: `findSubject`, `isStored` (the worker client of the one-click cut-out).
- `./upscale`: `upscale(pixels, scale, { onDownload?, onTiles?, signal? })` resolves with
  the RGBA picture `scale` (1, 2 or 4) times larger, alpha 255; `isUpscaleStored()`;
  `upscaleSize`, `fitsMaxSide`.
- `./upscale-dialog`: `openUpscale({ pixels, lang, maxSide, target?, signal? })`, AI Upscale &
  Enhance's dialog; resolves with `{ scale, pixels }` on Apply, or `null`.
- The models are served from the build's `cutout/<hash>/` folder and onnxruntime-web from the
  shared `ort/<hash>/` folder, both through `@gladoffice/heavy-files`
  (`apps/web/config/heavy-files.ts` declares them).

## Layout

- `src/RemoveBackgroundDialog.svelte`, `src/UpscaleDialog.svelte`: the dialogs.
  `src/colour.ts`, `src/mask.ts`: pixel work.
- `src/channel.ts`, `src/worker.ts`, `src/protocol.ts`: the one models worker (both models,
  one runtime), its messages; `src/client.ts` and `src/upscale-client.ts` ask it.
- `src/upscale-tiles.ts`: AI Upscale & Enhance's tiles (256 px with a 34 px margin, the model's
  receptive field, so tiled equals whole) and the area filter for 2× and Keep size.
- `src/i18n.ts`, `src/locales/`: strings (English bundled). `tests/`: unit tests.
- `assets/`: `u2netp_fp16.onnx`, `realesr-general-x4v3_fp16.onnx` and their licences;
  `tools/convert-upscale.py`: how the Real-ESRGAN model was converted (provenance; the build
  does not run it); `assets/inpaint/`: the licence of the image editor's AI fill model
  (MI-GAN 512, fp16), whose file is the `inpaint` release pack in `inpaint/` (not in git;
  `bun run assets:fetch`). All recorded in `ASSET-MODIFICATIONS.md`.
- `@gladoffice/cutout/folder`: the page's URLs of the models' folder (`cutout/<hash>/`) and the
  runtime's (`ort/<hash>/`), and the models' names, shared by Remove Background, AI Upscale &
  Enhance and the image editor's AI fill (all open onnxruntime through
  `@gladoffice/heavy-files/ort`).

## Test

- `bun run --filter @gladoffice/cutout test` and `bun run --filter @gladoffice/cutout typecheck`

`tests/upscale-model.test.ts` runs the real upscale model in onnxruntime-web's WebAssembly
build under Node.

E2E: `e2e/web/remove-background.spec.ts`, `e2e/web/image-editor-upscale.spec.ts`. Note: the
root `test:all` and `typecheck:all` do not run this package; `test` and `typecheck` at the
root do.

## Rules

- The models and runtime are never precached or bundled; the page loads them on first use.
- UI strings through `src/locales/` keys; translations are not written by coding agents.
  Colours only from theme tokens (`packages/ui/src/tokens.css`).

Spec: [docs/spec/editors.md](../../docs/spec/editors.md) (Remove Background), [docs/spec/image-editor.md](../../docs/spec/image-editor.md) (AI Upscale & Enhance), [docs/spec/architecture.md](../../docs/spec/architecture.md) (Heavy files on use).
