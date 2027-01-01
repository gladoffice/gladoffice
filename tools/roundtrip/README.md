<!-- SPDX-License-Identifier: Apache-2.0 -->

# tools/roundtrip

The Office round-trip harness: real Word, Excel and PowerPoint files go through the code the
editors use to open and save them, once unedited and once after each small edit, and every
save is checked on its package parts. It proves the save paths on real files instead of
finding save bugs in code review (docs/spec/architecture.md, Corpus round trips).

```bash
# a seeded sample first, then the whole corpus of a format, one format at a time
PATH=~/.local/share/gladoffice-sysdeps/root/usr/bin:$PATH \
LD_LIBRARY_PATH=~/.local/share/gladoffice-sysdeps/root/usr/lib/x86_64-linux-gnu \
  ../tmp/heavy.sh node tools/roundtrip/run.mjs --format docx --sample 300 --seed 1 --run sample-docx
../tmp/heavy.sh node tools/roundtrip/run.mjs --format xlsx --run full-xlsx --jobs 2
# another branch's code, checked with this harness
node tools/roundtrip/run.mjs --format pptx --repo ../worktrees/<branch> --run pptx-<branch>
node tools/roundtrip/report.mjs ../tmp/roundtrip/<run>   # the summary again
# what a branch's run gained and lost against the base run (writes compare.json)
node tools/roundtrip/report.mjs ../tmp/roundtrip/pptx-<branch> --against ../tmp/roundtrip/<base run>
```

## What runs

| Format                 | Worker (`workers/tests/`)                                      | Open and save                                                                                                                                                                                                | Edits                                                                                                        |
| ---------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| docx, docm, dotx, dotm | `docs.worker.test.ts` under `apps/docs`' Vitest config (jsdom) | `parseDocx`, `blocksToPmDoc` into a Tiptap editor, `pmDocToSavePlan`, `saveDocx`, the field checks                                                                                                           | a word typed into the first paragraph with text; into a table cell; into a content control (inline or block) |
| xlsx, xlsm, xltx, xltm | `sheets.worker.test.ts` under `apps/sheets`' config            | the WebAssembly engine in a worker thread, the browser's save plan (`tests/helpers/browser-save.ts`) and its last pass that removes cached formula results after a value edit (`src/web/formula-results.ts`) | one constant cell of the first worksheet                                                                     |
| pptx, pptm, potx, potm | `slides.worker.test.ts` under `packages/pptx-artboard`' config | `importPptx`, `savePptxOnto`                                                                                                                                                                                 | a word typed at the start of the first text box with text                                                    |

The workbook engine is the checked checkout's own WebAssembly build, which git does not
hold: `run.mjs --format xlsx` refuses to start when
`packages/xlsx-wasm/generated/` is older than any of the engine's tracked sources in that
checkout (`apps/sheets/native`, `packages/xlsx-wasm/{rust,vendor}`; a checkout or merge gives
the files it changes the current time; build it
with `bun run --filter @gladoffice/xlsx-wasm build`, under `../tmp/heavy.sh`).

## Random edits

`--random <n>` also gives each file `n` sequences of one to three ordinary edits, chosen by
`--random-seed` (the first seed, default 1) and the file's name, so a run repeats. The edits
are the editors' own (`workers/{docs,sheets,slides}-random.ts`): typing, splitting, joining and
moving paragraphs, formats, lists, table rows and cells, a quarter with tracked changes on, in
Word; rows, columns, cells and sheet names in Excel; elements, text and slides in PowerPoint,
where the deck is edited and saved a second time, as in the editor. The saved file is opened again and
compared with the document as edited: every edit is there and what was not edited is as
before. A workbook's edit is saved, taken back
and saved again, so the second file must equal the one opened. Values the
readers derive (a table's column shares, ids counted anew) are left out of the comparison: the
lists stand at the top of each file. `results.<job>.jsonl` names each sequence with problems
(`sequences`: seed, edits, problems); with `--keep 1` its file is kept and the values that differ
are shown, so keep such a run off anything shared.

```bash
ls -d $PWD/fixtures/docs/*.docx > ../tmp/files.txt
node tools/roundtrip/run.mjs --format docx --files ../tmp/files.txt --random 10 --keep 1 --run random-docx
```

Each edit of the table starts from the file as opened. A file the reader refuses is recorded as
`refused` with its reason and gets no save; an encrypted package (an OLE compound file
with an `EncryptionInfo` stream) is refused as `password-protected`, counted apart.

## Checks

Every save (`checks.mjs`, plus `apps/docs/tests/helpers/corpus-compare.ts` and
`apps/sheets/tests/helpers/corpus-compare.ts`, shared with the corpus sweeps):

- the output opens again in our reader and shows the same text or cells, with the edit;
- no used part lost (an orphan part dropped is listed apart); changed and added XML parts
  well-formed (`xmllint --noout`, when on `PATH`; no schemas are fetched); no new dangling
  relationship, unknown `r:id` or part without a content type;
- an unedited save rewrites and adds nothing; an edited save rewrites only the part it
  edited and bookkeeping parts (`docProps`, and for workbooks the shared strings, the
  workbook part, its relationships and the content types; the part the workbook's
  calcChain relationship names may go; the formula-results pass may rewrite only the
  worksheets, and the reopened cells are compared without formula values and array or
  spill ranges); a SmartArt diagram the edit was in may go with its own parts, as its
  shapes;
- counts per part kind stay as they were: Word content controls, bookmark starts and ends,
  tracked changes and property changes, comments and their ranges, fields, hyperlinks,
  note references, drawings, tables and cells, equations; workbook sheets, defined names,
  data validations, conditional formats and rules, merges, hyperlinks, tables, drawings,
  sparklines, comments, charts, pivot tables; slides, shapes, connectors, pictures, frames,
  groups, tables, timing, transitions, notes, comments, charts;
- no new id problem: a revision id used twice, a bookmark without its other end, a
  bookmark id or name used twice;
- Word only: body, deleted, header, footer, note and comment text and the paragraph, table
  and drawing counts as in the corpus sweep; the typed word inside its cell or control.

## Process limits

`run.mjs` lists the corpus (`../fixtures-local/office-corpus/{docx,xlsx,sources}` beside the
main checkout, or `--dirs`, or `--files <list>`), takes a seeded sample when asked, and runs
chunks of files (`--chunk`, default 100) in `--jobs` worker processes (under `nice`, except on Windows). Relative paths in
`--dirs` and `--files` are taken from the folder `run.mjs` was started in. A file
gets `--file-ms` (default 300 s) before its worker is killed and the file recorded as
`timeout` (the worker's process tree is killed; `taskkill /T` on Windows); a worker over 1.5 × `--mem-mb` resident (V8 heap cap `--mem-mb`, default 6144)
is killed and the file recorded as `oom`; a worker that dies records its file as `crash`.
The rest of the chunk then runs in a fresh worker. One open or save inside a file has
`RT_OP_MS` (default 120 s), and the workbook engine client its own 60 s; either is
recorded as `timeout`. New chunks wait while `../tmp/quiet.flag` exists, the load is
25 or more, or less than 15 GB of memory is free (`--max-load`, `--min-free-gb`,
`--ignore-quiet 1`).

## Output

`../tmp/roundtrip/<run>/` (or `--out`): `run.json` (checkout, branch, SHA, harness SHA,
sample and seed, wall time), `results.<job>.jsonl` (one line per file: status, time, the
problems of the unedited save and of each edit, `null` for an edit with no place to go),
`summary.json` and `summary.md` (outcomes, phases, failure kinds by file count, the top
classes with an example each, the 20 worst examples, timings). A run started again with
the same `--run` resumes after the files it has, and refuses to when the checked commit, the
harness commit, the format or the file selection (`--files`, `--dirs`, `--sample`, `--seed`)
changed (start a new `--run` then). Problems name parts and elements, never
document content; corpus files are never copied. With `--keep 1` every save with problems
is written to `<run>/saved/<path hash>-<file name>.<phase>.<ext>` to open and compare (outside git).

## Tests

`node --test tools/roundtrip/tests/roundtrip.test.mjs`: the checks on packages built in the
test, and one Word file and one broken file through `run.mjs` and the real Docs code.
