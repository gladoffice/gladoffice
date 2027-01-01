<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/image-editor

The image editor (Svelte 5): layers, brush and pen, text, selections, transforms
and warps, adjustments and filters, smudge, patch (content-aware fill) and cut-out, history,
the image library, its own layered format `.gladimage` (docs/spec/gladimage.md), PSD and many
picture formats. It opens two ways: Edit picture, a full-screen
modal over any editor, and the Image tab of the shell. The pixel work is plain TypeScript
on RGBA buffers, tested without a browser. Remove Background's dialog is `@gladoffice/cutout`.

## Public API

The entries that matter; `package.json` lists them all (each format's reader and writer is one).

- `.`: `openImageEditor({ src, lang, signal?, target?, openInTab? })` resolves with
  `{ blob, width, height }` on Apply, `null` on Cancel, Escape or abort.
- `./shell`: the Image kind's `mountEditor` (the editor contract of `@gladoffice/platform`).
- `./codec`: the codecs without the editor (`decode`, `encodeAs`, `resizePixels`, `PICTURE_FORMATS`).
- `./batch`: `convertPictures`, `BATCH_TARGETS`, `plannedSize`: the pictures of Home's Convert
  page, converted, resized and compressed. `./batch/recipe` and
  `./batch/recipe-file`: the picture steps of a batch recipe, for the page and the CLI.
- `./ocr-read`, `./ocr-engine`, `./ocr-area`, `./ocr-lines`, `./ocr-fonts`, `./agent/ocr`: Recognize
  text (docs/spec/image-editor.md, Recognize text), for the editor, its agent and the CLI.
- `./library`: `PictureBrowser.svelte`, the image library's view for the shell's library dialog
  (`lang`, `category?`, `query?`, `href?`, `onView?`, `onpick(pick)`, `busy?`; docs/spec/libraries.md).
- `./library-file`: `pictureFile(pick)`, a library picture fetched as an `OfficeFile`.

## Layout

- `src/ImageEditor.svelte`, `src/ImageModal.svelte`, `src/ImageTab.svelte`, `src/shell.svelte.ts`: the UI.
- `src/editor/`: the editor's state, logic and child components (`ImageEditor.svelte` is the frame).
- `src/tools/`: the tool registry and handlers; `src/packs/`: packs that add tools, commands and panels.
- `src/pixel/`: Pixel art (the mode, the Pencil, the tools' pixel options, the grid), loaded on use.
- `src/layers/`, `src/adjust/`, `src/filters/`, `src/text/`, `src/size/`: layers, adjustments, filters, text, image size.
- `src/outside.ts`, `src/size/reframe.ts`: a layer's pixels outside the canvas, and the canvas moved over the layers (Canvas size, Crop, Fit canvas to content, Reveal All).
- `src/formats/`: format readers and writers (PSD, TIFF, GIF, AVIF, HEIC, ICO, BMP, TGA, PDF page), loaded on use; `deep.ts` and `deep-file.ts` keep the 16 bits a channel of a PNG or TIFF in a save.
- `src/patch.ts`, `src/patchmatch.ts`, `src/patch.worker.ts`: content-aware fill in a worker.
- `src/photo/`: the photo fixes' pixel work, Blur Background (lens blur by the cut-out's mask), Remove Scratches & Dust (detector and fill), Smooth Skin and Replace Sky (`worker-pixels.ts` gives both their pixel code, in the filter worker and the command line only).
- `src/generative-fill.ts`: Generative fill by the user's own AI provider (docs/spec/generated-pictures.md).
- `src/library/`: the picture browser, its own dictionary and the editor's dialog around it. `src/batch/`: batch convert. `src/agent/`: agent surface. `src/locales/`: strings.
- `bench/patch-quality.ts`: a by-hand quality bench for the fill; `bench/film-grain-large.ts`:
  Film grain's time and result hash on a 24 MP picture. `tests/`: unit tests.

## Test

- `bun run --filter @gladoffice/image-editor test` and `bun run --filter @gladoffice/image-editor typecheck`
- E2E: `e2e/web/image-editor*.spec.ts` (one spec per tool area)

## Rules

- Everything loads on first use; the editor's code at most 120 KB Brotli, the patch worker
  at most 20 KB; no format module in the first open (`node tools/check-web-build.mjs`).
- Colours only from theme tokens; strings by key, translations not written by coding agents.

Spec: [docs/spec/image-editor.md](../../docs/spec/image-editor.md) (Package, Code layout, Budgets), [docs/spec/conversions.md](../../docs/spec/conversions.md).
