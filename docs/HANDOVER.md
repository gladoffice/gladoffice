<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice re-shell: handover (2026-10-11)

Read this file, `AGENTS.md`, `docs/spec/README.md`, then the latest entries in
`TODO.md`. Claude took over the remaining Codex/Dot work on 2026-10-10; its brief is
`handoff/dot/CLAUDE-CONTINUE.zh.md`. The cloud
plan `handoff/dot/PLAN-20261010.md` and older status
sections are historical evidence, not instructions to restore retired work.

The `handoff/` directory (Codex/Dot prompts, reports and raw evidence) was removed
from the tree on 2026-10-11. Every `handoff/...` path below still resolves in the
tag `archive/handoff`: `git show archive/handoff:handoff/dot/PLAN-20261010.md`.

## 1. Where things stand

### Local return-package audit (2026-10-10)

The final cumulative archive was restored locally and imported on
`codex/6b-dot-import`, with all 51 branch trees and five working/index trees
verified. The restored product tree is `51e62654faa93ac9f9faa196a81b159ba28e52cb`.
Local reruns pass ai-web 495/495, docs-core 464/464, the three-file Docs
format/mount slice 21/21, PDF 1,580/1,580 and desktop Node checker tests 57/57.
Whole-repository typechecking, English and theme-color checks also pass locally.
Local lint exits 0 with zero errors and ten existing warnings.
These are not browser or installed-package acceptance. Latest local `next`
(`d036cf5d`) was then integrated by Claude on `claude/dot-integration` with a
three-way patch from the verified frozen input `next` (`20945267`); snapshot
recovery does not retain all cloud merge ancestry, so an ordinary merge was not
used. The 25 conflicts (six code/ledger files, 19 translated READMEs whose `next`
side only realigned tables) were resolved by hand. See the
local audit (`handoff/dot/LOCAL-IMPORT-AUDIT.zh.md`) for the import evidence and
`TODO.md` for the integrated checks.
The following cloud records keep their original source scope.

As of 11:56 UTC, this update records product source through **`242cfb3d`**,
including the verified 11:37 web build, all 32 bounded phone cases and the matching
11:54 Linux package, on
**`codex/cloud-integration-pending-6b`**. It is a provisional integration branch,
not an accepted merge to `next`. Source, unit evidence, production artifacts and
installed-platform acceptance are different records; none implies the others.
Nothing here authorizes a push, deployment, publication, real-provider call or
signing. Cloud commit IDs below are provenance, not prerequisites for restoration:
cumulative deltas preserve exact trees, but not all new cloud ancestry.

### Current implementation and acceptance

| Phase  | Scope                                                | Current status                                                                                                                                                         |
| ------ | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–2    | Electron/cloud retirement, Svelte shell, Code & Text | Done                                                                                                                                                                   |
| 3      | gladoffice-pdf and PDF parity additions                  | Done: all 28 parity items accepted in the browser on the production build; four AI workflows pass with a mocked provider; undo across saves is an owner decision (4.3) |
| 4–5    | Design and Web & App                                 | Done, including the Design AgentSurface                                                                                                                                |
| 6a     | Framework-free Docs core                             | Done                                                                                                                                                                   |
| 6b     | Native Svelte Docs                                   | Done: three-engine Docs milestone green on the final tree (2026-10-11); the React AI panel is retired                                                                  |
| 7      | Sheets Svelte chrome                                 | Done; some floating panels stay React; mixed source/output undo implemented (4.7)                                                                                      |
| 8a/8b+ | Rich text and Slides                                 | P1 done, P2 mostly done; see `docs/spec/parity/slides-replacement.md`                                                                                                  |
| 9a     | Node CLI and MCP                                     | Done; publication is an owner decision                                                                                                                                 |
| 9b     | Shared BYOK runtime/panel/adapters                   | Wired: the shell AI dock serves every editor, with attachments (Office/PDF/OCR), presets and undo; real provider keys unrun                                            |
| 10     | Exports, Tauri, PWA, CI, cleanup                     | Every editor exports through the shell; Docs paginated PDF and page images; LibreOffice converter wired. Desktop on hold (owner); deb not rebuilt; CI unrun            |

### Final verification (2026-10-11)

On `claude/dot-integration` `52d3d3805` (contains `next` `f3252001f`), merged into
`next` afterwards:

- `npm install`, `typecheck:all`, lint (0 errors, 10 existing React-hook warnings),
  English-comment and theme checks pass.
- Every package's unit tests pass with no failure: Docs 4,603, Sheets 3,300,
  Slides 1,197, PDF 1,585, templates 6,836, docx-engine 1,662, pptx-engine 1,200,
  artboard 457, web 89 + 532 + 5 + 256, and the rest.
- `build:web` and `check-web-build`: 65.9 KiB Brotli initial JavaScript (budget
  150 KiB), every editor lazy.
- E2E on the production build at port 4174: Chromium full suite 575 passed
  (including PWA offline, `offline.spec.ts`), 10 skipped; Firefox Docs milestone (`docs-*`, i18n, layout, narrow) 292 passed,
  9 skipped; WebKit Docs milestone 291 passed, 10 skipped. Skips are the converter
  specs (the plain build has no converter) and, on WebKit, the native clipboard
  test (WebKit on Linux cannot carry HTML on the clipboard). The converter specs
  (`convert.spec.ts`, `docs-converter.spec.ts`) pass 10/10 in each of the three
  engines on a build made with `GLADOFFICE_CONVERT_DIR`.
- Desktop: node script tests 57/57 and cargo tests 19/19; the deb was not rebuilt.

Owner-only items: real AI provider keys (CORS), signing, the GitHub repository and
CI, publishing, converter hosting with COOP/COEP headers and the About-page wording
of the LibreOffice source link, the PDF undo-across-save decision, manual Safari
(macOS/iOS) checks and a deb install test. Known limits: Save As to another format
drops undo history and the AI conversation; the PDF font picker takes about 1 s to
open on first use.

### Evidence that can actually be claimed

- **Latest completed aggregate source checks:** `03326c850fa727c1a1f33741d4fae00234dc75bf`
  passes complete ai-web **495/495 in 31 files** (5.70 seconds), docs-core
  **464/464 in seven files** (3.84 seconds), whole-repository types (173.73
  seconds, exit 0), and lint (51.82 seconds, exit 0, zero errors / ten retained
  warnings). AI receipt (`handoff/dot/evidence/integrated-ai-web-1047.json`),
  Docs core (`handoff/dot/evidence/integrated-docs-core-1047.json`),
  types (`handoff/dot/evidence/integrated-types-1047.json`),
  lint (`handoff/dot/evidence/integrated-lint-1047.json`).
  The first whole-repository typecheck at `ee39a938` failed with exit 2 after
  116.02 seconds: Sheets' `exactOptionalPropertyTypes` exposed an explicitly
  undefined optional attachment capture. Its serial lint stage did not run.
  `03326c85` fixes construction by omitting the absent property without relaxing
  the contract; the full retry above passes. The failed attempt (`handoff/dot/evidence/integrated-types-1043.log`)
  remains retained. These source passes do not establish production panel
  mounting, paid-provider behavior or a full all-workspace unit-suite pass.
  They precede the final phone/locale repairs in `242cfb3d`; affected source
  checks and the newer production evidence below have separate scope. The 11:56
  aggregate retry at `a0a57c5f` passed: AI 495/495, Docs-core 464/464, whole
  typecheck 169.37 seconds and lint 50.41 seconds (zero errors, ten retained
  warnings). Terminal receipts are `handoff/dot/evidence/integrated-*-1156.*`.
- **Incremental BYOK streaming:** repaired source `d2914d6f` passes author
  **363/363** and independent **43/43**, with package types/lint green. The four
  direct protocol modes support SSE, terminal-gated tools, bounded framing and
  cancellation. Failure regressions use actual AgentSession mutation checks.
  See the report (`handoff/dot/byok-streaming-status.md`) and
  independent review (`handoff/dot/streaming-independent-review.md`).
- **Local text attachments:** repaired source `6ab932e2` passes author **113/113**,
  independent **39/39**, combined **152/152 in ten files**, types and focused lint.
  Canceled unabortable reads retain resource charges until native settlement.
  The production picker/dock and rich Office/PDF extraction are not connected.
  See the report (`handoff/dot/attachment-reader-status.md`) and
  independent review (`handoff/dot/attachment-independent-review.md`).
- **Docs writer:** `3563be09`, integrated through `bb9619a6`, passes docs-core
  **464/464**, affected Docs **64/64**, types and lint. Its 37 new cases cover the
  controller, real canonical editor and guarded surface. Production writer
  injection and visible partial-draft UI remain missing. See
  the report (`handoff/dot/docs-writer-status.md`).
- **PDF:** latest completed full suite is **1,577/1,577 in 194 files**, exit 0,
  190.58 seconds, at `deb8e8d`. Native-canvas environment warnings remain visible.
  This is earlier-source evidence, not a rerun on the latest integrated join.
  Source/command receipt (`handoff/dot/evidence/pdf-full-0930.json`).
- **Sheets:** root `573eda8` passes **169/169 shared-agent tests in 18 files**,
  exit 0, 40.15 seconds. Independent number-format review passes **15/15 new**
  and **56/56 combined affected** cases; rename-cycle review passes **14/14**.
  These bounded source-only passes do not implement strong mixed source/output
  atomicity. Root receipt (`handoff/dot/evidence/root-final-sheets-0942.json`),
  property review (`handoff/dot/sheets-property-review.md`),
  number-format review (`handoff/dot/sheets-numfmt-independent-review.md`).
- **Latest completed web artifact:** source `242cfb3d2baa6190a3388ee86ccbab798e6e5fe9`,
  version **`568a3af3742f7204`**, 7,921 files / 462,432,365 bytes; initial Brotli
  JavaScript **60,169 bytes**, unchanged build-graph/budget checks passing. The
  build exits 0 in **254.454 seconds**. Complete manifest SHA-256:
  `6565668c18c7786d758bb2ba8c36a96e4b02e21017160f615768829f2bba034b`.
  This 11:37 artifact is reused by the current native package below. Production
  shell/AI wiring remains incomplete; a successful build does not establish it.
  Artifact receipt (`handoff/dot/evidence/production-build-1137-receipt.json`),
  build metrics (`handoff/dot/evidence/production-build-1137-metrics.json`),
  build checker (`handoff/dot/evidence/production-build-1137-check.log`).
- **Bounded phone acceptance: 32/32 passes**, no failures, skips or unrun cases,
  on `242cfb3d` / `568a3af3742f7204`. Four serial Firefox phases pass **five
  English390 + five English320 + 20 German/Arabic at both widths + two Properties
  touchscreen cases**. All 7,921 file hashes are unchanged before/after every
  phase. The 30 mouse/keyboard flows retain containment, hit-target, dismissal,
  unchanged-byte and edited-content save assertions. Both touch cases use actual
  browser touchscreen input and observe `pointerType=touch`; they preserve
  panel bounds, focus, sidebar preferences, desktop restoration and saved bytes.
  This closes the agreed bounded phone matrix, not all dialogs, 21 languages,
  three engines, physical devices, mobile IME, touch dragging or AI acceptance.
  Exact accepted report (`handoff/dot/mobile-production-1137-accepted.md`).
  Prior locale failures and source repairs remain in the dated mobile reports;
  final custom-tab field coverage is included, without weakening assertions.
- **Non-mobile production PDF:** on older `14c4168` / `fce06ce10adc39a8`, both
  Firefox and WebKit have passing observations of all **39 distinct cases**.
  Each original full run was **38 passed / one failed**; documented coordinate
  and observer-timing harness repairs then pass isolated replays and **3/3**
  margin cases per engine. This is not two clean final-source aggregate runs.
  Exact report (`handoff/dot/pdf-production-final-status.md`).
- **Earlier production Docs:** `59436b8` / `c21dbe86bec16676` passes Firefox
  **195/195**, including 87 Docs language/layout cases. Original WebKit scope
  was **191 passed / four failed of 195**. On `de1f274` / `da19150df481d127`,
  affected Firefox **23/23** and WebKit **22/22** pass. These historical scopes
  do not cover later agent, export or phone changes.
  Exact report (`handoff/dot/production-docs-browser-status.md`).
- **Native source:** atomic-save tests pass **14/14**, routing **4/4**, plus 20
  additional 64-save concurrency runs. Desktop Node checks pass **57/57**; the
  root also included native-notices tests in the explicit CI list and reran
  **57/57**. Separately, the current `242cfb3d` real deb passes **15/15**
  extraction checks; it is not installed or executed. See section 4.10 and the
  actual package receipt (`handoff/dot/evidence/native-final-1154-completion.json`).
  Save report (`handoff/dot/native-save-status.md`),
  notices report (`handoff/dot/native-notices-status.md`),
  CI integration log (`handoff/dot/evidence/native-ci-1041-green.log`).
- **Historical aggregate checks:** at `573eda8`, whole types exit 0 in 170.12
  seconds; lint exits 0 in 49.80 seconds with zero errors and ten retained
  warnings. Later source requires the current join's results rather than
  relabeling these logs. Types (`handoff/dot/evidence/root-final-types-0942.json`),
  lint (`handoff/dot/evidence/root-final-lint-0942.json`).

### Recovery checkpoint, not a final delivery

The latest confirmed checkpoint at this update is
`gladoffice-backup-20261010T113500Z.zip`, Library
`libfile_cce62846a25881919354ffc1e8e8edd7`, **20,437,641 bytes**, SHA-256
`a8b4722343f28d8ae706f27ff1479633a8acac6076d7c92c4ceeba4b4db95274`.
It captures **51 branches / five worktrees**, with CRC, payload, immutable base
and STATUS checks passing. It is a regular checkpoint, not a fresh restore.
Validation (`handoff/dot/evidence/backup-113500-validation.json`),
Library confirmation (`handoff/dot/evidence/backup-113500-library-receipt.json`).

The latest independent fresh restore remains **11:05**: all **51 committed branch
trees / five index and working trees / 63,129 physical file entries**, including
both dirty trees, match. File bytes/modes, exact STATUS and Git connectivity pass;
new cloud ancestry was not required. Fresh-restore receipt (`handoff/dot/evidence/backup-110500-fresh-restore.json`).
Neither older checkpoint contains all later final evidence. The final cumulative
archive must include this update and final checks, pass its own fresh restoration,
and have a confirmed Library receipt before delivery is called complete.

### Historical takeover baseline, not current acceptance

The 2026-10-09 takeover recorded Chromium/Firefox/WebKit 80/80 each, Docs 3,205,
Sheets 2,992 plus 220 Rust, artboard 253, CLI 424 and docs-core 7 tests, with a
42.3 KiB initial Brotli bundle. The later pre-transfer Docs snapshot `a7a1d087`
recorded Chromium 362/362, including 87 Docs layout cases, and a 45.2 KiB bundle.
These results predate the spelling repair and substantial cloud integration.
They must not be presented as passes for the returned source or final artifact.

## 2. Decisions you must keep (from the owner)

They are recorded in full in `docs/spec/README.md` → "Decided by the user". In short:

- **Engines.** GenOffice's format engines stay untouched (`docx-engine`, `pptx-*`,
  `xlsx-*`, `pdf2docx`, `html2docx`, `file-parse`, `font-metrics`, `zip-gate`), so
  upstream fixes can still be cherry-picked.
- **Editors.** The shell and every editor UI are Svelte 5 (runes). React remains only
  inside island editors until they are rewritten.
- **PDF** is gladoffice-pdf. **Design** and **Web & App** are artboard. **Slides** is a
  new editor on the artboard canvas; it replaced GenOffice Slides entirely (2026-10-10),
  whose temporary "compatibility mode" was deleted on 2026-10-11. **Code & Text** is CodeMirror 6. svg-editor is not merged.
- **Feature parity with Microsoft Office** (2026-10-10): keep every feature, list what
  is not built yet as to-do, and drop only what is impossible or truly pointless, with
  the reason. What may be trimmed is verification overhead (no per-feature behaviour
  test requirement, full three-engine and 21-language runs only at milestones), never
  features. See the feature-standard section of `TODO.md`.
- **File formats at Office and LibreOffice parity** (2026-10-10): see
  `docs/spec/architecture.md` → File formats and §4.11 below.
- **Theme:** two states; the first visit follows the system.
- **Language:** 21 UI languages, live switch with no reload, and the menu opens on
  hover or tap. Template text stays in English, French and Chinese.
- **Network policy.** Fonts, OCR data and templates are self-hosted. AI is explicit
  BYOK. See `SECURITY.md` for the actual network boundaries, including optional PDF
  timestamping; do not turn the policy into an unsupported security guarantee.
- **AI:** in-app BYOK agent panel per editor, plus CLI and MCP for outside agents.
- **Packaging:** web/PWA on Cloudflare Pages (gladoffice.org), plus Tauri desktop builds as
  nsis, dmg and deb. No AppImage, no rpm.
- **Process:** spec-driven, test-driven, KISS, delete dead code promptly. Commit
  freely, never push.
- **Translation model:** translations are written by a delegated model: on Codex use
  **Sol 6.1 at high effort**, on Claude Code use Sonnet 5.5 at high effort. Give it the
  English source, `docs/spec/i18n.md` and the placeholder rule, then check keys and
  placeholders mechanically.

## 3. Environment and reproducible checks

The original owner's `~/...` paths and installed libraries describe a
different machine. The cloud checkout is under `gladoffice-cloud-20261010/gladoffice`,
with sibling `gladoffice-workers` and evidence directories. Use the actual restored
path. This run used Node 24.19.0 and npm workspaces; the supported setup is now
Node >=22.12, Bun >=1.4 (the package manager since 2026-10-11), Python >=3.12, Rust stable, the wasm32 target and
wasm-bindgen-cli 0.2.114.

- The coordinator owns dependency preparation, generated WASM/fixtures and the
  single heavy build/browser/native slot. Workers must not independently install
  dependencies or launch parallel full builds/matrices.
- Fresh inputs: `bun install --frozen-lockfile --ignore-scripts`, `bun run build:wasm`,
  `bun run fixtures`, and `bun run --filter @gladoffice/sheets fixtures`. A successful
  worktree using shared dependencies does not prove an isolated install works.
- Standard build: `bun run build:web`, then `node tools/check-web-build.mjs`.
  The opt-in supported low-memory profile is
  `GLADOFFICE_BUILD_LOW_MEMORY=1 GLADOFFICE_BUILD_HEAP_MB=4608 bun run build:web`.
  Default heap remains 8,192 MiB. Wait for the complete GladOffice compression/report
  and process exit; the earlier Vite timing message is not build completion.
  See build profile evidence (`handoff/dot/build-profile-status.md`).
- Production preview uses **4174**, never the owner's 4173. Use one browser at a
  time, `--workers=1`, `--max-failures=3`, and the existing assertions/timeouts.
  On this cloud host, preview and browser may need the same process namespace;
  tracked launchers record that setup. Use writable HOME/XDG/TMPDIR locations.
- Chromium currently has a verified process-singleton AF_UNIX socket `EPERM`
  launch block, including a supported elevated retry. An earlier official
  download returned a 195-byte `SiteUnavailable` response. Neither is a product
  pass, and no security bypass is authorized.
- Firefox and user-local WebKit were subsequently made usable. The early note
  that all WebKit libraries are unavailable is superseded. Native WebKit/WPE rich
  clipboard formatting still fails in an app-free control before GladOffice parses
  the paste; supported local WebKit clipboard acceptance remains required.
- Native Tauri build dependencies were assembled user-locally; this does not
  establish a supported GUI/display or another distro's ABI compatibility.
  The exact build environment and portable Ubuntu setup are in
  the Linux report (`handoff/dot/linux-package-status.md`).
- Keep raw failure logs. A failed unit case that passes alone under reduced load
  should retain both results; resource pressure is not permission to erase a bug.
  Stop a known server PID by port, never with `pkill -f`.

## 4. Remaining work, phase by phase

### 4.0 Next integration gates

Gates 1–3 of the former list (aggregate checks, phone matrix, latest-source
Chromium and three-engine Docs milestone) are met by the final verification in
section 1. Still open:

1. Rebuild the deb on the integrated tree and test installation, GUI and file
   associations (desktop is on hold by owner decision).
2. macOS/Windows and Safari need CI or manual runs; nothing has been pushed.
3. Before every merge into `next`, run the recipe in 5.0.

### 4.3 PDF: accepted on the production build

Reading/spreads/navigation, generated headings, note margins, image tools,
visual signature completion, form navigation/required validation, XFA warnings,
page tools and removable decoration groups are integrated, and all 28 parity
items were accepted in the browser on the production build (2026-10-11;
`e2e/web/pdf-acceptance-*.spec.ts`, matrix in `docs/spec/pdf-parity-plan.md`
"Acceptance (2026-10-11)"). The four AI workflows pass with a mocked provider
(`pdf-acceptance-ai.spec.ts`). Implementation detail and saved-byte evidence are
retained in `docs/spec/pdf-*.md` and the PDF reports in `handoff/dot/`.

Owner decision: text/image edit undo history is lost after a save, because saving
rebuilds the document. Whether undo should survive a save is recorded in `TODO.md`.

- Preserve the two mutation authorities: document/byte operations for page,
  form, annotation and decoration changes; editor-session commands for selected
  text/images. Do not add a parallel history or pending-overlay store.
- Selective delete/insert/duplicate, redaction, geometry and decoration inverses
  preserve later unrelated edits under their documented preconditions. Protected
  signed/encrypted sources, unsafe graphs, bounded-resource limits and overlapping
  text geometry fail closed. A visual signature is not a cryptographic signature.
- Mixed PDF source/output undo has source reservations and exact-replay tests,
  including actual native models and MessageChannel integration. That does not
  establish mounted production multi-frame behavior or other editors' atomicity.
- Page operations, save/reopen and per-tool/whole-run undo are covered by the
  acceptance specs above. Reports: adapter status (`handoff/dot/pdf-ai-status.md`),
  independent review (`handoff/dot/pdf-inverse-review.md`), and
  output transaction status (`handoff/dot/output-transaction-status.md`).
- All 32 bounded English/German/Arabic phone and Properties touch cases pass on
  the final artifact in section 1. Physical-device, broader gestures, all-dialog,
  all-language and cross-engine coverage remain separate.
- Optional follow-ups remain: scanned PDF→Office pages currently stay images;
  connect the already-bundled OCR engine as an option. Deduplicate the two Noto
  CJK asset copies only with preserved runtime paths and licenses.

### 4.4 Design (`packages/artboard`, island via `packages/artboard/src/island.ts`)

- [ ] **File menu.** Add the shared Svelte File menu (`packages/ui/src/FileMenu.svelte`)
      to the artboard top bar: Open, Save, Save As, then its exports. Use
      `context.request('save' | 'save-as' | 'open')`, which the island runtime forwards.
      Today only Ctrl/⌘S saves.
  - Test: `new document of each kind opens an editor with a File menu` must include
    design (`e2e/web/file-menu.spec.ts`).
- [ ] **Exports.** PNG, JPG, PDF, SVG and HTML still use direct browser downloads. Route
      them through the shell. Either add an `export` command to the protocol, or save via
      `platform.files.save` with the export bytes; `docs/spec/editors.md` Design says what is
      expected.
- [ ] **AI** (hidden until a provider is configured; see `docs/spec/ai.md` and 4.9):
  - "Describe a design": the provider returns schema-valid `.gladoffice` JSON, validated with
    `packages/templates/scripts/validate-core.mjs` `validateDocument`.
  - "Restyle" and "Fill content" as agent ops.
  - Test with a mocked provider: `AI design generation produces a schema-valid document`.
- [ ] Spec items still missing:
  - Category filters on the Home template strip.
  - zh-TW template text falls back to English (templates exist only in EN/FR/ZH-Hans).
    Acceptable; document it.
  - Shortcut labels in the artboard use Ctrl only. Use `platformShortcuts` from
    `@gladoffice/i18n`.
- [x] CLI rich text: `setText` and `fillFields` use the artboard's `setPlainText` /
      `replaceText`; `design read` exposes `paragraphs`. The typed `setRichText` op
      synchronizes canonical runs and their plain-text mirror. The guide, MCP schema,
      README and bundled agent skill describe the same behavior. Six regression tests
      cover reading, both replacement paths, field filling and atomic validation.

### 4.5 Web & App design (done, Claude)

- Home card, website and app canvases, HTML zip export, "Generate semantic code" with a
  mocked provider in E2E. See `docs/spec/editors.md` → "Web & App design".

### 4.6b Docs: native Svelte, milestone done

The active route is `apps/docs/src/web/index.ts` → `mount.ts` →
`BrowserDocs.svelte` → `Docs.svelte`, with the framework-free controller and
`packages/docs-core`. Native ribbons, contextual tools, dialogs, menus and file
lifecycle are integrated. Preserve normal-click/keyboard selection, focus guards,
Ctrl/Cmd+K prevention, `openNew`, `saved(file)`, live locale/theme and cancellation.

The three-engine milestone is green on the final tree (section 1). Repairs found on
the way: the first click in Firefox selects before focus is restored
(`press-selection.ts`); font and size boxes return focus to the document at once
(`focusDocumentNow` in `ribbon-focus.ts`, which fixed WebKit formatting); recovery
saves keep edits; narrow widths no longer overflow. The React AI panel is retired
for the shell dock (`docs/spec/docs-legacy-ai-boundary.md`). On WebKit for Linux
the native clipboard test is skipped, since that clipboard cannot carry HTML.
See also the Docs browser report (`handoff/dot/production-docs-browser-status.md`).

Docs format entry points and export lifecycle repairs are already implemented,
not a new task to recreate; remaining contracts are in sections 4.10 and 4.11.

### 4.7 Sheets: shared agent with source and mixed source/output undo

Sheets Svelte chrome remains around the React/Univer controller. Find & Replace,
watch/slicer/timeline panels, chart panes and grid overlays still include React;
retirement follows working replacements and ownership. Formats/printing/styles
belong to Claude.

Shared source-only agent operations and held inverse authority are implemented.
Independent review exposed a valid three-step rename cycle that restored names
but corrupted imported and manual formulas; the repaired native rename ordering
uses collision-free intermediate names and preserves stable sheet identity.
The independent 14/14 rename result, 15/15 new number-format cases and earlier
root 169/169 aggregate are bounded evidence. Number-format selective inverses
use exact native/journal acknowledgement guards; larger ranges remain tail-only.
Other structural, layout, border and rich-fill families have controller/format-
owner dependencies rather than an implied complete selective-undo guarantee.

**Mixed source/output whole-run undo is implemented** (2026-10-10, `claude/sheets-mixed-undo`)
as a saga with verified compensation on the live workbook, using the canonical
strong host reservation; see [`docs/spec/sheets-agent.md`](spec/sheets-agent.md).
Each undo ends as `undone`, a verified clean failure, or `indeterminate` with all
locks retained for reconciliation. The shared Sheets agent gained a
`create_document` tool (an unsaved CSV copy of one worksheet). Since
`claude/output-reservations` Sheets, Code & Text, Docs and PDF implement
`reserveAgentOutput`, so mixed undo also succeeds after the CSV output tab was
opened (and refuses with a conflict if the user edited it). Limits: tail-only families (rows/columns, sheet add/delete, borders, rich
fills, bulk ranges) are refused for mixed undo; it is not an engine rollback.

### 4.8b+ New Slides (Claude; replaces GenOffice Slides)

- **Done:** every P1 row of `docs/spec/parity/slides-replacement.md` and most P2 rows
  (2026-10-10): saving onto the original pptx (untouched parts byte-identical), editable
  tables and charts, video and audio, layouts and placeholders, the Slide Sorter, slide
  copy and paste across windows, print and Ctrl/⌘+P, Format Background, paragraph
  controls, emphasis and exit effects with Add Animation, slide show tools (pen, laser,
  black screen) and presenter view, PowerPoint-order context menus, SmartArt and OLE
  through their stored drawings, and chartex charts drawn as pictures. Specs:
  `docs/spec/editors.md` (one section each), `docs/spec/pptx-mapping.md`. The corpus
  sweep (`CORPUS_DIRS`, 23 decks, 776 slides) imports and saves with no error, and since
  2026-10-10 no deck needs compatibility mode (general combo charts, vertical text,
  columns, motion paths and unmodelled presets as their nearest effect).
- **To do:** the parity file (139 rows: 64 done, 21 partial, 54 todo; P1 0, P2 4, P3
  71; nothing dropped). P2 left: Slide Master view (150), master inheritance (243), the
  last context-menu items (229); Export as PDF stays pictures until a text-capable PDF
  writer shared with Sheets lands (36, reason in the spec). Then P3. Compatibility mode
  (`apps/slides`) was deleted on 2026-10-11 with the owner's agreement: the corpus sweep
  (23 decks, 776 slides) sent no deck to it.

### 4.9b Shared AI: wired into every editor

Implemented pieces include the canonical `AgentSurface`/RPC contracts in
`packages/platform`, `AgentLoop`, BYOK vault/transport/session, the Svelte panel,
selection queues/presets, browser-safe catalogs and adapters for Docs, Sheets, PDF,
Code & Text, Design and Slides. The production shell dock is mounted with
tab sessions, trusted attachments, the Docs writer/queue/track ports and one-click
Docs/Sheets presets; the Docs and Sheets React panels are retired. Mixed
source/output undo is in place (4.7). Browser coverage with a mocked provider:
`e2e/web/agent-*.spec.ts`, `ai-visibility.spec.ts`, `pdf-acceptance-ai.spec.ts`.

Still open: real Anthropic/OpenAI/Gemini/custom-endpoint CORS needs owner-supplied
keys and is unrun. Other editor output participants need their own mutation
authority before they join mixed undo.

The direct transport now supports incremental SSE for OpenAI/custom, Anthropic
and Gemini. Tool calls are withheld until successful terminal validation; split
key echoes and canceled/failed streams are guarded. Legacy `complete()` and
JSON-only endpoints remain buffered compatibility paths. Real paid-provider/CORS
behavior remains unrun.

The trusted local text reader uses a Send-time allowlist, UTF-8 or BOM-marked
UTF-16, 2 MiB/file, 16 MiB/32 retained files and 24,000 characters/page. Stop ends
authority immediately, while unresolved native reads remain charged until
settlement. Office and PDF files are read in a worker, and images through opt-in OCR
(`docs/spec/ai-local-attachments.md`); arbitrary paths are not read. The Docs
writer offers bounded progress, one empty retry, partial Keep/Discard and terminal
cancellation, and is injected into the production dock.

Keys remain in memory unless explicitly remembered unencrypted in IndexedDB.
AI does not initiate file saves. See [`SECURITY.md`](../SECURITY.md) for boundaries.

### 4.10 Exports, desktop, PWA and CI

**Exports.** Active Docs HTML/image and PDF byte exports use
`EditorContext.exportFile` / `platform.files.export`, with disposal/generation
and cancellation guards. The common runtime now retires pending export callbacks
per mount. Exports do not create source-save receipts or recent-file entries;
late cancellation cannot retract an already-dispatched external write. See the
Docs audit (`handoff/dot/docs-export-lifecycle-audit.md`) and
PDF audit (`handoff/dot/pdf-export-audit.md`).

**Docs automatic PDF/page-image export is missing implementation (DOCS-307/309).**
`apps/docs/src/web/mount.ts` still supplies failure stubs for automatic PDF,
PDF-buffer and mixed-paper export, page-image destination selection and image
writing. `apps/docs/src/renderer/file-actions.ts` needs live paginated PDF bytes;
its existing PNG path then renders those bytes through PDF.js at 192 dpi.
`window.print()` is only the browser/system print route, not a byte-export
implementation. Existing print tests stub that call and do not prove PDF output.

Required next work is a local PDF-byte renderer or native bridge/backend that
preserves mixed page sizes, selectable text and fonts, followed by Docs lifecycle
consumer integration, cancellation and output-byte/save-reopen tests. The current
Tauri commands provide launch/read/write only. Raster HTML-to-PDF and artboard
JPEG-PDF output are not faithful substitutes. Claude's doc/odt/rtf converter
contract does not promise this PDF backend; ownership of that backend must be
assigned explicitly rather than attributing it to the converter lane.

Actual native picker cancellation, saved output and the PDF editor's mixed-page
print geometry also remain acceptance gates. Sheets printing/exports and new
Slides exports require Claude's implementation and contract review, not edits to
their owned code in this lane.

**Current real deb, source `242cfb3d`.** The unsigned amd64
`GladOffice_0.1.0_amd64.deb` is **338,584,362 bytes**, SHA-256
`1327f48aa2ef393a85cf305ce6f746703f33cf80d18fe25bd4476e6bb90d0286`,
and uses the same verified frontend **`568a3af3742f7204`** accepted by all 32 phone
cases. Native compilation passes in **66.899 seconds**, bundling in **10.309
seconds**, and the actual deb inspector exits 0 with **15/15 checks**. Its report
explicitly says `installed: false, executed: false`.

The inspector verifies `.gladoffice` shared-MIME XML, launcher/associations/ELF, all
**13 separately inspectable web legal files** and **two native notice/inventory
files** byte-for-byte against current build inputs. The package includes the
atomic-save repair: exclusive per-invocation sibling creation and owned cleanup
preserve unrelated sibling/symlink content. Exact tracked current evidence:
completion (`handoff/dot/evidence/native-final-1154-completion.json`),
compile log (`handoff/dot/evidence/native-final-1154-command-0.log`),
bundle log (`handoff/dot/evidence/native-final-1154-command-1.log`),
actual inspector report (`handoff/dot/evidence/native-final-1154-verify.log`).
Compilation and extraction are not installed GUI or full Cargo test-suite
acceptance.

Earlier source `16ed89d8` had a concurrent native attempt exit **101** after
**73.811 seconds**, with rustc SIGKILL. OOM was not established. Its separate quiet
retry passed before the final package above; both earlier records remain:
failed completion (`handoff/dot/evidence/native-final-failed-completion.json`),
failed rustc log (`handoff/dot/evidence/native-final-failed-command-0.log`),
earlier successful retry (`handoff/dot/evidence/native-final-passed-completion.json`).
The current package uses the established jobs=1, LTO=off, codegen-units=16,
locked/offline environment. Neither older package is relabeled as current.

The separate Linux native inventory includes **329 third-party Cargo crates plus
Rust stdlib / 595 retained legal texts**, with exact versions, source URLs and
hash-bound original supplements. It is packaged under
`/usr/share/doc/gladoffice/native-licenses`, separately from the web notices. The
five MPL crates' locked archives and 66 published source files were compared.
This is not legal-compliance certification; source availability, system-library/
linker review and Windows/macOS attribution remain release work.

The complete Node preflight/synthetic-package/native-notices/CI suite passes
**57/57**. The explicit cross-platform CI test list includes native-notices;
the older report's request to add it is superseded by `ee39a938`. The pure Rust
atomic-save suite passes **14/14**, but crash durability and installed-platform
behavior remain separate. See native save (`handoff/dot/native-save-status.md`),
native notices (`handoff/dot/native-notices-status.md`) and
metadata route (`handoff/dot/linux-package-metadata-status.md`). Their earlier
pending-package statements are superseded by this actual package receipt.

**GUI/runtime is unaccepted.** The earlier `de1f274` package's bounded launch
attempt reached GTK's missing-display failure and exited **134**. The user-local Xvfb attempt reported
`Cannot establish any listening sockets`. These are infrastructure failures,
not a successful GUI smoke test. Dynamic-library resolution on the cloud host
also does not establish Ubuntu 24.04/older-distro ABI compatibility. See the
exact runtime report (`handoff/dot/linux-runtime-status.md`) and
result receipt (`handoff/dot/evidence/linux-runtime/result.json`), including
portable local commands. The exact Xvfb socket errno was not observed; do not
invent one or claim OS integration from extraction.

Remaining owner/platform gates:

- Install the current package on a supported desktop; test OS association and
  double-click of a document, edit/save in place, Save As, native export cancel,
  source identity/dirty state, and `.gladoffice` MIME integration.
- Run prepared macOS/Windows CI after the owner establishes a remote and allows
  it. No push is authorized here. Signing/notarization are unconfigured.
- PWA offline/recovery/file-handling, broader mobile scope beyond the accepted
  32 cases, and Lighthouse >=95 remain release gates on the final artifact.
  Old pre-Svelte measurements are not a current Lighthouse score.

### 4.11 File formats (Claude)

Tiered plan (owner decision 2026-10-10; spec: `docs/spec/architecture.md` → File
formats):

1. **Same engine, same family** (cheap): docm/dotx/dotm, pptm/ppsx/potx, xlsm/xltx,
   plus txt/md/html for Docs and csv/tsv for Sheets.
2. **Light per-format converters** where they are good enough: xls, xlsb and ods
   through the calamine converter already in the Sheets WASM engine (values, formulas,
   date formats; done 2026-10-10 together with xlsm, csv and tsv); rtf through rtf.js
   into `html2docx`.
3. **LibreOffice built for WebAssembly** for doc, ppt and high-fidelity odt, odp, ods
   (and xls, ods with styles), served from our origin and downloaded only when such a
   file is opened. Measured (npm `@matbee/libreoffice-converter` 2.7.2, all modules):
   `soffice.wasm` 140.6 MB raw / 37.4 MB brotli, `soffice.data` 95.1 MB / 17.4 MB, about
   55 MB brotli in total. A single filter cannot be split out (filters write into the
   whole application core), but a build per application (`--with-wasm-module=writer`,
   and Impress, Calc) with a trimmed `soffice.data` (fonts, templates, gallery,
   dictionaries) should be far smaller.
   **Writer-only spike (2026-10-10, `tools/lo-wasm/`, Emscripten 4.0.10,
   `--disable-gui --with-wasm-module=writer`, core 6dd1d8df2):** builds in 76 minutes on
   this box. `soffice.wasm` 122 MB raw / 27.2 MB brotli (stripping changes nothing; it
   carries no debug info, and `wasm-opt -Oz` gains only 0.2 MB). `soffice.data` 77 MB / 14.8 MB as built, but 50 MB of it is
   fonts (we serve our own) and the icon theme and gallery are unused: trimmed
   (`tools/lo-wasm/trim-data.mjs`) it is 23 MB raw / **1.1 MB** brotli. So Writer costs
   about **28 MB brotli**, downloaded once, only when such a file is opened. Removing the
   UI descriptions (`soffice.cfg`) as well breaks loading. The build uses pthreads, so
   the page that runs it needs cross-origin isolation (COOP/COEP); in our app that means
   a dedicated converter page or worker origin with those headers.
   **Measured in Chromium** (`tools/lo-wasm/harness`, served locally, a fresh page per
   file): start plus conversion 1.3 s (trimmed data) to 2.5 s (full data); loading a
   document 0.25–1.7 s, saving 0.05–0.6 s. **Fidelity:** 33 files (the 26 Docs
   pagination fixtures and 7 real documents from the owner's disk, up to 830 paragraphs,
   17 tables and 31 drawings) went docx → doc → docx: every file converted, every
   paragraph count, table count and picture came back, and the text matched exactly in
   30 files and at 97.6–99.97 % in the other three. sample.doc, .odt and .rtf → docx
   kept all 17 paragraphs and the table; doc → odt works too. With the trimmed data the
   output was identical.
   **Shrinking the wasm (2026-10-10):** of its 127 MB, 72.5 MB is code and 54 MB data,
   31.6 MB of that ICU's data (9.4 MB brotli). Removing ICU's display names (zone,
   unit, language, currency, region) and most collations with `icupkg` (the trimmed
   `.dat` rebuilt into `libicudata.a`, then a relink) takes the wasm to 24.3 MB brotli,
   about **25.4 MB** with the trimmed data file; the 33 documents convert exactly as
   before. Next: ICU's character-set tables (4.9 MB raw, LibreOffice has its own),
   dropping the JS↔UNO bindings (`unoembind`) for the LibreOfficeKit C API, and lazy
   loading with `wasm-split` (limited with threads, to try). Dropping ICU's
   character-set tables too (LibreOffice converts encodings itself) gives 23.3 MB brotli,
   **about 24.4 MB** with the data file, and the 35 conversions stay identical.
   **Impress and Calc (2026-10-10):** built the same way (67 min each), both about the
   Writer size before trimming (shared core). Impress: four decks (5–33 slides, up to 65
   pictures) went pptx → ppt → pptx and pptx → odp → pptx: slide, picture and table counts
   all kept, text 95.6–100 % alike (runs re-split). Calc: xls and ods → xlsx, xlsx → xls
   and ods → xlsx: every cell value identical, formulas kept (LibreOffice writes shared
   formulas out in full), about 1.6 s from cold. Still to do: the same ICU trim for both,
   and the converter in the app (a lazy worker per module, our fonts mounted into its file
   system; COOP/COEP for the page that runs it).
4. **Exports:** PDF for every editor (text stays text), print for Sheets, images for
   Slides. **Later:** bento (`.bento.html`).

GenOffice itself only opened xls/csv/tsv (desktop Sheets, through calamine); it never
opened doc, ppt, ODF or rtf.

### 4.13 LibreOffice hosting and cross-origin isolation (decided 2026-10-10)

- **Hosting:** the LibreOffice modules are served from Cloudflare Pages as chunks under
  its 25 MiB per-file limit (`soffice.wasm` is about 110 MB raw per module), named by
  content hash, fetched and reassembled in the browser, then compiled. One static
  deploy, no Worker or R2. Cost: no streaming compilation, so a slower first start and
  about twice the memory while it compiles; only files in legacy formats load it. If
  the start proves too slow, move the modules to R2 behind a same-origin route.
- **Cross-origin isolation:** the whole site is served with
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`, because the threaded build needs
  `SharedArrayBuffer` and an isolated page (a frame or a popup cannot get it on its
  own). The site loads nothing from other origins, and AI providers are called with
  CORS, which COEP does not block. Removing the two headers undoes it.
- **Deploying the converter:** the modules are not built in CI (each takes about 75
  minutes and 4 GB). On a build machine: `tools/lo-wasm/build-writer.sh`, then
  `build-module.sh impress|calc`, `trim-icu.sh core|impress|calc`, `trim-data.mjs` and
  `package.mjs` (`tools/lo-wasm/README.md`). Keep the packaged `convert/` folder (about
  330 MB, content-hashed) as a release asset beside the repository, not in git, and
  point `GLADOFFICE_CONVERT_DIR` at it for the deploy build; a deploy without it ships no
  converter, and legacy files say so. Rebuild only for a new LibreOffice or a new patch.
- **Source offer (MPL-2.0):** each module folder carries LibreOffice's licence files,
  `SOURCE.txt` (the LibreOffice commit built) and `patches/`. The About and notices pages
  should also link the LibreOffice source when the converter ships (owner: confirm the
  wording at publish time).

### 4.11b Docs formats and the converter boundary

Docs implements docx/docm/dotx/dotm and native txt/md/html source sessions, with
MIME/family validation, same-format save/Save As, source-byte preservation and
real save/reopen tests. Macros are preserved as data, never executed. Plain text
and HTML have explicit fidelity diagnostics; HTML output is a semantic subset,
not arbitrary-page fidelity. Reuse `packages/markdown-docx` and native Markdown
sessions rather than rebuilding converters. See
format evidence (`handoff/dot/docs-formats-status.md`).

- Cross-format Save As is done (branch `claude/docs-save-as`): the shell asks
  "Save as type" before serialization, the capture carries the format, Docs
  encodes it, the platform rejects another picked extension before writing, and
  the tab reopens on the saved file (docs/spec/docs-format-entry.md, shell.md).
- Preserve Docs' explicit visual-editor choice for text-derived copies; do not
  silently route those copies to Code or displace Code's normal text-file route.
- doc/odt/rtf route to Docs and go through `apps/docs/src/web/docs-converter.ts`,
  which uses the real `@gladoffice/office-convert` package (the stand-in is gone).
  Save as type lists doc/odt/rtf only when `available('docx', format)` is true;
  a build without the converter modules reports it unavailable (a localized
  message, never a crash). Conversion progress restarts the shell's capture
  timeout, so a slow first download never fails a moving save.
- The LibreOffice WebAssembly measurements are in 4.11 above; do not duplicate
  that build.
- Sheets formats/printing and PPTX/ODF conversion remain their assigned owners'
  scope. Inline math Word export and WaveDrom remain named follow-ups where the
  relevant parity ledger still lists them.

### 4.12 Native speed on the desktop (decided 2026-10-10: WebAssembly; desktop on hold)

The owner's first and full goal is the web app: a static, serverless, account-free,
free office suite (documents, sheets, slides, PDF, text and code) that works straight
from the browser. The desktop app is not planned for now.

The desktop app (Tauri) runs the same `dist` in the system webview: its Rust is 185 lines
(window, dialogs, single instance, file associations), and every engine is the same
WebAssembly as on the web. Measured 2026-10-10 (machine under load, best of several
runs): IronCalc built natively finished a 1,500-row workbook (values, arithmetic,
IF/MOD, running SUM, VLOOKUP; three recalculations) in 3.8 s, the same code as
WebAssembly in V8 in 5.6 s, so WebAssembly takes about 1.3–1.5 times as long as native
code on pure computation. Editing feels the same (small recalculations take
milliseconds); full recalculations of very large sheets and the 4 GB wasm32 memory limit
are where native code would show. Linux's WebKitGTK webview is slower than Chrome for JS
and drawing (Windows uses WebView2, macOS WKWebView).

Decision: when the desktop app resumes, it keeps the WebAssembly engines (one build, one
behaviour, one test run). The one exception worth making then: convert legacy formats
through a locally installed LibreOffice when there is one, falling back to the
WebAssembly converter. Native IronCalc and native PDFium only if users hit the limits.

### 4.x Cleanup and release documentation

- `SECURITY.md` now describes browser/Tauri/BYOK boundaries instead of Electron.
  It does not invent a private reporting contact or a response guarantee. Before
  public release, maintainers need a verified reporting route and security
  review, including native path scoping and the actual network surfaces.
- Root `THIRD-PARTY-NOTICES.txt` is a browser-module/copied-asset/locked
  WASM-Cargo inventory, **not an Electron-era list**. It was reconciled against
  the 811-component browser inventory; repeat byte reconciliation for the final
  generated artifact. The separate native inventory above does not replace it.
- All **19 existing translated READMEs** were updated by Sol 6.1 at high effort
  and mechanically checked for filenames, attribution, commands, placeholders
  and Markdown structure. They track English SHA-256
  `664b68e2d8a45d961ddee7ee8a9960ca1f3a0777ee694e5ac4dcbaaf6d357570`.
  This is not 21-language runtime or native-speaker acceptance. See
  localization evidence (`handoff/dot/readme-localization-status.md`).
- Cleanup on `claude/cleanup` (2026-10-10): the old React Docs root, its 55
  adapters and helpers, `web/text-bridge.ts`, five unused Docs manifest
  dependencies (including `@tiptap/react`) and the desktop-only provider modules
  `search-settings.ts` and `media-protocols.ts` are deleted.
- Dock parity on `claude/dock-parity` (2026-10-10): the per-editor React AI panels
  of Docs (`AiPanel`, `EditQueueCard`, `AiAskPopover`, the legacy boundary) and
  Sheets (`AiChatPanel` and its private agent loop) are deleted. Docs and Sheets
  ribbon, Review, context menu and toggle actions launch trusted presets or a
  compose into the shell dock; launches carry a typed instruction (`send` for Ask
  AI → Send now and the Sheets selection Ask); the Docs Ask AI popover is native
  Svelte; the dock adds Copy reply, Continue, `docnav://`/`sheetnav://` citation
  buttons and the Docs "Track AI edits as revisions" toggle. The completed parity
  table is in `docs/spec/docs-legacy-ai-boundary.md`.
- Knip already ran as an audit. Its findings include dynamic/public/owned entry
  points; it is not a license to delete everything flagged. See
  the classified audit (`handoff/dot/cleanup-audit.md`). No clean final Knip
  result is claimed. Recheck consumers before deleting remaining bridges,
  React roots, type-only packages or dependencies.
- CLI formula-cache/rich-text repairs have historical saved-output evidence;
  the prior 434-test CLI pass is not a new final-root run. The npm package omits
  the large template library, so repository template IDs need a distribution
  decision. npm publication remains the owner's action.
- Unused dependencies: Sheets `fast-xml-parser` and `@gladoffice/file-parse` and the
  root copies of `pngjs`, `@noble/hashes`, `fake-indexeddb` and `playwright-core`
  (each declared by the package that imports it) were removed on 2026-10-11.
  `@univerjs/data-validation` stays: Sheets tests import it.
- Translation review: all translations are model-written with no native-speaker
  review. List this in the release notes.

## 5. Local acceptance runbook and final delivery

### 5.0 Verification recipe before any merge into `next`

```bash
bun install
bun run typecheck:all          # needs generated WASM: bun run build:wasm
bun run test:all               # long; rerun a timed-out file alone
bun run lint && node tools/check-english-comments.mjs && bun run check:theme-colors && bun run licenses
bun run build:web && node tools/check-web-build.mjs
# E2E: Chromium full, then Firefox and WebKit (see section 3)
```

- **Commits:** coherent commits with a body that states what was verified, with numbers.
- **Never:** `git push`, deployment, weakening a test to make it pass, or bypassing the
  translation rule.
- **TODO.md:** update the ledger at every merge, so the owner can follow along.

### 5.1 Restore source without requiring cloud commit objects

Use exactly two source inputs: the immutable original input Library item
`libfile_5dfeeaf5b7a08191aac2e60db35e3f23` and the latest confirmed final cumulative
ZIP. Intermediate deltas are not required. Until the final ZIP is confirmed, the
checkpoint in section 1 is recovery evidence only. Extract the original input's
`transfer` directory first. Native packages and built frontend binaries are not
included in this source-only handoff; rebuild locally using the commands below.
From the directory containing `transfer`, restore into a new, absent destination:

```sh
python3 transfer/dot-tools.py restore --delta /absolute/path/to/latest-confirmed.zip \
  --destination gladoffice-restored
cat gladoffice-restored-STATUS.md
cd gladoffice-restored
git status --short
git branch --show-current
git rev-parse HEAD 'HEAD^{tree}' 'gladoffice-dot-input^{tree}'
```

Expected: restore exits 0, every committed/index/working tree matches the archive
manifest, and immutable input tree is
`643944fe4120c28d8f71bc2070ba3c3cd01274ab`. A restored root can legitimately have a
new snapshot commit ID. Do not run `pending` after delta restoration, check out a
cloud-only SHA, fetch missing history, or overlay another directory on local work.
Preserve staged/unstaged/untracked states and each owner's branch. Do not blindly
replay worker commits already included in the root tree.

For local integration with newer Claude work, export the restored root's binary
patch and review/apply it in a separate local integration worktree:

```sh
git diff --binary --full-index gladoffice-dot-input HEAD > ../gladoffice-cloud.patch
# In the separate local integration worktree, after preserving existing work:
git apply --3way --index /absolute/path/to/gladoffice-cloud.patch
```

Export any final dirty work separately; the HEAD patch alone does not contain it.
Resolve both sides deliberately, preserve Claude's ownership and both TODO
conclusions, and rerun affected checks. A patch conflict is not permission to
reset or overwrite the owner's current `next`.

### 5.2 Record the local version, install inputs and build once

Run the remaining checks on the restored/integrated current tree. The historical
source IDs in section 1 identify cloud evidence; commands below use local HEAD.
Current lockfile versions are Playwright **1.62.1**, Vite **7.3.7**, TypeScript
**5.9.3** and Tauri CLI **2.12.1**. Use Node >=22.12, Bun >=1.4, Python >=3.12,
Rust >=1.88/stable, `wasm32-unknown-unknown` and wasm-bindgen-cli **0.2.114**.
Keep downloaded prerequisites within the owner's normal approved setup. On Linux,
use supported Playwright system libraries and native Tauri dependencies rather
than copying this cloud's Debian library paths into Ubuntu/macOS/Windows.

```sh
node --version
bun --version
python3 --version
rustc --version
cargo --version
git status --short
git rev-parse HEAD 'HEAD^{tree}'
bun install --frozen-lockfile --ignore-scripts
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.114 --locked
bun run build:wasm
bun run fixtures
bun run --filter @gladoffice/sheets fixtures
bunx playwright install --with-deps chromium firefox webkit
mkdir -p "$HOME/.cache/gladoffice-e2e-tmp"
export TMPDIR="$HOME/.cache/gladoffice-e2e-tmp"
bun run typecheck:all
bun run lint
bun run check:english-comments
bun run check:theme-colors
bun run licenses
bun run test:all
GLADOFFICE_BUILD_LOW_MEMORY=1 GLADOFFICE_BUILD_HEAP_MB=4608 bun run build:web
node tools/check-web-build.mjs
cat dist/gladoffice-build.json
```

Run serially and stop on failure. Expected: each process exits 0; no type errors,
no lint errors, existing warnings disclosed; every actually collected test has
its result retained. `test:all` is a final-root gate, not a pass inferred from the
bounded suites above. The build must reach final compression/report and exit 0;
initial Brotli JS must remain under the existing 150 KiB budget with lazy editors.
No timeout, assertion or budget should be weakened. Record the new build version,
source tree, command/exit and a complete path/size/SHA-256 inventory of `dist`.
Freeze those bytes while testing; rebuilding creates a different acceptance target.
Do not use the cloud-only mobile/PDF launchers unchanged on an arbitrary local
layout: their sibling worktree/browser-library assumptions are explicit in code.

### 5.3 Chromium, Docs/PDF, full milestone and PWA

**Reason and attempts:** system Chromium failed before the application started,
with process-singleton AF_UNIX socket `EPERM`, including a supported elevated
retry; official archive retrieval returned a 195-byte `SiteUnavailable` page.
Firefox 153.0 and user-local WebKit 26.5 later worked. The independent WebKit/WPE
clipboard control lost trusted HTML before GladOffice parsed it. No security bypass
or synthetic rich-paste substitution is justified. Native clipboard and Chromium
need a supported local environment. Earlier browser results are bounded to the
artifacts named in section 1, not the new local build.

In terminal A, from the repository root, start only the production preview:

```sh
cd apps/web
bunx vite preview --config vite.config.ts --port 4174 --strictPort
```

In terminal B, from the same repository root, retain each command's output and
exit status. Do not use 4173. First run the blocked targeted gates:

```sh
export GLADOFFICE_TEST_URL=http://127.0.0.1:4174
bunx playwright test -c e2e/web/playwright.config.ts \
  e2e/web/docs-format-painter.spec.ts --project=chromium \
  --workers=1 --retries=0 --max-failures=3
bunx playwright test -c e2e/web/playwright.config.ts \
  'e2e/web/pdf-(?!mobile).*\.spec\.ts' --project=chromium \
  --workers=1 --retries=0 --max-failures=3
bunx playwright test -c e2e/web/playwright.config.ts \
  e2e/web/docs-native-clipboard.spec.ts --project=webkit \
  --workers=1 --retries=0 --max-failures=3
```

Expected for the current inventory: **four painter**, **39 non-mobile PDF**,
**one trusted clipboard** case, all passing. Verify actual collection if source
changes. Preserve normal-click focus/selection, rich and plain native paste/Undo,
PDF saved content/annotations and byte/reopen assertions. An engine launch or
clipboard-capability failure is blocked, not passed; retain its log separately.

Then run the complete milestone sequentially against that same immutable build:

```sh
for browser in chromium firefox webkit; do
  GLADOFFICE_TEST_URL=http://127.0.0.1:4174 bunx playwright test \
    -c e2e/web/playwright.config.ts --project="$browser" \
    --workers=1 --retries=0 --max-failures=3 || break
done
```

The full selection includes `layout.spec.ts`, `docs-layout.spec.ts` and
`offline.spec.ts`: all 21 live languages, responsive layouts, offline/recovery and
prefetched-editor behavior must retain their actual results. A fail-fast stop
leaves later cases unrun. Record the collected, passed, failed and unrun totals
per engine, not old takeover counts. Only clean completed aggregates can close
the full milestone. Real installed PWA/file handling remains a separate manual
release check. Lighthouse 13.5.0 is lockfile-pinned; on the same preview and a
supported local Chromium installation, measure without a sandbox bypass:

```sh
bunx lighthouse http://127.0.0.1:4174/ --preset=desktop \
  --only-categories=performance --chrome-flags="--headless" \
  --output=json --output-path=lighthouse-local.json
node tools/check-web-performance.mjs lighthouse-local.json
```

Expected: performance >=95 and no WASM request before observed first contentful
paint; preserve the JSON and exact environment. No current score is claimed.
Stop preview with its own terminal/PID, never `pkill -f`.

### 5.4 Phone widths, long labels, RTL and actual browser touch

**Verified version:** all **32/32** cases pass on
`242cfb3d` / `568a3af3742f7204`, including the final custom-tab field regression.
The original failed locale/geometry attempts remain recorded; their repairs now
have production acceptance. The commands below reproduce this bounded matrix
on a later restored/integrated build if needed, rather than describing 32 pending
cloud checks. Actual-device/IME, wider touch gestures, all dialogs/languages and
other engines remain genuine separate acceptance scope.

With the same local preview running, use the gated order below; stop after a
failure, keep its trace/screenshot and do not count unreached flow steps:

```sh
export GLADOFFICE_TEST_URL=http://127.0.0.1:4174
bunx playwright test -c e2e/web/playwright.config.ts \
  e2e/web/docs-mobile.spec.ts e2e/web/pdf-mobile.spec.ts --grep='en-390' \
  --project=firefox --workers=1 --retries=0 --max-failures=3
bunx playwright test -c e2e/web/playwright.config.ts \
  e2e/web/docs-mobile.spec.ts e2e/web/pdf-mobile.spec.ts --grep='en-320' \
  --project=firefox --workers=1 --retries=0 --max-failures=3
bunx playwright test -c e2e/web/playwright.config.ts \
  e2e/web/docs-mobile.spec.ts e2e/web/pdf-mobile.spec.ts --grep='(de|ar)-(320|390)' \
  --project=firefox --workers=1 --retries=0 --max-failures=3
bunx playwright test -c e2e/web/playwright.config.ts \
  e2e/web/pdf-mobile-properties.spec.ts --project=firefox \
  --workers=1 --retries=0 --max-failures=3
```

Expected selections: **five + five + 20 + two** cases. The two touch cases must
observe real browser `pointerType=touch`, preserve unchanged saved bytes, close/
reopen, Escape focus, usable document stage and desktop preference restoration.
The accepted Firefox run supports browser touchscreen injection. On another
setup, unsupported input is blocked and must not be replaced with DOM dispatch. Mouse/
keyboard viewport tests do not prove physical iOS/Android, software-keyboard,
real pinch/pan or browser-generated touch cancellation. Those remain a manual
supported-device acceptance task with the same documented build version.

### 5.5 Current native package and installed desktop

**Reason and attempts:** the earlier `de1f274` package and its independent
`311ef0a2687fbb53` frontend passed extraction only. Its actual launch aborted in
GTK with exit **134**, without a display. Authenticated TCP-disabled Xvfb could
not establish listening sockets; tracing was denied before a syscall trace, so
its exact socket errno is unknown. The current `242cfb3d` package compiles, bundles and passes all **15/15** actual
package checks using frontend `568a3af3742f7204` (section 4.10). It has not
been installed or executed. Full Cargo tests, real GUI and platform compatibility
remain separate; the source-only 14 Rust and 57 Node passes cannot establish
them. Use a logged-in supported desktop and build on a baseline compatible with
the oldest intended distro.

On Linux with native Tauri prerequisites, run source/package gates from the
current repo after preparing and verifying its exact frontend. No GUI, installer
or maintainer script is executed by the inspector:

```sh
node --test --test-concurrency=1 apps/desktop/scripts/preflight.test.mjs \
  apps/desktop/scripts/verify-deb.test.mjs apps/desktop/scripts/native-notices.test.mjs \
  apps/desktop/scripts/ci.test.mjs
node apps/desktop/scripts/preflight.mjs
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
export CARGO_TARGET_DIR="$PWD/apps/desktop/src-tauri/target"
export CARGO_BUILD_JOBS=1
export CARGO_PROFILE_RELEASE_LTO=false
export CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16
cargo build --release --bins --features tauri/custom-protocol --locked \
  --manifest-path apps/desktop/src-tauri/Cargo.toml
cp "$CARGO_TARGET_DIR/release/gladoffice-desktop" "$CARGO_TARGET_DIR/release/gladoffice"
(cd apps/desktop && node ../../node_modules/@tauri-apps/cli/tauri.js bundle \
  --bundles deb --ci --no-sign)
export GLADOFFICE_DEB="$CARGO_TARGET_DIR/release/bundle/deb/GladOffice_0.1.0_amd64.deb"
node apps/desktop/scripts/verify-deb.mjs "$GLADOFFICE_DEB"
sha256sum "$GLADOFFICE_DEB"
```

Preserve any previous package before overwriting its output path, keep the
frontend frozen, and reserve at least the measured planning allowance of 6 GiB
free for rebuild/package/extraction. The split Cargo/bundle route intentionally
does not rerun the frontend hook. Native notice generation is offline and needs
the exact locked Cargo/Rust cache; its missing-input error must remain a failure.
Expected: Node **57/57**, preflight `readyForBuild: true`, Cargo tests/build exit 0,
actual-deb report `ok: true`, every metadata/web/native-payload check passing and
`installed: false, executed: false`. Record new package size/SHA-256 and recheck
the complete frontend inventory after bundling. Do not substitute old 10/10 or
13-check inspectors for today's source.

For a non-installed GUI check, use the current verified package and fresh fixture
copies in a real desktop session. Preserve display authorization and the desktop's
runtime directory; do not copy cloud `LD_LIBRARY_PATH` values:

```sh
test -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}"
qa=$(mktemp -d "${TMPDIR:-/tmp}/gladoffice-runtime.XXXXXX")
dpkg-deb -x "$GLADOFFICE_DEB" "$qa/extracted"
mkdir -p "$qa/home" "$qa/cache" "$qa/config" "$qa/data" "$qa/files"
cp fixtures/generated/simple.docx "$qa/files/runtime.docx"
cp "$qa/files/runtime.docx" "$qa/files/original.docx"
sha256sum "$qa/files/original.docx" > "$qa/original.sha256"
env -u LD_LIBRARY_PATH ldd "$qa/extracted/usr/bin/gladoffice"
# Stop if ldd reports any unresolved library.
if test -z "${XAUTHORITY:-}" && test -f "$HOME/.Xauthority"; then
  export XAUTHORITY="$HOME/.Xauthority"
fi
env -u LD_LIBRARY_PATH -u PKG_CONFIG_PATH -u PKG_CONFIG_SYSROOT_DIR \
  HOME="$qa/home" XDG_CACHE_HOME="$qa/cache" \
  XDG_CONFIG_HOME="$qa/config" XDG_DATA_HOME="$qa/data" \
  dbus-run-session -- "$qa/extracted/usr/bin/gladoffice" "$qa/files/runtime.docx"
```

Expected manual results: native Home/editor/icons/fonts render; no provider is
configured; add `GLADOFFICE_RUNTIME_SAVE_20261010`, save in place, close/reopen and
verify the marker plus original content in actual `word/document.xml`. Verify
the original copy is untouched, the dirty flag/path are correct, Save As opens a
second valid file, cancellation creates no unintended output, and no owned
atomic-save sibling is left. Exercise native export cancellation separately.
After closing the app, inspect the saved bytes rather than relying on a changed
file hash alone:

```sh
sha256sum -c "$qa/original.sha256"
python3 - "$qa/files/runtime.docx" "$qa/files/original.docx" <<'PYTHON'
import sys, zipfile, xml.etree.ElementTree as ET
from pathlib import Path

def text(path):
    with zipfile.ZipFile(path) as archive:
        root = ET.fromstring(archive.read('word/document.xml'))
    return ''.join(root.itertext())

marker = 'GLADOFFICE_RUNTIME_SAVE_20261010'
assert marker in text(sys.argv[1])
assert marker not in text(sys.argv[2])
assert not list(Path(sys.argv[1]).parent.glob('.gladoffice-save-*.tmp'))
print('Saved DOCX contains the marker; original is unchanged; no save siblings remain.')
PYTHON
```

A non-installed launch does not test OS associations. Install only through the
owner's approved flow, then test launcher/double-click and `.gladoffice` MIME integration.
macOS/Windows Cargo, native save/dialog and nsis/dmg checks remain platform gates;
CI is prepared but requires an owner-authorized remote/run. No push or signing is
authorized by this runbook.

### 5.6 Implementation dependencies are not deferred tests

Do not ask local QA to manufacture these missing capabilities:

- Strong Sheets mixed source/output atomic publication requires real native
  model/history/controller participation (section 4.7).
- Faithful automatic Docs PDF/page-image bytes require a paginated backend that
  preserves mixed paper sizes, selectable text and fonts (section 4.10).
- Claude owns production dock/session/attachment/writer ports and Code/Design/new
  Slides adapters, converter runtime and Sheets formats/printing. Current shared
  test hosts cannot substitute for that wiring.
- Rich Office/PDF attachment extraction and production picker lifecycle are
  outside the implemented bounded text reader.
- Real paid-provider CORS needs new owner authorization/keys; no real-provider
  call was made or is authorized by these commands.

### 5.7 Delivery rule

Finish cloud-feasible work before returning a final package. Then freeze all
writers, capture every branch/index/working tree and unfinished draft, restore
that final cumulative delta in a new directory, independently compare its content
against the manifest, and confirm Library persistence with bytes and SHA-256.
A prior regular checkpoint or earlier fresh restore does not certify that final
archive. Keep logs for failed and repaired attempts; distinguish passed, failed,
unrun, environment-blocked and missing implementation. Source handoffs exclude
node_modules, dist, target, browser binaries and native packages. The expected
final deliverable is one cumulative source ZIP used together with the retained
original input, plus its STATUS, confirmed Library identity, byte size and SHA-256.
A successful cloud deb is evidence, not an implied binary attachment in that ZIP.
Never call this provisional branch a green 6b/final milestone while its required
gates remain open. Never push, deploy, sign or publish without authorization.
