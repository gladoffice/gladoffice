<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# Pictures (`image`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

## Commands

- `gladoffice image read <file> --ocr [--ocr-lang eng+deu] --json`: the picture's text by OCR, here with no app (JPEG, PNG, GIF, TIFF, PSD, TGA need no browser): `detail.text` and `detail.words` (each with `x0`, `y0`, `x1`, `y1` in the picture's pixels, `confidence`, `block`, `line`)
- `gladoffice image read <file> [--part layers|selection|history|pixels|preview] [--preview <png>]` / `gladoffice image apply <file> [--ops <file>] [--dry-run] [--out <path>] [--quality n] [--lossless] [--colors n] [--dither]`: A picture (PNG, JPEG, WebP, GIF, TIFF, PSD with its layers, .gladimage, TGA, BMP, AVIF; JPEG, lossy WebP, BMP and AVIF in and JPEG and lossy WebP out need a local Chrome, Chromium or Edge) as the picture editor's AI reads it, with a preview PNG to open (`detail.preview.path`), and its ops (`guide image <group>`: adjust, filter, size incl. canvasSize, select, layer incl. move and transform, paint, picture, frames) as one batch (strict by default; `--mode best-effort`), saved with the app's save options; `[]` or no `--ops` with `--out` only converts (`convert` has the same picture routes); `text` draws here in GladOffice fonts only (`sans-serif`, `serif` or a GladOffice family; any other family is rejected, and vertical text runs in the app); ops that need the app's browser or a model (`editText` among them), and the frames ops (no animation is opened here), are refused; `apply` on a file that does not exist yet with `newImage {width, height, background?}` first makes a blank picture; `insertPicture {name}` adds a picture file (its path) or a library picture id as a layer; `recognizeText` reads the text, or with `replace: true` turns it into text layers. A `.gladimage` is the layered picture to keep in git, a file or with `--folder` a folder
