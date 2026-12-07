<!-- SPDX-License-Identifier: Apache-2.0 -->

# fixtures/corpus

A corpus of about 10,000 real Word (`.docx`) and Excel (`.xlsx`) files for the opt-in round-trip
sweeps (`docs/spec/architecture.md` › Corpus round trips). They come from public test suites
(Apache POI, LibreOffice, Open XML SDK, docx4j, XlsxWriter and others) and from the Canadian,
UK and Australian open-data portals. `SOURCES.md` says where each group comes from and how the
files were sorted; `MANIFEST.tsv` lists every file with its SHA-256, size, source, licence,
features and the URL it is fetched from.

- **Only the lists are in git.** `docx/`, `xlsx/`, `other/`, `word-pdf/` and `office-pdf/` are git-ignored and are never
  committed, packed or shipped: the files keep the licences of their sources (Apache-2.0, MIT,
  BSD, MPL-2.0, LGPL-3.0, GPL-2.0-or-later, EUPL-1.1, Open Government Licences, CC-BY 4.0, and
  some open-data files without a stated licence). They are test input on a developer's machine
  only. Treat them as untrusted data.
- `docx/`, `xlsx/`: saved by Microsoft Word or Excel (by `docProps/app.xml`; `confidence` in the
  manifest says how sure). `other/docx/<class>/`, `other/xlsx/<class>/`: made by other
  applications or generators, malformed, or without app properties.
- `word-pdf/<set>/`: Word's own PDFs of corpus `.docx` files, the layout reference of
  `tools/docs-fidelity` (see Word reference sets below). Not a source file: not in `MANIFEST.tsv`,
  and the sweeps skip it.
- `office-pdf/<set>/`: Word's and Excel's own PDFs of the whole corpus (`.docx` and `.xlsx`), with a
  `manifest.tsv` of every file's result (see Office reference sets below). Same rules as `word-pdf/`.
- `SOURCES.md` mentions `tools/` and `sources/` files of the original collection folder (scan
  scripts, rejects, duplicates, clones); they are not in this repository.
- On the owner's machine the master copy is `../fixtures-local/office-corpus/` beside the main
  checkout; `fixtures/corpus/` in each checkout holds hard links to it (`--from`, below), so it
  costs no extra disk. Keep the master: the round-trip and fidelity tools read it by default.

## Fetch

```bash
bun run corpus:fetch                      # everything (about 580 MB), 4 downloads at a time
bun run corpus:fetch --from <dir>         # hard links from a local copy laid out the same way (and its word-pdf/, office-pdf/)
bun run corpus:fetch --kind docx --source libreoffice-core --limit 100 --jobs 2
```

Test-suite files come from `raw.githubusercontent.com` at the commit pinned in their URL;
open-data files from the portal's own URL. Every file must match the manifest's size and
SHA-256, or it is not kept. Files already present and correct are skipped, so a run that was
interrupted is just started again. Failures are listed in `fixtures/corpus/fetch-failures.tsv`
and the command exits with 1. `--no-download` only links from `--from`. Code: `tools/corpus/fetch.mjs`.

Not re-fetchable (checked 2026-11-24): 16 files of `opendata-ca` under
`other/xlsx/claims-ms-generator/` are generated on each request by the Government of Canada's
proactive-disclosure service and never come back with the same bytes; only a local copy
(`--from`) restores them: `7501ca33bf9a-nap6`, `60c58daab263-ati`, `c204166a4d79-consultations`,
`1f2c6c37d8a3-travela`, `c7604800634e-dac`, `3c5ee8020b0b-adminaircraft`, `a4aef1219893-briefingt`,
`60504c30c61e-travelq`, `8c0ec2a5e32a-qpnotes`, `7ddd954b0959-grants`,
`0bc1977a7a53-reclassification`, `b6d2339eeb18-wrongdoing`, `755d3d30fa5a-service`,
`01501ff079ef-hospitalityq`, `2dc273740528-contracts`, `ec5281e0782e-nap5` (all `.xlsx`).
Every other open-data file downloaded with the manifest's bytes on that date; portals can
still change or remove a file later.

## Word reference sets

`word-pdf/word-<office>-<build>/` (for example `word-2024-16.0.17932/`) holds the PDFs that real
Microsoft Word made of a sample of the corpus `.docx` files on a Windows machine, with the
sample's `manifest.tsv` (`id`, `path` as in `MANIFEST.tsv`, `sha256`, `bytes`, `file`, `pdf`), the
converter's `log.tsv` and the machine's `env.txt` and font lists. The PDFs are **derived from the
corpus files**, so they carry the same licence caveats (test data on a developer's machine only,
never committed, packed or shipped), and they are **not re-fetchable**: making them again needs
Windows and Word (`tools/docs-fidelity/word-ref/README.md`: build a kit, run it, import it). Keep
the master copy in `../fixtures-local/office-corpus/word-pdf/` beside the main checkout and the
kit folder, with its `out\`, on the Windows disk.

`bun run corpus:fetch --from <dir>` hard-links `<dir>/word-pdf/` and `<dir>/office-pdf/` too when
they exist (the whole folders; `--kind word-pdf` or `--kind office-pdf` takes only that one).
Nothing else brings them. A set's files are never edited in place: they are links to the master
copy.

### Office reference sets

`office-pdf/office-<year>-<build>/` (`office-2024-16.0.17932/`) holds the PDFs that Word and Excel
made of every corpus `.docx` and `.xlsx` on a Windows machine (`docs/`, `sheets/`), the run's
`results.csv` and `results.json`, and `manifest.tsv`: one row per corpus file with its `path` (as in
`MANIFEST.tsv`), `sha256`, `kind`, `status` (`ok`, `failed`, `timeout`, `manual`), `pages`, `pdf`,
`note` and `pdfPages`. 9,663 of 9,957 files have a PDF; the rest are files Office refuses or
cannot export, and 15 timeouts. The same rules as the Word kit sets: derived from the corpus
files, never committed, not re-fetchable. `tools/office-ref/README.md` says how it was made and how
to bring one in (`manifest.mjs`); `tools/docs-fidelity/README.md` (Office's own PDFs of the whole
corpus) has the failures. The master copy is `../fixtures-local/office-corpus/office-pdf/` beside
the main checkout (3.2 GB); the Windows disk has the other copy.

## Sweeps

```bash
bun run corpus:sweep docs                 # Word round trip over fixtures/corpus
bun run corpus:sweep sheets               # workbook round trip over fixtures/corpus
CORPUS_DIRS=fixtures/corpus/docx CORPUS_LIMIT=200 CORPUS_REPORT=../tmp/docx.json bun run corpus:sweep docs
```

Without `CORPUS_DIRS` a sweep reads all of `fixtures/corpus`; `CORPUS_DIRS` (directories joined
by the platform's path delimiter) reads other folders instead. `CORPUS_LIMIT`, `CORPUS_REPORT`
and `CORPUS_PROGRESS` are in `tools/corpus/corpus.mjs`. A plain `vitest` run of an app still
skips its corpus test unless `CORPUS_DIRS` is set. The Sheets sweep needs the xlsx WASM build
(`packages/xlsx-wasm/generated/`).
