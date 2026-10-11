<!-- SPDX-License-Identifier: Apache-2.0 -->

# Working in this repository

Rules for every coding agent (Claude Code, Codex, others) and human contributor.
Read `docs/HANDOVER.md` first (state, remaining plan, environment), then
`docs/spec/README.md` before changing behaviour, and `TODO.md` for where the work stands. The repository is the memory: record decisions in the specs and
progress in `TODO.md`, never only in a chat.

## Hard rules

- **Never push, never deploy.** Commits are fine. The remote
  (`https://github.com/gladoffice/gladoffice`) does not exist yet.
- **Engine packages are upstream code.** `packages/{docx-engine,pptx-engine,pptx-render,
pptx-ops,xlsx-gateway,xlsx-wasm,pdf2docx,html2docx,file-parse,font-metrics,zip-gate}`
  stay at these paths and as close to GenOffice as possible, so upstream fixes can be
  cherry-picked (`git cherry-pick` from the `upstream` remote). Put GladOffice additions
  in other packages. Each unavoidable engine edit gets a `Modified by GladOffice.` header line.
- **Spec first, test first.** Change or add the spec, write the failing test, then
  the code. Acceptance criteria in the specs are phrased as test names.
- **KISS, reuse, delete.** Prefer an existing module to a new one. Delete code,
  dependencies and files as soon as nothing uses them.
- **No third-party requests at runtime.** Fonts, OCR data and templates are served
  from our own origin. The only outgoing requests are the user's own AI provider,
  and only after they configure a key and press Send.
- **Licenses.** New GladOffice files are Apache-2.0 with an `SPDX-License-Identifier: Apache-2.0`
  first line. Files from GenOffice stay Apache-2.0 and, once changed, say `Modified by
GladOffice.` after their SPDX line (one short sentence, the same everywhere). A file
  rewritten so that no GenOffice code is left becomes Apache-2.0. gladoffice-pdf and artboard code is Apache-2.0 (same author as GladOffice).
  Record copied assets in `ASSET-MODIFICATIONS.md`.
- **English** in code, comments, commit messages and tracked `.md` files
  (`bun run check:english-comments`). Chat with the user in their language.

## Working style

The goal is features the user can use, not evidence that work happened. These rules
come from reviewing earlier agent work (2026-10-11): most time went into repeated
verification, defensive layers and paperwork, while user-visible bugs slipped through.

- **Work in whole slices.** Finish one user-visible piece (a ribbon group, a dialog,
  a panel) before verifying and committing it. Do not run full checks for a small
  extraction or refactor.
- **Verify in tiers, never above the tier the change needs:**
  - while coding: the unit tests of the touched files and the type check;
  - before a commit: the package's unit tests, lint, and the relevant Chromium E2E
    files;
  - before merging into `next`: `typecheck:all`, `test:all`, the build and the
    Chromium E2E suite;
  - Firefox and WebKit full runs and the 21-language matrix: only at milestones the
    owner names.
  - One pass is a pass; do not rerun a suite to "confirm" it. A failure that passes
    when rerun alone is noted in one line as flaky, then move on.
- **No defensive code.** Write code only for callers that exist now. GladOffice was never
  released, so there is no old data: no compatibility layers, placeholders, migrations
  or adapters for old settings, old interfaces or old platforms. When a feature goes,
  its callers, types and tests go with it. Calls within one page or between same-origin
  frames do not lose messages: no replay, receipts, reconciliation or idempotency ids;
  report errors to the user instead. A limit or quota must come with its release.
  When unsure, choose the simpler design.
- **Porting is rewriting.** When moving React code to Svelte 5, write Svelte (assign
  `$state`, use `$derived`, plain event handlers); do not reproduce `setX`, `useEffect`
  or ref patterns. Delete paths the target platform cannot reach.
- **Test what the user sees.** Every feature gets at least one test that goes from a
  user action to the visible result, including error messages that tell the user what
  to do. File-format changes are run against real files, not only hand-made samples.
  No tests that only check that a button exists, and no stubbing out the behaviour
  under test.
- **Little paperwork.** Commit bodies are three to six lines: what changed, which
  checks ran, the numbers. No hashes, receipts or "bounded evidence" language, and no
  new status or evidence files. In `TODO.md`, update only the line that changed.
- **Reports are not stopping points.** When the user asks for progress, say in a
  sentence or two which pieces are done and which remain, then keep working. Give no
  percentage without a basis, and do not narrate each check while working. Put owner
  decisions in `TODO.md` and continue with work that does not depend on them.

## Who does what

- Work lands on `next`; `main` is fast-forwarded to `next` after every update (user
  decision, 2026-10-11). In the main checkout, which has `main` checked out, use
  `git merge --ff-only next`.
- Several agents may work at once. Give each one its own git worktree and a
  disjoint set of files; merge through commits, not by editing the same tree.
- **Translations are never written or reviewed by the coordinating model.**
  Delegate them: Claude Code → a Sonnet 5.5 subagent at high effort
  (`model: 'sonnet'`, `effort: 'high'`); Codex → Sol 6.1 at high effort.
  Give the translator the English source, the glossary in `docs/spec/i18n.md`
  and the placeholder rules.
- Coding subagents on Claude Code use Opus 5.5.

## Commands

```bash
bun install
bun run dev                     # Vite dev server (the user's own, usually :4173)
bun run build:web               # static build into dist/
node tools/check-web-build.mjs  # bundle graph and initial-JS budget
bun run typecheck:all
bun run test:all
```

- Bun is the package manager (`bun install`, `bun run`, `bunx`; `bun.lock`). Vite,
  Vitest and Playwright still run on Node. Run a workspace's script with
  `bun run --filter @gladoffice/web build`. Never `bun test`: that is Bun's own test runner,
  not the `test` script.

End-to-end tests run against a preview on **port 4174**, never the user's 4173:

```bash
(cd apps/web && bunx vite preview --config vite.config.ts --port 4174 --strictPort &)
GLADOFFICE_TEST_URL=http://127.0.0.1:4174 bunx playwright test -c e2e/web/playwright.config.ts \
  --project=chromium --timeout 60000 --max-failures 3
```

- Keep runs short: `--max-failures`, Chromium only unless the change is engine-specific
  or a milestone is due (see "Verify in tiers").
- On this Linux box `/tmp` is a tmpfs with per-user quotas; long runs can fail when
  Chromium cannot write there. Run E2E with `TMPDIR=~/.cache/gladoffice-e2e-tmp`.
- WebKit on this Linux box needs
  `LD_LIBRARY_PATH=~/.local/share/gladoffice-sysdeps/root/usr/lib/x86_64-linux-gnu`.
- The OOXML schema checks in the pptx tests (`tools/ooxml-validate`) skip silently without
  `xmllint`. On this Linux box run them with
  `PATH=~/.local/share/gladoffice-sysdeps/root/usr/bin:$PATH` and the same `LD_LIBRARY_PATH`.
- Stop servers by port (`ss -ltnp | grep ':4174 '`, then `kill <pid>`), never with
  `pkill -f`.
- macOS and Windows run in CI only (`.github/workflows`); keep tests portable
  (no hard-coded `/`, no Linux-only binaries).

## UI rules

- **Theme:** two states, light and dark. The first visit follows the system; a
  choice is stored in `localStorage['gladoffice-theme']`. Colours come from the tokens
  in `packages/ui/src/tokens.css`; never write raw colours in component CSS
  (`bun run check:theme-colors`). Document content (page fills, slide content,
  exports) never uses chrome tokens and exports identically in both themes.
- **Language:** 21 languages (`@gladoffice/i18n`). Switching is live, with no reload.
  English is in the initial bundle; other languages load on demand. Every UI
  string has a key; dictionaries are checked with `satisfies` against the source
  language so a missing key is a type error.
- **AI:** every AI control is hidden until the user configures a provider. AI
  edits go through the same undoable operations as the user's own edits.
- Brand: GladOffice. Never show GenOffice, Genspark, GladOffice PDF or Artboard names
  in the UI; attribution lives in NOTICE and README.

## Repository map

See `docs/spec/architecture.md`. In short: `apps/web` is the Svelte 5 shell and
static build; `apps/*` are editors; `packages/*` are engines and shared libraries;
`packages/cli` is the Node CLI and MCP server for outside agents.
