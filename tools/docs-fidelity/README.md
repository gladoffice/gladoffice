<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs fidelity harness

How faithfully the Docs editor shows real Word files, measured against LibreOffice, fully
automated: no human looks at a page until the report points at the worst ones. It is a
measuring tool, not a test: it fails nothing and it is not part of CI. Run it against a
built web app after a layout change, or over a corpus before a release.

## What it does for each `.docx`

1. **Reference.** `soffice --headless --convert-to pdf` (its own profile under the run folder,
   no network: `unshare -rn` when the box allows it), `pdftoppm` turns the first pages into
   PNGs at 96 dpi, `pdftotext -bbox` lists the words with their places.
2. **Ours.** Headless Chromium (Playwright) opens the file in the Docs editor of a running
   build through the Home button's file chooser, waits until the pagination holds still
   (document height, page turns, page count, fonts and pictures unchanged for 1.5 s), then
   scrolls to every page and clips it out of the editor's canvas (`ours.mjs` says how the editor
   lays pages out: one `.page-wrap`, a `.page-gap` between pages). Pages are taken at the
   editor's own 100 % zoom, 96 dpi, so the two pictures have the same scale. The words come
   from the DOM (`Range` rects), with their page and their place on it.
3. **Scores** (`score.mjs`, no third-party dependency: PNGs are read with `node:zlib`):
   - page count, ours (the status bar's) against LibreOffice's; for the pagination corpus
     files also Word's own count (`apps/docs/tests/pagination-corpus/baseline-word.json`);
   - per page `layout` (where the ink is: the page in 16 px cells, each cell's ink density
     smoothed over its neighbours, the two maps compared as sum of minima over sum of maxima;
     the same lines, paragraphs, tables and pictures in the same places score near 1, content
     in other places or missing near 0, and another font costs little), `ssim` (8x8 windows
     over the whole page; a white page scores high whatever its text does and thin strokes make
     it harsh), `inkF1` (ink within 4 px of the other page's ink, precision and recall);
   - a tinted paper (a page colour one side shows and the other does not) is made white
     before scoring and reported as `paper` on the page, so one colour does not decide a file;
   - per file `score` = the mean `layout` over the compared pages, a page that exists on one
     side only counting 0, plus the means of the others and `worstPage`;
   - words: ours and LibreOffice's word lists are aligned (common ends, patience diff,
     longest common subsequence for small gaps); `recall` is the share of LibreOffice's words
     found in ours, `samePage` the share of those on the same page, `dx` and `dy` the median
     and 90th percentile distance in px between matched words on the same page (the left edge
     and the vertical centre, from the page's top left corner).
4. **Output.** One JSON line per file in `<out>/results.jsonl` (path, manifest flags, scores,
   per-page scores, timings, errors), then `summary.md` and `summary.json` (overall, and
   grouped by feature flag, source and Office version, lowest score first), and `worst.html`
   (the worst files with LibreOffice, ours and the difference side by side for the worst page,
   and the files whose page counts differ most).

## Run

Needs a running build of the web app (the production preview at `http://127.0.0.1:4179/`
by default; the harness never builds or starts a server), `soffice`, `pdftoppm`, `pdftotext`,
`pdfinfo` and `ffmpeg` (the side-by-side pictures only) on `PATH`, and the corpus
(`../tmp/office-corpus` next to the main checkout, with its `MANIFEST.tsv`).

```bash
export TMPDIR=~/.cache/gladoffice-e2e-tmp      # the harness sets this itself when unset

# a stratified sample of 500 high-confidence files, every feature flag represented
node tools/docs-fidelity/run.mjs --sample 500 --seed 1 --out s500

# every high-confidence .docx of the manifest
node tools/docs-fidelity/run.mjs --out full

# a few named files, a feature, a quick look
node tools/docs-fidelity/run.mjs --out try a.docx b.docx
node tools/docs-fidelity/run.mjs --flag footnotes --limit 20 --out fn

# the report again (it is written at the end of every run; a run name or a path)
node tools/docs-fidelity/report.mjs s500 --worst 60
```

`--help` lists every option. The ones that matter: `--url` (another build), `--workers N`
(files at a time, each with its own Chromium; default 1), `--timeout S` (per file, default
240), `--max-pages N` (pages compared per file, default 30; more are counted only),
`--confidence high|medium|any`, `--images worst|all|none`, `--keep-work`, `--nice N`
(default 10: the run and every child it starts, soffice and Chromium included, run niced).

- **Resumable.** A file already in `results.jsonl` is skipped, so the same command carries on
  after a stop (Ctrl-C kills the children too); `--retry-errors` runs the failed ones again. The
  sample is deterministic for a manifest and a seed. `progress.txt` names the file in work
  (`tools/corpus/corpus.mjs`, `CORPUS_PROGRESS`).
- **Per-file time bound.** A file that takes longer than `--timeout` is recorded as a
  `timeout` error, its soffice and its Chromium are killed and the run goes on.
- **Load.** One browser, niced, by default; every file gets a fresh browser context (nothing
  carries over) and requests outside the app's origin are blocked and counted
  (`blockedRequests`). With `--workers 2` or more, mind the box.
- **Time.** Per file, measured on this box with other jobs running: 9 to 16 s at a load of 12,
  20 to 40 s at a load of 20 to 36. The editor's open takes 7 to 14 s of it, soffice 3 to 11 s,
  waiting for the layout to settle 1.5 to 2.6 s, the page pictures about 1 s a page, the scores
  1 to 4 s. So the 500 sample takes 1.5 to 3 hours with one worker and the 3,204 high-confidence
  files 9 to 18 hours; every extra worker is another Chromium and another soffice.
- **Sampling.** `--sample N` puts each file in the stratum of its rarest layout flag
  (`rsid`, `paraId`, `customXml`, `commentsExt`, `glossary` and `embeddings` say how a file was
  written, not what its pages hold, so they pick none) and shares N among the strata as
  evenly as their sizes allow: a rare feature (ruby, drop caps, line numbers) is in whole, a
  common one is capped. The selection is `selection.json` in the run folder.

## Result line

```json
{
  "id": "…",
  "path": "docx/…",
  "sha256": "…",
  "source": "…",
  "application": "…",
  "appVersion": "…",
  "size": 0,
  "flags": ["tables"],
  "confidence": "high",
  "wordPages": 3,
  "loPages": 4,
  "ourPages": 4,
  "compared": 4,
  "score": 0.83,
  "ssim": 0.9,
  "inkF1": 0.8,
  "worstPage": 2,
  "pages": [{ "n": 1, "ssim": 0.9, "layout": 0.8, "inkF1": 0.8 }],
  "text": {
    "loWords": 0,
    "ourWords": 0,
    "matched": 0,
    "recall": 0.9,
    "samePage": 0.95,
    "dxMed": 2,
    "dxP90": 9,
    "dyMed": 3,
    "dyP90": 20
  },
  "zoom": 1,
  "settled": true,
  "image": "images/….jpg",
  "imagePage": 2,
  "ms": { "lo": 0, "open": 0, "settle": 0, "capture": 0, "score": 0, "total": 0 },
  "errors": [{ "stage": "lo|ours|score|timeout|run", "message": "…" }]
}
```

A file whose zoom is not 100 % is captured at its zoom and the page is resized to LibreOffice's
(`zoom` says so). A file that fails on one side keeps what the other side gave (`loPages` or `ourPages`) and has
no `score`. `pageFrames` is set when the page turns in the canvas disagree with the status
bar's count.

## Reading the numbers

- Fonts decide most of the score: a document set in a font that LibreOffice and the editor
  substitute differently scores low on every page. Read `worst.html` before reading the
  flag table, and compare flags with each other rather than with 1.
- Page count, `recall` and `samePage` are the least font-sensitive; `dy` shows where a page
  drifts. The files with equal page counts and a low score are the ones to look at.
- The reference is LibreOffice, not Word. For the files of the pagination corpus the harness
  also shows Word's page count (`wordPages`); where they disagree, Word is right.

## Tests

`node --test tools/docs-fidelity/tests/*.test.mjs` (the scoring, the alignment, the sampling
and the report; part of `test:web:unit`). The browser and soffice parts have no unit test:
smoke them with `--limit 3`.
