<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/cutout

Remove Background for every editor's pictures: the shared dialog, the colour method
(clear a picked background colour) and the one-click subject cut-out (U²-Net small in
onnxruntime-web, in a worker). Also Smart Upscale & Enhance for the image editor, Design and Slides
(Real-ESRGAN general x4v3: 2×, 4× or Enhance at the same size), in the same worker and runtime.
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
- `./node`: `nodeSubject(dir)`, the same cut-out in Node for the command line, and
  `nodeDenoise(dir)`, Smart Denoise there: the worker's steps on onnxruntime-web's WebAssembly
  build, the model read from `dir` (nothing fetched).
- `./upscale`: `upscale(pixels, scale, { onDownload?, onTiles?, signal? })` resolves with
  the RGBA picture `scale` (1, 2 or 4) times larger with the picture's own alpha, and `ms`,
  the model's time for the whole picture without a fresh session's warm-up; aborting stops its
  tiles. `denoise(pixels, options)`: the same for Smart Denoise at the picture's size.
  `firstUseMegabytes(model?)`, `isDownloadError`, `jobTexts(code, model?)` (the editor's words
  while the job runs in the background), `upscaleSize`, `fitsLimits`, `workPixels`,
  `formatDuration`.
- `./upscale-dialog`: `openUpscale({ pixels, lang, maxSide, maxArea?, target?, signal? })`, Smart
  Upscale & Enhance's dialog with its preview and estimate; resolves with `{ scale, estimateMs }` on
  Apply (the editor runs the job), or `null`. `openDenoise({ pixels, lang, target?, signal? })`,
  the same dialog for Smart Denoise; resolves with `{ keepGrain, estimateMs }`, or `null`.
  `openColorize({ pixels, lang, target?, signal? })`, the same dialog for Colorize; resolves
  with `{ strength, ab }` (the model's one run), or `null`.
- `./larger`, `./LargerModel.svelte`: the larger models of the desktop app (`LARGER_MODELS`) and the
  line that offers to download one (docs/spec/desktop.md, Larger AI models). Their files are the
  `larger` pack in `larger/`.
- `./colorize`: `colorizeAb(pixels, { onDownload?, signal? })` runs Colorize's model (DDColor
  tiny) once on the picture's 512 × 512 grey (made on the page) and resolves with its a*b* at
  512 × 512 and `ms`; `colorizeMerge(pixels, ab, strength, signal?)` gives the coloured picture
  (the picture's own lightness and alpha) from the models worker, and `mergeChroma` the same on
  the page for a small preview, so a strength change never reruns the model
  (docs/spec/image-editor.md, Colorize).
- The models are served from the build's `cutout/<hash>/` folder and onnxruntime-web from the
  shared `ort/<hash>/` folder, both through `@gladoffice/heavy-files`
  (`apps/web/config/heavy-files.ts` declares them).

## Layout

- `src/RemoveBackgroundDialog.svelte`, `src/UpscaleDialog.svelte`: the dialogs.
  `src/colour.ts`, `src/mask.ts`: pixel work.
- `src/channel.ts`, `src/worker.ts`, `src/protocol.ts`: the one models worker (both models,
  one runtime, a long upscale that lets short requests run between its tiles, a `cancel` that
  stops an upscale's tiles, the GPU's fallback to WebAssembly, the worker ended after two
  minutes with no request), its messages; `src/client.ts` and `src/upscale-client.ts` ask it.
- `src/upscale-tiles.ts`: the tiles of every tiled model (`TILE_MODELS`): Smart Upscale &
  Enhance's (256 px with a 34 px margin, the model's receptive field, so tiled equals whole) and
  Smart Denoise's (32 px margin, each tile padded to a multiple of 16), the colours under
  transparency filled first, the area filter for 2× and Keep size, the picture's alpha at the
  new size, and the estimate.
- `src/i18n.ts`, `src/locales/`: strings (English bundled). `tests/`: unit tests.
- `assets/`: `u2netp_fp16.onnx`, `realesr-general-x4v3_fp16.onnx` and their licences;
  `tools/convert-upscale.py`: how the Real-ESRGAN model was converted (provenance; the build
  does not run it); `assets/inpaint/`: the licence of the image editor's AI fill model
  (MI-GAN 512, fp16), whose file is the `inpaint` release pack in `inpaint/` (not in git;
  `bun run assets:fetch`); `assets/denoise/`: the licence of Smart Denoise's model
  (NAFNet-SIDD-width32, fp16), the `denoise` release pack in `denoise/`, converted by
  `tools/convert-nafnet.py` (provenance); `assets/colorize/`: the licence of the Colorize model (DDColor tiny,
  fp16 weights), whose file is the `colorize` release pack in `colorize/`, and
  `tools/convert-ddcolor.py`, how it was converted (needs python3 with torch, onnx and numpy).
  `src/colorize.ts`: its input and the merge of its colour with the picture's own lightness.
  All recorded in `ASSET-MODIFICATIONS.md`.
- `@gladoffice/cutout/folder`: the page's URLs of the models' folder (`cutout/<hash>/`) and the
  runtime's (`ort/<hash>/`), and the models' names, shared by Remove Background, Smart Upscale &
  Enhance and the image editor's AI fill (all open onnxruntime through
  `@gladoffice/heavy-files/ort`).

## Test

- `bun run --filter @gladoffice/cutout test` and `bun run --filter @gladoffice/cutout typecheck`

`tests/upscale-model.test.ts` runs the real upscale model in onnxruntime-web's WebAssembly
build under Node; `tests/denoise-model.test.ts` the denoise model, when its pack is fetched.

E2E: `e2e/web/remove-background.spec.ts`, `e2e/web/image-editor-upscale.spec.ts`.

## Rules

- The models and runtime are never precached or bundled; the page loads them on first use.
- UI strings through `src/locales/` keys; translations are not written by coding agents.
  Colours only from theme tokens (`packages/ui/src/tokens.css`).

Spec: [docs/spec/editors.md](../../docs/spec/editors.md) (Remove Background), [docs/spec/image-editor.md](../../docs/spec/image-editor.md) (Smart Upscale & Enhance), [docs/spec/architecture.md](../../docs/spec/architecture.md) (Heavy files on use).
