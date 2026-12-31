<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->

# PDF files (`pdf`)

Part of the gladoffice skill: read [SKILL.md](SKILL.md) first for the loop, `guide` and the path rules.

## Commands

- `gladoffice pdf read <pdf> [--page n | --range a-b] [--password <pw>] [--full | --max-chars n] [--with <parts|all>] [--find <text>]` / `gladoffice pdf apply <pdf> --ops <file> [--dry-run] [--out <path>] [--password <pw>]`: Text layer of a PDF page by page: 1-based `page`, `width_pt` / `height_pt`, `text` clipped to 4000 characters (`--full` lifts it), plus page count, `encrypted` and metadata; `fields` lists the form fields (`page`, `fieldIndex`, `name`, `type`, `value`, `options`, `rect` in points) and a page without text says why in `empty_reason` (`form`, `scan`, `blank`); `--with` adds `sizes`, `notes` (with replies), `links`, `images`, `bookmarks`, `attachments`, `decorations`, `security` (permissions, signatures), `accessibility` (what a screen reader misses; `pdf_accessibility_set` sets the figures' texts and the Tab order), `--find` the text's places in `matches`. `apply` runs the PDF editor AI's ops (`guide pdf <group>`: forms, pages, page-files, markup, signature, decoration, document, redaction) as one batch (strict by default; `--mode best-effort`): `pdf_fields_set` / `pdf_fields_reset` / `pdf_fields_flatten`, `pdf_pages_rotate` / `pdf_pages_delete` / `pdf_pages_reorder` / `pdf_pages_insert_blank` / `pdf_pages_duplicate` / `pdf_pages_reverse` / `pdf_pages_resize` / `pdf_pages_crop`, `pdf_pages_insert_file` (merge another PDF at a position), `pdf_pages_extract`, `pdf_pages_split`, `pdf_pages_nup` and `pdf_pages_split_grid` (files beside the output), notes, markup, shapes, stamps, links and `pdf_signature_place` (a picture `file`), watermarks, headers and footers, page and Bates numbers, backgrounds, redaction; a path that does not exist yet is a new PDF (start with `pdf_pages_insert_blank`)

## Reading a PDF

- pdf: `gladoffice pdf read file.pdf --range 1-20 --json` for the text layer and form fields; `gladoffice pdf apply file.pdf --ops ops.json` to fill a form or make its fields, merge, split, rotate, delete, reorder, crop or N-up pages, add notes, highlights, stamps, links or a signature picture, and add selectable page numbers, Bates numbers, headers and footers or a Unicode text watermark, redact text or areas, remove the metadata; `gladoffice render file.pdf --out shots --page 1` to see a page.
- A scanned PDF (`empty_reason: "scan"`): OCR runs here, no app needed. `gladoffice pdf apply scan.pdf --ops ocr.json --out searchable.pdf` with `[{"op":"pdf_ocr","languages":["eng"]}]` adds an invisible text layer, then `pdf read` gives the text; `gladoffice convert scan.pdf --to docx|pptx|txt [--ocr-lang eng+deu]` recognizes scanned pages first. Language data downloads once from gladoffice.com (offline: `GLADOFFICE_TESSDATA_DIR`); `gladoffice guide pdf ocr` lists the languages.
