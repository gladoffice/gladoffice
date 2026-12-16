<!-- SPDX-License-Identifier: Apache-2.0 -->

# Office reference PDFs (tools/office-ref)

Real Microsoft Word and Excel, run on a Windows machine, turn corpus files into PDFs. Those PDFs
are the layout and page-count reference of `tools/docs-fidelity` (Word files: where the editor and
LibreOffice disagree, Word's own page is the answer) and the only record of what Office does with
each of the 9,957 real files (`fixtures/corpus/README.md`). They cannot be re-made on Linux, so
the results are kept (Keep below).

- `export-pdf-parallel.ps1`: the Windows exporter. Word, Excel and PowerPoint files to PDF with
  N Office instances at once.
- `prompt-check.ps1`: opens chosen files with Office's alerts on and records every repair or
  error dialog.
- `manifest.mjs`: writes `manifest.tsv` for a finished run (`node tools/office-ref/manifest.mjs
<set folder>`), the file the harnesses read (`tools/docs-fidelity/word-ref.mjs`).
- `tests/manifest.test.mjs`: `node --test tools/office-ref/tests/manifest.test.mjs`. The PowerShell
  scripts have no test: smoke them on Windows with a few files.

The Word kit (`tools/docs-fidelity/word-ref/`) is the other way to get Word's PDFs: a supervised
converter for a chosen sample of `.docx` files, with a print fallback. This folder runs the whole
corpus, Word and Excel, as fast as the PC allows, and has no fallback: a file that Office cannot
export has no PDF.

## Run the export (Windows)

Claude Code wrote the scripts and ran them on the owner's PC (Windows 11, i7-12700H, 14 cores,
64 GB, Office ProPlus 2024 16.0.17932, default printer Microsoft Print to PDF). Layout, next to the script:

```
export-pdf-parallel.ps1
files\docs\*.docx   files\sheets\*.xlsx   files\slides\*.pptx   (the corpus files, any subset)
out\                (made by the script)
```

Put the corpus files in flat, under their corpus names (`<12 hex of the SHA-256>-<name>.docx`; the
names are unique across `docx/` and `other/docx/*/`, and across `xlsx/` and `other/xlsx/*/`):
`manifest.mjs` finds the corpus path by that name. Office must be the activated desktop version,
opened once by hand with every first-run, sign-in and privacy dialog done, and nobody should use
Office meanwhile (windows open and close all the time). Keep the PC awake: on AC power, sleep
Never, lid open. In PowerShell, in the folder:

```
powershell -NoProfile -ExecutionPolicy Bypass -File .\export-pdf-parallel.ps1 -Workers 6
```

- `-Workers N`: parallel Office instances (default 4). 6 was a good value on the 14-core laptop.
- `-MergeOnly`: export nothing, only rebuild `out\results.csv` and `out\results.json` from what is
  there. Use it after a stop.
- **Stop at any time and run again.** A file with a PDF is skipped, a file that failed is tried
  again. `-Workers 1` is a convenient way to re-check only the failed files one at a time.
- To stop cleanly, kill the launcher and the workers (PowerShell command lines that contain
  `export-pdf-parallel.ps1`), then any `WINWORD.EXE`, `EXCEL.EXE` or `POWERPNT.EXE` whose command
  line contains `/Automation`. Office writes each PDF to `out\parallel\w<k>.pdf`, and the worker
  moves it into `out\docs` (or `sheets`, `slides`) only after its result is written, so a stop
  leaves no half-written or unrecorded PDF there: the file is simply redone. Office's temp files
  (`out\parallel\mso*.tmp`) can be deleted.

Speed, measured: 1 worker (the one-at-a-time script this replaces) 0.20 files/s, 5.1 s a file,
about 15 h for the corpus; 4 workers about 1.5 s a file; 6 workers about 1.27 s a file (CPU 25 to
40 %); 7 workers about 1.4 s a file in the real run, a mix of docx and xlsx with retries.

### What it writes

- `out\docs\<name>.pdf`, `out\sheets\<name>.pdf`, `out\slides\<name>.pdf`: one PDF per file, named
  after the file without its last extension.
- `out\results.csv` and `out\results.json` (`when`, `machine`, `printer`, `office`, `results`):
  one row per file with `kind` (word, excel, ppt), `file`, `ok`, `pages` (Word: the page count;
  Excel: the sum of `PageSetup.Pages.Count`, which can differ from the PDF; PowerPoint: slides),
  `note` (Office's message, or `gave up after 180 s`, or the dialog it was blocked by) and `ms`.
- `out\parallel\results-w<k>.jsonl` (one line per file, written at once), `out\parallel\log-w<k>.txt`
  (a transcript per worker). `out\log.txt` from an earlier one-at-a-time run is read and merged.

### How it works

- The **launcher** starts N hidden worker PowerShells, watches them, kills orphan Office
  processes and at the end merges the results. A result that matches the disk (`ok` with its PDF,
  a failure without one) beats one that does not, so a success on a retry with fewer workers is
  not undone by an older failure in a higher worker's file; among equals the later one wins. An
  `ok` without a PDF is dropped.
- **Worker k** takes files `k, k+N, k+2N, …` of each kind (docx, then xlsx, then pptx) and, for
  each, starts a **child** PowerShell with a fresh Office (a long-lived Office hung in an earlier
  round). PowerPoint runs a single instance that every caller shares, so worker 0 takes all
  `.pptx` files, one at a time, and a child refuses to start while another PowerPoint runs (it
  would join it, and quit or kill it at the end): close PowerPoint before a run.
- **Watchdog**: 180 s per file, or 20 s of a blocking Office dialog; the dialog's text goes into
  `note`.
- **Each child names its own Office process**, which is what makes parallel runs safe. Word: the
  child sets `Application.Caption` to a unique tag, finds the window with that title and takes its
  PID; Excel and PowerPoint: `Application.Hwnd` → process id. The PID goes to
  `out\parallel\pids\w<k>.pid`; the worker only looks at the dialogs of that process and only kills
  it.
- **Orphans**: an Office process started by automation (`/Automation` on its command line) during
  the run, claimed by no pid file and older than 60 s (hung before its child could claim it) is
  killed by the launcher. Office processes that were running before the run started, and any
  that you open yourself during the run, are never touched (still, Office windows come and go
  all the time, so do not work in Office meanwhile).
- Per child: Office visible, alerts off, macros disabled (`AutomationSecurity = 3`), file opened
  read-only and closed without saving. Word: `ComputeStatistics`, then
  `ExportAsFixedFormat(wdExportFormatPDF)`; Excel: `CalculateFull`, then
  `ExportAsFixedFormat(xlTypePDF)` (the whole workbook); PowerPoint: `SaveAs(ppSaveAsPDF)`.
- **No network call** by the script. Office itself may fetch a remote template, an external link
  or a cloud font that a file names; disconnect the network for a strict run.

### What it changes on the PC

- It writes only inside `out\`, and it reads the registry only for the Office version.
- It sets three Word application options and does not put them back: `Options.BackgroundSave`,
  `CheckSpellingAsYouType` and `CheckGrammarAsYouType`, all off. Word may keep them for the user.
- It kills Office processes: its own children's, and any Office process started by automation
  during the run that no child claimed (above).
- Office leaves `mso*.tmp` files in the output folders when a process is killed, and a document
  recovery record under `HKCU\Software\Microsoft\Office\16.0\Word\Resiliency\DocumentRecovery`
  (harmless).

### Caveats

- Alerts are off, so Word or Excel may **repair a file silently** and export the repaired one:
  such a file counts as `ok`. Use `prompt-check.ps1` to see the dialogs of specific files.
- Parallel Office instances share the default printer, the Normal template and the font cache.
  No interference was seen: in the corpus run all 294 failures were re-run one at a time
  (`-Workers 1`) and failed the same way. If a failure looks odd ("The export failed due to an
  unexpected error"), re-run that file alone.
- Workers take files by index. If one is slower or dies, the others sit idle at the end:
  restarting with another N (7 instead of 6) spreads what is left.
- The first version of the script appended results with `Add-Content`, and a reader that held
  `results-w<k>.jsonl` at that moment ("being used by another process") killed the worker, which
  left its share undone while the run still "finished" and merged. Now it appends with shared
  access and up to 60 retries, and the launcher reads with shared access. **Check that the merged
  count equals the number of input files**; if it is short, run it again.
- A layout depends on the machine: the Office build, the installed fonts (Office substitutes a
  missing one, and downloads its cloud fonts, such as Lora, on open) and the default printer.
- Keep both scripts ASCII: Windows PowerShell 5.1 reads a script without a BOM as ANSI.

## Repair-prompt check

`prompt-check.ps1` opens each file in Word or Excel with the alerts on, in its own Office process,
watches that process for 25 s (stopping 8 s after the file opened without a dialog), records the
text of every window it shows, then kills it. It needs `export-pdf-parallel.ps1` beside it (its
window-finder class).

```
powershell -NoProfile -ExecutionPolicy Bypass -File .\prompt-check.ps1 [-List paths.txt]
```

`-List` names the files: one path per line (a relative one is read from the script's folder),
`#` starts a comment, `.xlsx` opens in Excel, anything else in Word. Without it the script opens the
round-2 office-check set (`files\docs\saved2-*`, `repaired-*`, the kitchen-sink originals and
`files\sheets\12-dynamic-arrays-errors.xlsx`). The result is `out\prompt-check.csv` (`file`,
`result`, `dialog`). The `-List` option was added in the repository after the round-2 run and was
not run on Windows: try it with one file first. It is the tool for the 52 workbooks that Excel
refuses with alerts off ("Unable to get the Open property"): their real message is in the dialog.

## Bring a run home

1. Copy `out\` as it is (PDFs, `results.csv`, `results.json`, the notes and logs) from Windows to
   the master copy, `../fixtures-local/office-corpus/office-pdf/office-<year>-<build>/` beside the
   main checkout (`office-2024-16.0.17932`), for example
   `rsync -rt --no-perms /path/to/out/ <set folder>/`. Keep the Windows copy too: two copies of
   every set.
2. `node tools/office-ref/manifest.mjs <set folder>` writes `<set folder>/manifest.tsv` and says
   how many files are `ok`, `failed`, `timeout` and `manual`. It reads `results.json`, maps each
   file to its corpus path and SHA-256 by name (`fixtures/corpus/MANIFEST.tsv`, or `--corpus`), checks that every
   `ok` result has a whole PDF (a `%PDF-` head and `%%EOF` at the end), that no PDF lacks an `ok`
   result (a stray file, a temp file) and that every result is a corpus file, and counts each PDF's
   pages with `pdfinfo` (about 5 minutes for 9,700 PDFs; `--no-pdf-pages` skips it). A PDF with no
   page (an Excel workbook with nothing to print) has `pdfPages` 0. It writes nothing when a check
   fails.
3. In a checkout: `bun run corpus:fetch --from ../fixtures-local/office-corpus --no-download`
   hard-links `office-pdf/` (and `word-pdf/`) into `fixtures/corpus/`; the harnesses find it there
   (`tools/docs-fidelity/README.md`, Word reference in the scores).

`manifest.tsv` columns: `path` (the corpus path), `sha256` (of the corpus file), `kind` (`docx` or
`xlsx`), `status` (`ok`: the script's PDF; `failed`: Office refused the file or its export failed;
`timeout`: no PDF within 180 s; `manual`: a timeout whose PDF was exported by hand, which may hold
only the active sheet, so the harnesses ignore it), `pages` (Office's count), `pdf` (relative to
the set), `note`, `pdfPages` (the PDF's own count).

## Keep

- Master copy: `../fixtures-local/office-corpus/office-pdf/<set>/` (git-ignored, never committed:
  the PDFs are derived from corpus files that keep their sources' licences).
- The first Windows checks of 2026-12-05/06 (the round-2 repair-prompt check, the font-embedding
  diagnosis, the pixel-art check, the summaries): `../keep/windows-checks-20261206/`.
- The Windows disk: the owner's `C:\go\`, `corpus\out\` among it.

## The 2026-12-06 run

`office-2024-16.0.17932`: 9,957 files, 9,663 PDFs (5,493 of 5,715 `.docx`, 4,170 of 4,242 `.xlsx`),
294 failures, 15 of them timeouts (manifest: ok 9,663, failed 279, timeout 7, manual 8). 6 to 7 workers, about 5 h for the export and 1 h to re-run
the failures one at a time (all failed again, so the parallel run caused none). Typical times
in the parallel run: Word median 7.6 s a file (95th percentile 11.6 s), Excel 4.7 s (10.3 s);
17 files took more than 60 s (the slowest `dss-demographics-june-2022-final.xlsx`, 867 pages, 177
s); the most pages: `image58.xlsx`, 22,311. The failures by kind, the 36 files that Word opens
but cannot export, the 15 timeouts (performance cases) and the agreement with the Word kit set:
`tools/docs-fidelity/README.md`, Office's own PDFs of the whole corpus. The run's own notes are
`NOTES.md` in the set.
