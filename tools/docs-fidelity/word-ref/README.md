<!-- SPDX-License-Identifier: Apache-2.0 -->

# Word reference kit

Real Microsoft Word, run on a Windows machine, turns corpus `.docx` files into PDFs. Those PDFs
are the layout reference of the Docs fidelity harness (`tools/docs-fidelity/README.md`): where
the editor and LibreOffice disagree, Word's own page is the answer. The PDFs cannot be
re-made on Linux and are not re-fetchable, so they are kept (`fixtures/corpus/README.md`).
For Word's and Excel's PDFs of the whole corpus at once (6 parallel Office instances, no print
fallback), see `tools/office-ref/README.md`; the harness prefers that set and falls back to this one.

- `make-kit.mjs`: builds a kit folder from `fixtures/corpus` (`build`) and brings a finished
  kit back into the corpus (`import`).
- `convert.ps1`: the converter that runs on Windows. Copied into every kit.
- `README.md`: this file. Also copied into every kit; **on the Windows machine read only "On Windows"**.

## Build a kit

Needs the corpus `.docx` files (`bun run corpus:fetch --kind docx`, or `--from <dir>` for hard links).

```bash
# the harness's own sample: 500 high-confidence .docx files, every feature represented
node tools/docs-fidelity/word-ref/make-kit.mjs build
# other files: corpus paths (docx/...), one per line, # comments allowed
node tools/docs-fidelity/word-ref/make-kit.mjs build --list paths.txt --out ../tmp/word-pdf-kit/extra
# a bigger or other sample
node tools/docs-fidelity/word-ref/make-kit.mjs build --sample 1500 --seed 2
```

The kit is `../tmp/word-pdf-kit/<date>/gladoffice-word-pdf/` (next to the main checkout; `--out`
changes it): `docs/` (the files, checked against the corpus manifest's size and SHA-256),
`manifest.tsv`, `convert.ps1`, `README.md`. The sample is `--sample 500 --seed 1` of
`docxRows(…, 'high')` (`select.mjs`), the same selection `run.mjs --sample 500` makes, so the
first batch and a later harness run cover the same files. `--sample` above the corpus size
takes every file.

`manifest.tsv` columns: `id` (the harness's file id: first 12 hex digits of the SHA-256, then the
safe, shortened base name), `path` (the corpus path; the harness finds a PDF by it), `sha256`,
`bytes`, `file` (the name in `docs/`: the id, with `.docx` kept), `pdf` (`<id>.pdf`).

## On Windows

1. Copy the kit folder to a local disk with a short path, for example `C:\gladoffice-word-pdf\`
   (not OneDrive, not a network drive: placeholders and long paths make Word fail or crawl).
2. **Close every Word window.** Task Manager, Details: no `WINWORD.EXE`. The script refuses to start
   while Word runs, because it cannot tell which Word is yours. Word must be the activated
   desktop version, opened by hand once, with every first-run, sign-in and privacy dialog done:
   a hidden Word cannot show a dialog to anyone.
3. Open PowerShell **without administrator rights** in the folder (type `powershell` in the
   Explorer address bar and press Enter). An administrator's Word is another session: first-run
   wizards, missing user fonts, no activation.
4. Trial run with three files:

   ```
   powershell -NoProfile -ExecutionPolicy Bypass -File .\convert.ps1 -Limit 3
   ```

   Expect `[1/3] ok …` lines, a `Done in …` line and no Word window. Press Enter to close.

5. The full run, the same command without `-Limit 3`. Do not open Word and do not close the
   window meanwhile; the script keeps the PC awake (a closed laptop lid still sleeps: plug in, keep it open).
6. When it says `Done in …`, press Enter. Everything is in `out\`. Nothing to zip or upload; bring the
   whole folder back (`out\` and `manifest.tsv` are what the import needs).

A run that stops (power cut, Ctrl+C, closed window) is carried on by running the same command: a
document with a PDF is skipped, a failed one is tried again. Typical time: the first batch (500
files, Word 2024, Windows 10) took about 8 minutes (0.1 to 3 s a file); one 392-page file took 231 s.
Plan for 30 to 90 minutes on a slower machine.

Options: `-Limit N` (first N documents), `-TimeoutSec N` (per document, default 300), `-RestartEvery N`
(a fresh Word after this many documents, default 50), `-NoPrintFallback` (see below), `-NoPause`
(do not wait for Enter), `-DocsDir` and `-OutDir` (other folders; without `manifest.tsv` every
`.doc`, `.docx`, `.docm`, `.rtf` and `.odt` of the folder is converted, PDF named `<file>.pdf`).

## What the script does

- A **supervisor** (the script itself) never touches Word. It starts a **worker** (the same file
  with `-Worker`, hidden window) that drives Word and writes a line per step to `out\.work\progress.tsv`.
  If one document takes longer than `-TimeoutSec`, the supervisor kills the worker and the one WINWORD
  the worker started, logs `timeout` and starts a new worker at the next document. A worker that dies
  logs `error` for its document. Three workers in a row that convert nothing stop the run.
- Word is hidden, alerts are off, **macros are force-disabled** (`AutomationSecurity = 3`), each file is
  opened **read-only**, not added to the recent list, without conversion prompts, with a random dummy
  password (an encrypted file fails as `password` instead of asking), in print view with the final
  state and no markup. Nothing is ever saved.
- A PDF is written as `<name>.partial.pdf` and renamed when complete, so a `.pdf` in `out\` is whole.
- Four methods, the next only when the previous failed: (1) `ExportAsFixedFormat`, Word's normal
  PDF export (the reference); (2) the same without document properties and with missing fonts as
  bitmaps; (3) `SaveAs2` as PDF; (4) printing to the **Microsoft Print to PDF** printer.
- **No network call.** Word itself may fetch a remote template or external link a document names;
  disconnect the network for a strict run (a subscription Office offline for long may ask to activate).
- **No registry write.** It reads the registry for `env.txt` and `fonts.txt`. Its only change of the
  machine's state: for method 4 it switches _Word's_ active printer to Microsoft Print to PDF for one
  document and puts the old one back; `SetThreadExecutionState` keeps the PC awake until it ends
  (PowerShell compiles that one-line helper in `%TEMP%`). Writes only inside `out\`.
- It kills nothing but its own worker and that worker's WINWORD.

## What it writes (`out\`)

- `<id>.pdf` per document (`<file>.pdf` when the run has no manifest, with `-DocsDir`).
- `log.tsv`: `id`, `status`, `seconds`, `pages`, `word_version`, `error`, `method`. One row per
  attempt; a retry appends, so **the last row of an id wins**. `status`: `ok`, `timeout`, `error` or
  `password`. `method` (for `ok`): `export`, `export-alt`, `saveas` or `print`; the `error` column of a
  fallback says why the earlier methods failed. `pages` is Word's page count.
- `report.md`: written at the end of every run: counts by method, **the PDFs not made by the normal
  export**, and the documents without a PDF.
- `env.txt` (Windows, Word and Office build, locale, printer; the import names the set from it),
  `fonts.txt` (registry font lists) and `fonts-families.txt` (installed families).

### The print fallback

A PDF made by method 4 (`print`) has Word's page layout but usually no hyperlinks, bookmarks,
document properties or tags, and its text may be encoded as the print driver likes. Use it for
layout comparison; **leave it out of text, link and structure comparisons**. Find those files in
`log.tsv` (`method` is `print`), in `report.md`, in the import's output, or on Linux:

```bash
awk -F'\t' 'NR>1 && $7=="print" {print $1}' out/log.tsv | sort -u
```

`-NoPrintFallback` makes a document that cannot be exported an `error` instead. Method 4 needs the
printer "Microsoft Print to PDF" (Windows Features, if Settings does not list it).

## Lessons (the 2026-11-25 batch)

- **A watchdog thread in the process that calls Word is no watchdog.** The first script (one process,
  a timer thread) hung on its first file: the thread killed Word, but the main thread stayed in a COM
  call that never returned, and Office restarted the killed Word with an "AutoRecovered" window.
  Every step alone worked (open, export, `SaveAs2`, fake password, view settings); the cause of the
  hang in that script's combination was never found. The fix is the supervisor and worker above:
  the timeout lives in another process. It also no longer calls `Repaginate()`.
- Five files Word opened but could not export, by any of methods 1 to 3 ("The export failed due to an
  unexpected error", "Command failed"), printed fine: an embedded OLE object, an embedded attachment,
  an embedded PDF, a theme test file and a LibreOffice bug file. Hence the fallback chain. Method 4 needs a document window, so the worker
  reopens the document with a window (Word itself stays hidden).
- One file of 392 pages needs about 231 s: the default timeout is 300 s. After a `timeout`, rerun with
  a larger `-TimeoutSec`; finished files are skipped.
- After a forced kill Office may show a document-recovery pane or an "AutoRecovered" window, and a
  leftover `WINWORD.EXE` blocks the next run. Close them without saving, end the process in Task
  Manager, rerun. Each kill also leaves a record under
  `HKCU\Software\Microsoft\Office\16.0\Word\Resiliency\DocumentRecovery`; they are harmless and the
  script does not touch them.
- A **layout** depends on the machine: the Word build, the installed fonts (Word substitutes a
  missing one: Aptos was not installed for the first batch) and the default printer. `env.txt` and
  the fonts files say which; read a difference against them.
- Windows PowerShell 5.1 reads a BOM-less script as ANSI: **keep `convert.ps1` ASCII** (the repository
  check does not cover `.ps1`). In PowerShell `Close` and `Quit` take `[ref]0`, a bare `0` fails.
- A hang while Word starts (before the first document) is not covered by `-TimeoutSec`: press Ctrl+C,
  close Word, run again.
- A corpus file that is missing or differs from `MANIFEST.tsv` fails the build (`docs/` holds only
  files checked against the manifest's size and SHA-256).

## Import the results

```bash
# from the main checkout, import the first set into the master corpus copy
node tools/docs-fidelity/word-ref/make-kit.mjs import <kit folder or its out/> --dest ../fixtures-local/office-corpus/word-pdf
# from a worktree, hard-link from the master corpus copy
bun run corpus:fetch --from /path/to/fixtures-local/office-corpus --no-download
# or straight into this checkout
node tools/docs-fidelity/word-ref/make-kit.mjs import <kit folder or its out/>
```

The import reads `manifest.tsv` (in the kit folder, or beside `out/`), checks that **every PDF of the
manifest exists** and starts with `%PDF-`, takes the set's name from `out/env.txt`
(`word-<Office product year>-<Word build>`, e.g. `word-2024-16.0.17932`; `--name` says another), prints
the counts by method and **lists the `print` files**, then copies `manifest.tsv`, the PDFs, `log.tsv`,
`env.txt`, `fonts.txt`, `fonts-families.txt` and `report.md` into `<dest>/<name>/`. A missing PDF makes
it import nothing and exit 1 (run the converter again, it resumes; or `--allow-missing`); a set that
exists is not overwritten without `--force`.

`fixtures/corpus/word-pdf/` is git-ignored like the rest of the corpus. Keep **two copies** of every
set: the master copy under `../fixtures-local/office-corpus/word-pdf/` and the kit folder, with
its `out\`, on the Windows disk. Both are the only source: re-making a set needs a Windows machine
with Word.

### The first batch

`word-2024-16.0.17932`: Office 2024 Volume, Word 16.0.17932, Windows 10 Education 25H2, en-US, 2026-11-25.
500 of 500 documents, 495 by `export` and 5 by `print`: `test_ole_object`, `WordWithAttachments`,
`EmbeddedPDF`, `theme-preservation` and `tdf135660`.

## Tests

`node --test tools/docs-fidelity/tests/word-kit.test.mjs` (the selection, the manifest, the build, the
import and the set's name; `convert.ps1` itself has no test: smoke it with `-Limit 3` on Windows).
