# Importing Dot's deliveries

How a batch of Dot's template deliveries enters the catalogue: the mechanical steps, run by
one script, then the model work, run as parallel Codex shards. Earlier imports (deliveries
001–011; commits 39e67c863, f17723d08, 6bd756a1c, 56f89c0db, 6fe9ec242) were done by hand
in the same order; this file is that procedure written down.

Timings were measured on 2026-10-20 on this Linux box under load (load average 20–25) with
a dry run of 20 templates in two deliveries (one split into 11 parts), and extrapolated to
1,400 templates. Codex timings come from the 2026-10-17 and 2026-10-19 runs.

## What a delivery is

`gladoffice_delta.py deliver` (Dot's handoff kit) writes
`gladoffice-templates-delta-<label>-<stamp>.zip`. The label is a number `NNN` (deliveries
001–019) or, from the packages of 2026-10-21 on, a series and a number: `A01`, `A02` …
(package A, relaid pages of existing templates) and `B01` … (package B, new templates);
summary.json then says `"delivery": "A01", "series": "A"`. Deliveries are imported in
order: the numbered ones, then series A, then B, each by number. Above 500 MB a zip is split into
`<zip>.part001…` with a merge note (`<name>-` plus "merge note" in Chinese, `.txt`; each part's and the whole file's
size and SHA-256). The importer checks expanded sizes from disk. A split delivery may
expand to 4 GiB in total, with the same 256 MiB per-entry limit as a standalone delivery. Inside:

- `files/packages/templates/templates/*.json`, `files/packages/templates/assets/img/*`,
  `files/packages/templates/assets/src/*`: new templates, pictures and picture sources (in
  series A only cut-outs of base pictures, IMAGES.md §13);
- `relayout/files/packages/templates/templates/*.json` (series A): base templates Dot relaid,
  with `relayout/relayout.json` (the same as summary.json `relayout`): per file the template,
  `baseSha256`, `sha256` and `pagesChanged`; `notes/relayout-ids.txt` and summary.json
  `relayoutTemplates` list them (see Relaid templates);
- `translations/files/packages/templates/translations/<lang>/<id>.json` (series B): Dot's
  translations of the new templates, never zh-TW; summary.json `translations` lists them;
- `json-additions.json`: the keys to add to `assets/manifest.json` (picture records) and to
  `remakes/*.json` (old → new template), never whole files;
- `summary.json`: delivery number, base commit, template ids and every file's SHA-256 (the
  ledger of that delivery); `notes/template-ids.txt`; `notes/<delivery report>*.txt` (the file name is Chinese), Dot's report,
  with the sections "picture subjects" (`asset<TAB>subject` for pictures whose prompt has no
  `Subject:`), "not fully restylable" (`template id<TAB>reason`, or the id alone; decoration
  or texture that cannot be separated without redrawing; "not fully restylable style" until
  delivery 019, "not fully restylable design" from package A on) and "cut-outs for Tom",
  pictures Dot could not cut out (template, page, element and picture on one line); the
  exact Chinese file and section names are in `tools/import-delivery.mjs` and
  `tools/import-delivery-core.mjs` (`parseReportSections`). Packages A and B
  add `notes/TODO-dot-excerpt.md`, the checks Dot could not run.

Dot's own ledger, `dot-ledger/delivered.json`, has the SHA-256 of every file ever
delivered (`files`: new files, relaid templates and translations) and of every manifest or remakes value (`keys`, `<file>#<key>`, hashed as
Python's `json.dumps(value, sort_keys=True)`); pass it with `--ledger` when Dot sends it.

**Deliveries are ordered increments.** A later delivery may replace a template an earlier
one delivered: Dot's corrections (013 replaced 8 templates of 012; 014 fixed the author of
460 templates of 012 and 013; 016 fixed the roles of 103 templates of 014 and 015). Import
such deliveries together, in one run: the copy step takes the last version of every file
and every json-additions key, the verify step checks each version against its own
`summary.json` and only the last one against the ledger, and `REPORT.md` lists the
corrections. A correction of a template that is already in the repository (imported in an
earlier run) is still a collision; merge it by hand three ways (base: Dot's base commit,
theirs: the delivery, ours: `next`), taking Dot's change only where ours still equals the
base.

## Before the delivery arrives

1. A fresh worktree from `next`, e.g. `git worktree add ../worktrees/dot-012 -b templates/dot-012 next`,
   set up as usual (`bun install`, copy `packages/xlsx-wasm/generated` and
   `apps/sheets/fixtures/generated`, `node tools/zh-tw.mjs`).
2. `export TMPDIR=$HOME/.cache/gladoffice-e2e-tmp` (renders and size checks start browsers).
3. Put the downloads in one folder of their own, e.g. `~/Downloads/dot-012/`. Nothing in it
   is ever run; the script only reads, hashes and unzips it.

## 1. Mechanical steps: `tools/import-delivery.mjs`

From `packages/templates`:

```bash
node tools/import-delivery.mjs ~/Downloads/dot-012/ [--ledger delivered.json]
node tools/import-delivery.mjs --work ../../../dot-import/d012-015 --status
```

The work folder defaults to `dot-import/d<first>-<last>` next to the repository (labels:
`d012-015`, `dA01-A03`), with each delivery unpacked in `unpacked/<label>`. It holds
`state.json`, the unpacked deliveries, `tools.log`, `new-ids.txt`, `model-work.json` (and the
same lists as `ids-*.txt`), `deco-unsure.jsonl`, `not-restylable.json`,
`picture-subjects.tsv`, `library-exclude.pending.json` and `REPORT.md`.

Each step records itself in `state.json`; a rerun skips the steps already done, so after a
failure fix the cause and run the same command again. `--redo <step>` runs one step again,
`--from <step>` that step and every later one, `--until <step>` stops after it.
`--rollback` removes every file the import created, restores every file it changed from
the work folder's backups (the manifest and remakes maps, relaid templates, the translation
files the size check changed, `partly-restylable.json`, `tools/relayout-imported.json`)
and rebuilds the index. Steps that change nothing never fail a rerun.

| step         | what it does and checks                                                                                                                                                                                                                                                                                                        |           20 templates |                    1,400 (estimate) | on failure                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------: | ----------------------------------: | ---------------------------------------------------- |
| unpack       | joins parts; each part and the joined zip against the merge note (size, SHA-256); `unzip -t`; unzips                                                                                                                                                                                                                           |                  1.0 s |                2–4 min (about 4 GB) | download the named part again                        |
| verify       | every file against `summary.json` and `--ledger` (last versions; keys too); only the three delivery folders; ids list matches; relaid templates and translations as below                                                                                                                                                      |                  0.1 s |                                30 s | ask Dot; never edit a delivery                       |
| copy         | new files and Dot's translations only; identical files skipped; a file or manifest key that exists with other contents is a collision, and then nothing is copied; a cut-out's record goes right after its original's (IMAGES.md §13), any other at the end, no other line of the manifest changes                             |                  0.4 s |                             1–2 min | see Collisions                                       |
| relayout     | relaid templates: overwritten, merged page by page, or a conflict (Relaid templates)                                                                                                                                                                                                                                           |                        |                                     | merge a conflict by hand                             |
| dates        | `created` (template-semantics.md, Creation time): a relaid template keeps the one of the file it replaces, a new template without one is dated now                                                                                                                                                                             |                        |                                     |                                                      |
| author       | old spellings (`GPT-6 Astra xhigh`, `gpt-6-astra`, `(configured xhigh)`, notes after `;`) to `<model> <effort>` (AUTHORING.md); `GPT 6 Astra` without effort gets `xhigh`, Dot's setting                                                                                                                                       |                  0.0 s |                                 1 s | anything still invalid is listed: fix by hand, rerun |
| looks        | `styles` through stylepick's `data/template-id-map.json` (`splitTemplateText`, template-semantics.md, Styles and looks): looks move to `looks`, old ids become their target                                                                                                                                                    |                  0.2 s |                                 1 s | —                                                    |
| ids          | element ids unique within each page: later repeats become `<id>-2`, `<id>-3` … (as in 80277b39b); only ids change                                                                                                                                                                                                              |                  0.1 s |                                 2 s | —                                                    |
| winding      | joined shapes whose pieces run opposite ways and cancel (svg-asset-library.md, 13): `bun tools/fix-winding.ts --write` on the new and relaid templates, before the validator rejects them                                                                                                                                      |                  < 1 s |                                 2 s | see the error, `--redo winding`                      |
| palette      | colours of fills, strokes and text missing from `palette` appended (AUTHORING.md, Restylable templates rule 4), however many; `tools/complete-palettes.mjs` runs it on any template                                                                                                                                            |                  0.2 s |                                 3 s | —                                                    |
| nav          | websites whose topbar links lack nav states (the rule of ce91435e1a, after Dot's base) get them through `tools/nav-states.mjs` (`applyNavStates`): drawn active markers removed, one style per family; a site the rule already accepts is left alone                                                                           |                        |                                 2 s | —                                                    |
| validate     | the validator on the new templates; a page without roles or without `colorScheme` is allowed here                                                                                                                                                                                                                              |                  0.6 s |                                10 s | fix the template (it is new and untracked), rerun    |
| roles        | `infer-roles --write`; Dot's roles are kept                                                                                                                                                                                                                                                                                    |                  0.5 s |                                15 s | —                                                    |
| deco         | `infer-deco --write`; Dot's kinds kept, sure kinds written, unsure ones to `deco-unsure.jsonl`                                                                                                                                                                                                                                 |                  0.6 s |                                20 s | —                                                    |
| schemes      | `bun tools/store-schemes.ts` on the new and relaid templates: both colour schemes and the colour map in `colorScheme` (template-semantics.md, Light and dark); after `deco`, whose kinds decide the map                                                                                                                        |     0.1 s per template |                               5 min | fix, `--redo schemes`                                |
| revalidate   | the validator again, now strict                                                                                                                                                                                                                                                                                                |                  0.5 s |                                10 s | fix, `--redo revalidate`                             |
| lang         | language detection; `und` listed (`ids-und.txt`) for the tags job                                                                                                                                                                                                                                                              |                  0.1 s |                                 5 s | —                                                    |
| translations | Dot's translations (package B): `fonts` completed as `translations.mjs apply` sets them and `source` hashes recorded where Dot brings none (`deliveredTranslation`); a file we do not ship (no `texts`, such as Dot's name-and-tags files, or in the template's own language) is removed and listed in `held-translations.tsv` |                        |                                 2 s | —                                                    |
| restyle      | old-standard checks (below); Dot's "not fully restylable" list joins `partly-restylable.json`; "cut-outs for Tom" into `REPORT.md`                                                                                                                                                                                             |                  0.2 s |                                10 s | —                                                    |
| sizes        | `translations.mjs check <ids> --lang <l> --fix-sizes` (Chromium) for en, fr, es, ja, ko, zh and zh-TW on the relaid templates and those Dot translated; then `tools/zh-tw.mjs`                                                                                                                                                 |                        |                                     | an overflow is listed in `REPORT.md`                 |
| library      | adds `library-exclude.pending.json` to `assets/library-exclude.json` (a reason already there kept), then `scripts/build-library.mjs`: records of the new pictures (IMAGES.md §12)                                                                                                                                              | about 10 s + measuring | about 10 s + 2,000 pictures in 25 s | the builder's message                                |
| index        | `build-index.mjs`: catalogue, search data, shelf, style lexicon check                                                                                                                                                                                                                                                          |                   27 s |                                40 s | a size budget: see `docs/spec/quality.md`            |
| check        | the whole validator; with `--tests` also the template tests (`--testTimeout 120000`)                                                                                                                                                                                                                                           |          20 s (+160 s) |                       25 s (+4 min) | see below                                            |
| report       | `REPORT.md`, `model-work.json`                                                                                                                                                                                                                                                                                                 |                  0.1 s |                                 1 s | —                                                    |

Total without tests: 30 s for the dry run; about 6–10 minutes for 1,400 templates, mostly
moving gigabytes.

**Uses.** Every template carries `uses`, 1-3 ids of `uses/uses.json` (`[]` is a `no-uses`
warning; template-semantics.md, Uses); Dot's workers write it with `styles` and `looks`, and the
validate step rejects a template without it (`uses required`). For a delivery that lacks
them, label the new templates before going on, then rerun the import:

```bash
node tools/uses.mjs prepare --ids <work>/new-ids.txt --out <work>/uses
for d in <work>/uses/uses-*; do
  codex exec -m gpt-6-astra -c model_reasoning_effort=xhigh -s workspace-write \
    --skip-git-repo-check -C "$d" "$(cat "$d/prompt.md")" < /dev/null
done
node tools/uses.mjs apply <work>/uses/uses-*/output.jsonl
```

**Collisions.** A delivered template id, picture or manifest key that already exists with
other contents stops the copy step before anything is written. That means Dot changed a
base file or reused a name. `--skip-collisions` imports the rest and lists the collisions
in the report. A skipped template's new pictures are still copied. Never overwrite a base
file from a delivery.

The steps from `author` to `restyle`, and `library`'s marks, run on the new and the relaid
templates. `lang`, the tags, styles and translation jobs and the roles sample take the new
templates only.

### Relaid templates (package A)

Package A relays out monotonous pages of 913 existing templates (3,096 pages). Dot's list is
tracked at `tools/relayout-list.json` (the `relayout-list.json` of the tasks zip, base
f415828b26: `template`, `pages` = the page ids Dot may change). Dot changes only the
layout of those pages, plus `looks` and `palette`; texts, element ids, speaker notes,
pictures (or their cut-outs), page ids and order, translations and every other field stay.

- **verify** checks each `relayout/files/<path>` against `relayout/relayout.json`, summary.json
  (`relayout`, `relayoutTemplates`), `notes/relayout-ids.txt`, the relayout list (the
  template and every page of `pagesChanged`) and the ledger. It reads the base version
  (`git show <baseCommit>:<path>`; its SHA-256 must be `baseSha256`) and checks Dot's rules
  again (`relayoutProblems`, the same as `gladoffice_delta.py`): only listed pages
  changed, and exactly those of `pagesChanged`; page ids and order kept; on each, every
  text by its element id, the speaker notes and every picture, a cut-out counting as the
  picture it was cut from (`derivedFrom`, with the delivered manifest records); no
  top-level field changed but `looks` and `palette`. Series A delivers no new template.
- **relayout** writes the last version of each relaid template of the run:
  - **overwritten** when ours (the file before this import) is the base (`baseSha256`), a
    version an earlier delivery of the run sent, or the version recorded in
    `tools/relayout-imported.json` (Dot's, or ours right after that import), so a later
    A delivery may redo a template;
  - else **merged** three ways per page (base: the template at `baseCommit`; theirs: Dot's;
    ours): Dot's pages of `pagesChanged`, and Dot's `looks` and `palette`, are taken where
    ours still equals the base; everything else stays ours. The result is ours' text with
    Dot's page texts put in. A page ours changed only in its motion (the page's
    `transition`, `camera` and `advanceAfter`; the elements' `animation`, `animations` and
    `link`, found by element id) is Dot's page with our motion put back on it (motion
    added after the base, such as a flagship's hand-made motion, follows the elements
    to their new places);
  - else a **conflict** (ours changed a page or field Dot changed too, or the page is gone):
    listed in `REPORT.md`, not written. Merge it by hand from the unpacked delivery.
- The report step records each relaid template in the tracked
  `tools/relayout-imported.json` (`delivery`, Dot's `sha256`, `imported`: ours after the
  import's steps). Commit it with the templates.
- **sizes**: the relaid templates keep their translations, which must still fit the new
  layout. Overflowing texts are stepped down (`--fix-sizes`, at least 70 %); what still
  overflows is listed in `REPORT.md` for a shorter translation.
- `REPORT.md` has a "Relaid templates" section (template, delivery, overwritten or merged,
  pages changed; the conflicts; the size checks) and "Cut-outs for us to make", Dot's
  "cut-outs for Tom" lines.

### Translations of new templates (package B)

Dot translates the new templates of package B (en, fr, es, ja, ko, zh; never zh-TW) and runs
the size check. **verify** checks each file against summary.json `translations` and the
ledger, and that its template is one the run delivers. **copy** copies them under the
same rule as every file (new files only; a colliding template's translations are not
copied). The `translations` step gives each text a hosted family that draws it where
Dot's or the element's cannot, records the hashes of the source each file was translated
from (`source`; Dot's own when the delivery brings them, else those of the delivered
template's text, so a delivery in the older format without hashes imports as before;
template-semantics.md, Translations, Source hashes), and holds back the files we do not
ship (no `texts`, or the template's own language; B01–B06 had 25). It also records the
source hashes of the name, description and tags in each new or relaid template's own `i18n`
(`i18n.<lang>.source`): Dot's own where the template brings them, else those of the
delivered English, except that a relaid template keeps ours for each value Dot left as it
was; a delivery without them imports as before. The `sizes` step measures them again in
Chromium, then `tools/zh-tw.mjs` runs.
`model-work.json` leaves them out of the translation lists, and `jobs.mjs prepare tr`
skips a translated template and language anyway.

### Package E

Series E (`E01` … `E05`, package of 2026-10-31, 8 to 12 templates each) is the same format as series D: 55 new
occasion websites and one remake, for the 56 rows of that package's `production-list.json`;
it is imported after series D. The remake is `website-apple-day-bough-g33705` (World Apple
Day): Dot made it again from scratch under the same id, so its template file and its
translations collide with the old ones. Before the import delete the old template, its
translations in every language (zh-TW included) and its old pictures `img1-g33705-*` (the
new ones have other slot names), then import as usual. Dot does not cut out: the "cut-outs for Tom"
section of its report lists each cut-out original, to be cut here (`cutout.mjs --place`).

### Package G

Series G (`G01` … `G07`, package of 2026-10-31, 8 to 12 templates each) has the same format as series E: 80 style-gap
templates (23 websites and 57 presentations, so that every style has a website and a presentation; owner decision,
2026-10-31), the rows of that package's `production-list.json`; no remake, no occasions. It is imported after series E.
Dot does not cut out: the "cut-outs for Tom" section of its report lists each cut-out original, to be cut here
(`cutout.mjs --place`). Every template's first style is its row's style and every template is complete (five
translations, fr and zh catalogue entries without `EN: `), so `translations/pending-meta.json` needs no entries for it.

### Package N

Series N (`N01` … `N30`, package of 2026-11-02) has the same format as series E and G: 438 new design templates
(no websites, apps or presentations), one per row of the use-case plan (the plan maps each suffix
`n001` … `n438` to its row). Later deliveries correct earlier ones (same file names). English only: the zh and fr
catalogue entries are `EN: ` placeholders, so run `node scripts/pending-meta.mjs add <new ids>` between `copy` and
`validate`; the translation job replaces them later. No animation (added later with `tools/auto-animate.mjs`), no
`colorScheme` (not websites), so `nav`, `schemes` and settle-geometry do not apply. Dot could not start a browser
for this package: render, fonts, measure, roles/deco overlays and critique run here after the import.

### Package O

Series O (package of 2026-11-04) is 223 gap templates (design categories, no websites, apps or presentations), one per row of
the package's `production-list.json` (suffix `o001` … `o223`). Dot sent it as one consolidated zip
(`gladoffice-templates-series-O-consolidated-O01-O20.zip`: O01 to O20 replayed, `summary.json` has `"delivery": "O01-O20-consolidated"`,
`"packageType": "consolidated"`, a final report (a Chinese-named `.md` file in `notes/`) with the three report sections, and `notes/checks.json`).
Stage a copy of the zip under the name `gladoffice-templates-delta-O01-consolidated.zip` (the bytes are not changed) in a folder of its own and import it
as delivery O01. English only (`EN: ` placeholders: `pending-meta.mjs add` between `copy` and `validate`), no animation, no websites. Every
record in `notes/checks.json` is `partial`: Dot had no browser, so render, text fit, critique and the page-by-page acceptance run here.

### Package T (T1 new templates, T2 redos)

Packages T1 (213 new templates, ids ending `-t001` … `-t213`, batches `T1-B01` … `T1-B11`) and T2 (the 223
`-oNNN` templates made again from scratch under the same ids, `T2-B01` … `T2-B11`) of 2026-11-18 have their own
format and their own importer, `tools/dot-templates/import.mjs` at the repository root (`import-delivery.mjs` is
not used for them). A delivery (`gladoffice-templates-<label>-<stamp>.zip`, a correction `-r2` …, above 500 MB
split into `.part001` …) holds `files/templates/<id>.json`, `files/slots/<id>.json`, the placeholder pictures
`files/assets/img/*.png` (flat tones made by the package's `slot.mjs`), `assets-manifest-additions.json`,
`picture-slots.json`, `pending-meta-ids.txt`, `notes/checks/<id>.json` (Dot's gate record), `summary.json`,
`REPORT.md` and `SHA256SUMS`. Every picture frame is a slot: a `picture_search` query (`fill: library`) or an
AI-picture brief with a query (`fill: generate`).

```bash
node tools/dot-templates/import.mjs ~/Downloads/dot-T1-B01/gladoffice-templates-T1-B01-<stamp>.zip [--dry-run] [--no-render] [--no-index] [--out <dir>]
```

Run it on a branch of its own; one delivery per run, in batch order. It writes its work into
`../tmp/dot-templates/<label>/` (`--out` moves the root):

1. **verify**: the zip against `<label>-SHA256.txt` beside it when there (parts joined first), every file
   against `SHA256SUMS` (a changed, missing or unlisted file under `files/` or `notes/checks/` refuses the
   delivery), `summary.json`'s hashes and templates, and the delivery layout (any other path refuses it).
   Selected files are hashed one at a time as they are written to the work folder and kept in `unpacked/`.
2. **gate**, per template, with the repository's tools: the package's rules (the series' id suffix, the author
   `GPT 6.2 Astra xhigh`, no `created` or `colorScheme`, `EN: ` metadata listed in `pending-meta-ids.txt`, one
   slot record, placeholder and manifest record per frame), the validator strict (its notes count; `created`
   and `colorScheme` are left to the import), the audit against the whole catalogue's names, and the critic as
   the template scan runs it (the package's blocking kinds; up to three `overlap` findings Dot accepted with a
   reason). A T1 id the catalogue already has, or a T2 id it lacks, is refused. A refused template is not
   imported; the rest go on.
3. **slots**: each slot gets the best library picture (`picture_search`'s ranking, then the share of the
   query's words its subject sentence carries, the slot's kind and cut-out, the template's styles and the quiet
   side for text); never a picture the template already uses, a picture the batch uses only when nothing else
   fits. A pick that carries less than half of the query's words is _weak_. A `generate` slot gets a library
   picture as a **stand-in**: its brief goes to `../tmp/dot-templates/ai-picture-queue.jsonl` (one JSON object a
   line, keyed `<template>/<slot>`, with the frame, palette and the stand-in) and the stand-in to the tracked
   `tools/dot-templates/ai-stand-ins.json` (template → `<page>/<element>` → picture and slot), so a later
   generation can replace it (Dot's picture package TP1: `tools/images/import-slot-pictures.mjs`, IMAGES.md §11b). The wired templates are validated again; no placeholder reaches the catalogue.
4. **T2, old against new**: the old version (kept in `old/`) and the new one get the same signals: validator
   problems, audit warnings, critic findings (blocking and all), picture frames, and for the new one the fills
   (empty, weak, stand-ins) and the share of the old name's and description's words it still uses (below 20 %
   it may have left the subject). The redo replaces the old file only when it is equal or better on every
   signal; `decisions.json` lists each decision with its reasons. A reviewer who looks at the contact sheets
   sets `"override": "new"` or `"old"` (and a `note`) there and runs the import again: the override wins over the
   signals, never over a failed gate; a rerun that turns a written redo back to `old` restores the old file and
   its translations.
5. **sheets**: `sheets/sheet-NN.jpg`, three templates a sheet, rendered with the editor's renderer
   (`tools/dot-templates/compare.mjs`, which also runs on its own: `node tools/dot-templates/compare.mjs <out>
<old dir|-> <new dir>`): for a redo the old and the new version side by side, each as its first page large
   and a strip of up to eight pages; a T1 template alone.
6. **write** (not with `--dry-run`): each accepted template with `created` (now for T1, the old file's for a
   redo), its id in `translations/pending-meta.json`; a redo's old translations (they no longer match its texts)
   are removed and kept in `backup/`, listed in the report for the translation job; `bun tools/store-schemes.ts`
   for websites and apps; `scripts/validate.mjs --strict` on the written templates; `scripts/build-library.mjs` (a redo changes
   which templates use a picture) and `scripts/build-index.mjs` (`--no-index` skips both). `../tmp/dot-templates/imported.json` records what was written, so a corrected
   delivery (`-r2`) may overwrite a template this importer wrote, and nothing else.
7. **report**: `REPORT.md` (refusals, the redo table, every fill with its match, removed translations, the final
   validation, Dot's report) and `report.json`.

Exit code 1 when the delivery or a template was refused or the final validation failed. Then commit the
templates, `translations/`, `tools/dot-templates/ai-stand-ins.json` and the rebuilt `src/`. Tests:
`tools/dot-templates/tests/import.test.mjs` (`a T1 delivery is read and checked against its SHA256SUMS and
summary`, `a delivery with a changed file, an unlisted file or a stray path is refused`, `a slot gets the best
library picture, never one its template already uses`, `wiring fills every frame, queues the AI brief and keeps
its stand-in`, `a redo replaces the old template only when it is equal or better`, `the decision file keeps a
reviewer's override and note`, and more).

### Package C

Series C (`C01`, `C02` …) delivers new templates like series B, for rows 1–1116 of package
C's `remaining.json`. Series D (`D01` …, package of 2026-10-28) is the same format for the
rows handed to Dot after package C; it is imported after series C. C02 added `reference-only/`: whole-file snapshots of 57 templates C01
had delivered, with `looks` corrections (56) and picture-crop wrappers (2), and two Python
patch scripts with their records in `notes/`. The importer reads neither (verify hashes
only `files/`, `relayout/files/` and `translations/files/`), and the scripts are never run.
When C01 and C02 are imported together the snapshots replace C01's files right after
`copy` (`--until copy`, check each file still has C01's SHA-256 and each snapshot its
summary.json `reference_corrections` SHA-256, copy, then run the remaining steps), which is
what the guarded patches do to an untouched file. Once a C01 template has changed here,
apply the patches' records by hand instead.

**Template tests in the dry run.** All pass except `Home shelf candidates give every UI
language the rotation of the full catalogue`. That failure comes from the dry run's
duplicate templates (copies of existing ones with new ids tie in the shelf ranking), not
from the import. Under heavy load four tests time out at the default 5 s; the script
already passes `--testTimeout 120000`.

### Old and new standard

Some templates follow the authoring rules of 2026-10-20 (AUTHORING.md › Restylable
templates: `deco` and `ornamentKind`, native `strokeKind` lines, `Subject:` in prompts, the
author format). Others are older. The import accepts both, upgrades what it can, and
records the rest. Templates whose decoration or texture is painted into a picture are
marked partly restylable in the tracked `partly-restylable.json` (owner, 2026-10-21;
docs/spec/template-semantics.md, Visual styles).

- **Upgraded automatically:** the author format; roles; sure `deco` kinds.
- **Recorded in `not-restylable.json`** (template → reasons) and listed in `REPORT.md`:
  - templates that Dot's report lists under "not fully restylable";
  - templates with hand-drawn lines drawn as paths: an open stroked `path` of six or more
    commands with no `strokeKind`. No tool turns these into native drawn lines, so they
    are listed for Dot or a later fix. Plain curves of three or four commands, such as
    timeline rails, are not listed;
  - templates with decoration still without a kind after inference. Rerun
    with `--from restyle` after the deco review.
- **Marked in `partly-restylable.json`** (tracked, template → reason, a reason already
  there kept; `--rollback` restores the file): by the `restyle` step, the templates of
  Dot's "not fully restylable" list, with the reason `Dot: <Dot's words>`; by the
  `library` step, the new templates that use a picture `assets/library-exclude.json`
  leaves out as a frame, texture or ornament. A later review that adds such pictures to
  the exclusions must mark their templates too: the validator fails until it does.
- **Pictures** of the templates Dot listed go to `library-exclude.pending.json`; the
  `library` step adds them to the image library's `assets/library-exclude.json`.
- **Subjects** from "picture subjects" go to `picture-subjects.tsv`. They are free text, and the
  library takes subject ids from `packages/stylepick/data/picture-subjects.json`, which
  stylepick's `tools/subjects/label-shards.ts` and `build-picture-subjects.ts` fill for new
  pictures (until then the builder maps a `Subject:` sentence by keywords). The report also
  lists generated pictures that have neither a `Subject:` sentence nor a report line.
- **Hints:** prompts that mention a decorative border, ornament, paper grain, torn edges or
  a vignette are listed as candidates for review, not as verdicts. Across the existing
  catalogue, 253 templates match.

### Picture sites

A picture site holds at most 20,000 files (docs/spec/architecture.md, Pictures site);
`img0` is full and closed, and since 2026-11-19 new pictures go to the open site, `img2`. The
picture tools (`gen.mjs`, `import.mjs`, `art.mjs`, `cutout.mjs`, `extract-embedded.mjs`, the
typical-picture import) name new pictures `img2-…` themselves and refuse a new picture on a
closed site. A delivery imported with plain names is moved before it is committed, and the
mapping kept beside the import's report (outside the repository):

```bash
node tools/images/move-to-site.mjs --map ../tmp/<import>/picture-renames.json --write @<new pictures>
node scripts/build-index.mjs
```

(`--site` defaults to the open site.) The tests `every picture site holds at most 20,000
files` and `img0 takes no new pictures, and every picture site stays under 20,000 files` fail
while a site is over or `img0` grew; the build check warns at 90 % of a site.

### Commit the mechanical import

Once packs.json pins the template data, `bun run assets:edit templates` comes before the import
and the templates, translations and picture records are committed in the `gladoffice/assets` clone
after `bun run assets:save templates` (`tools/packs/README.md`); this repository gets the rest.

```bash
git add packages/templates/templates packages/templates/assets packages/templates/remakes \
  packages/templates/translations packages/templates/tools/relayout-imported.json
git commit   # feat(templates): add Dot's deliveries NNN to MMM, N new templates (A: N relaid templates)
git add packages/templates/src && git commit   # the rebuilt catalogue, as in f17723d08
```

Use the first message for the delivery count, the pictures, the sources and the manifest
entries, and say that every file was checked against the delivery's SHA-256, as 39e67c863
did.

## 2. Model work: sharded Codex jobs

`tools/delivery/jobs.mjs` cuts each kind of work into shard folders. Each folder holds the
input and `RULES.md`, with `<shard>.job.json` (model, effort, prompt) beside it.
`tools/delivery/run-jobs.sh` starts one `codex exec` per shard as a background process,
with a log per shard, then runs two retry rounds for any shard without a valid output.
Its progress file ends with `ALL DONE`. `merge` checks every output (vocabulary ids,
counts, formats) and writes it into the templates without reformatting them. Models follow
the owner's rules: `gpt-6-astra` xhigh for everything except template text, which is
`gpt-6.1-sol` xhigh. The coordinator never writes or reviews translations, and Traditional
Chinese is generated (`tools/zh-tw.mjs`), never translated.

From `packages/templates`, with `W` the work folder and `J=$W/jobs`:

| order | kind                                                                                                            | prepare                                                                                                                              | shards for 1,400                             | wall time                                          | merge                                                         |
| ----- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------- |
| A1    | styles-looks (only templates with neither `styles` nor `looks`; renders and contact sheets, stylepick's digest) | `jobs.mjs prepare styles-looks --ids $W/ids-styles.txt --jobs $J/styles-looks` (renders ~2.5 s per template, `--parallel` processes) | 42 per shard; ~34                            | ~9 min per shard                                   | `merge styles-looks --jobs $J/styles-looks`                   |
| A2    | tags-en (and `lang` for `und`)                                                                                  | `prepare tags-en --ids $W/new-ids.txt --und $W/ids-und.txt --jobs $J/tags-en`                                                        | 17                                           | ~5–8 min                                           | `merge tags-en …`                                             |
| A3    | tags-i18n (zh, fr), after A2 is merged                                                                          | `prepare tags-i18n --ids $W/new-ids.txt --jobs $J/tags-i18n`                                                                         | 17                                           | ~8–10 min                                          | `merge tags-i18n …`                                           |
| A4    | lexicon, after A3: first `node scripts/lexicon-concepts.mjs`                                                    | `prepare lexicon --jobs $J/lexicon`                                                                                                  | one per language that has new concepts (≤25) | ~7 min                                             | `merge lexicon …` (runs `build-lexicon.mjs`, ≥95 % coverage)  |
| B     | translations (en, fr, zh, es, ja, ko)                                                                           | `prepare tr --ids $W/new-ids.txt --tag d012` (shards `tr-jobs/d012-<lang>-<n>`)                                                      | ~78 of 100                                   | ~1.5 h at 36 at once (d011: 72 shards, 1 h 37 min) | `merge tr --jobs …/queue-d012.txt`, then `check-tr` (~25 min) |
| C1    | deco review of `deco-unsure.jsonl` (as in 84ac66a12)                                                            | `prepare deco --unsure $W/deco-unsure.jsonl --jobs $J/deco` (renders: ~25 s per template)                                            | 30 templates per shard                       | renders dominate: ~40 min per 100 templates        | `merge deco …` (`infer-deco --decisions … --write`)           |
| C2    | roles review of a 2 % sample (as in 6bd756a1c)                                                                  | `prepare roles --ids $W/ids-roles-sample.txt --jobs $J/roles`                                                                        | 12 per shard, 2–3 shards                     | ~3 min renders + ~5 min                            | `merge roles …`                                               |

The styles-looks job also reclassifies the whole library (docs/spec/template-semantics.md,
Styles and looks): `prepare styles-looks --all --styles-only --ids <all ids> --jobs <dir>
--parallel 10` keeps every template's looks and `merge` replaces only `styles`; then
`node tools/style-coverage.mjs` refreshes `tools/style-coverage.json`.

Launch every prepared kind the same way. Several kinds can run at once; they write
disjoint fields:

```bash
nohup bash tools/delivery/run-jobs.sh $J/tags-en 20 > $J/tags-en.out 2>&1 &
nohup bash tools/delivery/run-jobs.sh ../tr-jobs/queue-d012.txt 36 > $W/tr.out 2>&1 &
node tools/delivery/jobs.mjs left --jobs $J/tags-en     # shards still without a valid output
node tools/delivery/jobs.mjs merge tags-en --jobs $J/tags-en --dry-run   # then without --dry-run
```

Start translations (B) first: they take longest and depend only on the imported text. Run
A1→A4 one after the other alongside them, and C1/C2 too; C1 renders in a browser, so start
it early. After each merge, commit (`feat(templates): styles and looks…`, `…tags…`, `…lexicon…`,
`templates: translations of Dot's deliveries … in en, fr, zh, es, ja and ko`, `fix(templates):
roles found in the render review…`), then rebuild the catalogue (`node scripts/build-index.mjs`)
and commit it.

**Translations after the Sol run** (the d011 and backlog flow, `tr-jobs/`):

1. `merge tr` applies every shard (`translations.mjs apply`, logs in `tr-jobs/checks/`).
2. `jobs.mjs check-tr --jobs …/queue-d012.txt` runs the size check `--fix-sizes` per
   language and for zh-TW with zh's ids, two at a time, and writes
   `checks/d012-summary.txt` ending in `CHECK DONE`.
3. Items that the checks reject or that do not fit at 70 % go back to Sol. Adapt
   `bl-tools.mjs fixitems/fixback` and `shortitems/shortback` to the new queue, then run
   `apply` and `check` again for the changed templates. This round is manual.
4. `node tools/zh-tw.mjs`, then `node scripts/build-index.mjs`.

**On failure.** A shard that keeps failing after the two retries is listed by `left`. Read
its log in `<jobs>/logs/`, fix the input or cut the shard smaller (`--size`), and run
`run-jobs.sh` again. Shards that are already done are skipped. `merge` writes nothing for a
shard whose output fails a check and says why.

## 3. Finish

1. `node tools/import-delivery.mjs --work $W --from restyle` refreshes the old-standard
   lists after the deco review and runs the size check and the library step again.
2. `bun run validate`, `node scripts/build-index.mjs`, the template tests
   (`bunx vitest run --testTimeout 120000` in `packages/templates`), and
   `bun run check:english-comments`.
3. Update TODO.md with a line in the style of the earlier imports: counts by category,
   collisions, partly restylable templates, and what is left. Then merge into `next` and
   fast-forward `main`.

## Page deliveries: pages added to existing templates

Dot's SP1 package (2026-11-27: an `article` and an `archive` page for each of 80 websites;
template-semantics.md, Curated article and list pages) and its follow-up SP1b (2026-11-28: the
websites SP1 skipped, with the navigation lifted out of the first hero) are not delta
deliveries: a zip holds
`delivery/templates/<id>.json` (the template as Dot was sent it, plus two pages),
`delivery/translations/<lang>/<id>.json` (`texts`, `alt`, `post` of the new pages),
renders, change notes, `REPORT.md` and `SHA256SUMS`. The stored templates have changed since
the package was made (page roles, band labels, alt text), so the delivery is checked against
the package's own `templates/` folder (the base) and only the two pages are taken over.

```bash
node tools/import-pages.mjs <folder holding delivery/> --base <the package's templates/> [--write] [--ids a,b]
```

Without `--write` it only checks: `SHA256SUMS` (its paths are relative to the folder holding
`delivery/`, or to the delivery folder itself as in SP1b's extra zip, which has no `delivery/`
folder: put a copy of its files under `<dir>/delivery/`); that each delivered template is its base plus
two pages with the roles `article` and `archive` and nothing else (no other field, no changed
page, no new colour); that each new page's `nav` and `footer` bands are the base home page's
(then they become the stored home page's bands again, no link active, at the `y` the new page
puts them; a band that is nested on the home page, the navigation inside the first hero, may be
lifted out: it keeps its own box and layout and may have shapes of its own as a ground, its other
children must be the home page's, and they become the stored ones again); that every text with language has its translation in every language the template
has. With `--write` it appends the pages and merges the translations with the existing code:
a stale job through `translations.mjs apply` (fonts chosen, source hashes recorded, every
other text kept). A text the new page copies from the home page is translated as the home
page's is. Alt texts are written as `<page>/<element>#alt` in `texts` and `source` (Translations,
Storage) and `post` as `{ "<page id>": { author, category, tags, excerpt } }` before `source`.

Then, as for any new website pages: `bun tools/store-schemes.ts <ids>` (both colour schemes
and the colour map), `node tools/settle-geometry.mjs <ids> --write` (the layout engine's
geometry; Dot cannot run it and is off by up to 150 px), `node tools/translations.mjs check
<ids> --lang <l> --fix-sizes` for each language, `node scripts/validate.mjs <ids>` (no
`semantics` note on a new page, no `unknown field` for a field the reader refuses, as a
picture's `filters` copied onto the group around it; a `text-overlaps-previous` warning on a copied header whose
pulled-up text pair the home page has recorded in `scripts/text-gaps-measured.json` per page:
`node tools/no-negative-text-gap.mjs <id> --write` records it for the new pages),
`node scripts/build-index.mjs`, and a render of both pages at 1440 and 390 px by eye (scroll
through the page before the screenshot: content revealed on scroll is hidden until then; and
dispatch `gladoffice-present-shown` on `window` first: the harness's `__exportHtml` page is the
one Present shows, so it keeps the first view's entrances, the header brand among them, hidden
until that signal).
Cut-out pictures (a transparent background) are drawn to cover their frame: a frame of another
shape than the subject cuts it, which Dot's own renders show too; the measure (share of the
subject's opaque box outside the frame, more than 10 % is a cut) is the package's
`bin/cutouts.mjs`.

## Critical path for 1,400 templates

The mechanical import plus its commit takes about 15 min. Translations take about 2 h 30 min
(1 h 30 min Sol, 25 min checks, 30 min fixes). Everything else (tags, lexicon, reviews,
about 45 min) runs alongside them. With the final checks, the total is about 3 h from
download to merge.
