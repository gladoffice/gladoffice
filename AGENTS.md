<!-- SPDX-License-Identifier: Apache-2.0 -->

# Working in this repository

Rules for every coding agent (Claude Code, Codex, others) and human contributor.
Read `docs/HANDOVER.md` first (state, remaining plan, environment), then
`docs/spec/README.md` before changing behaviour, and `TODO.md` for where the work stands. The repository is the memory: record decisions in the specs and
progress in `TODO.md`, never only in a chat.

## Hard rules

- **Never push, never deploy.** Commits are fine; the owner pushes and deploys. The repository
  (`https://github.com/gladoffice/gladoffice`) has been public since its first push (2026-12-19).
- **Engine packages are upstream code.** `packages/{docx-engine,pptx-engine,pptx-render,
pptx-ops,xlsx-gateway,xlsx-wasm,pdf2docx,html2docx,file-parse,font-metrics,zip-gate}`
  stay at these paths and as close to GenOffice as possible, so
  upstream's updates merge (`UPSTREAM.md`: `node tools/upstream.mjs update <engine> <commit>`,
  merged only with a merge commit). Put GladOffice additions in other packages, or in the engine's
  `src/glad/` when the engine calls them. Each unavoidable engine edit gets a `Modified by GladOffice.` header line.
  An upstream function that a GladOffice one replaces stays in upstream's file, even when nothing
  calls it any more, so that upstream's fixes still apply cleanly; the rule to delete unused code
  does not cover it (decision 2026-12-25).
- **Spec first, test first.** Change or add the spec, write the failing test, then
  the code. Acceptance criteria in the specs are phrased as test names.
- **KISS, reuse, delete.** Prefer an existing module to a new one. Delete code,
  dependencies and files as soon as nothing uses them.
- **Search before you write a helper.** Before adding a function, component or module,
  search `packages/ui`, `packages/platform`, `packages/i18n` and the editor's own
  package for one that does the job (`rg` for the verb: escape, base64, toast, clamp,
  menu position, editable target, lazy strings…). Reuse it or extend it; never copy it
  into another package. A helper that two editors need moves to a shared package in the
  same change, and the old copies are deleted. `bun run check:duplicates` must pass.
- **One core, thin shells.** A feature's logic (model, ops, import and export) lives in a
  core package that the editor, the in-app agent and the CLI all call; the editor adds
  only UI, the CLI and MCP only parse arguments. A new feature, op or export format
  reaches the CLI and MCP in the same change, or goes on the parity guard's allowlist with
  a reason; the allowlist only shrinks (owner decision, 2026-12-06).
- **Comments say why, never what.** Write a comment only for what the code cannot say: a
  non-obvious reason, an outside program's quirk (Word, Excel, a browser), an order or
  limit that must not change, a spec reference. No comments that restate the code, no
  change history (that is git's job), no commented-out code, no doc block on every
  function, no TSDoc tags. A comment that no longer matches the code is a bug: fix or
  delete it in the same change (owner decision, 2026-12-06).
- **No patch spirals.** Design the smallest model first and give the change a size budget.
  From the third review round on, if a round's fixes add more code than they remove, or
  the new findings are in code the previous round added, stop patching: simplify the
  design or restart from the last reviewed commit. Reviews judge realistic use; crafted
  files, damaged storage and hand-edited DOM only need to fail safely, never new code
  (owner decision, 2026-12-07).
- **No third-party requests at runtime.** Fonts are served from our own domain (the
  font site `font0.gladoffice.com`; `docs/spec/architecture.md` → Fonts site); OCR data
  from our own origin; templates from our own domain (the template site
  `tmpl0.gladoffice.com`, `docs/spec/architecture.md` → Templates). The only outgoing requests are the user's
  own AI provider, and only after they configure it and press a button that sends (Use these
  settings, Test connection, Send, Translate, Generate) (owner decision, 2026-12-06; decision
  2026-12-31), the PDF timestamp server the user names, when they sign, and embedded content
  the user added themselves, only after they press Preview in the editor; an exported site
  loads its embeds as usual (owner decision, 2026-11-03), and, in the desktop app only, the
  update check and download from the
  project's GitHub releases, as the user's update setting allows; the first run asks for that
  setting before any check (owner decision, 2026-12-10), and, only when the user presses
  Publish for a website, opens a website's content or signs in for either, the requests to the
  place they chose, with their own token or sign-in: `api.cloudflare.com` (desktop app and CLI)
  or `api.github.com` (web, desktop app and CLI), and, only for signing in, renewing and signing
  out in the desktop app and the CLI, `github.com/login/device/code`,
  `github.com/login/oauth/access_token`, `dash.cloudflare.com/oauth2/token` and
  `dash.cloudflare.com/oauth2/revoke` (owner decision, 2026-12-31). The CLI and MCP server run as the
  user's own command: they download a picture's http(s) URL the user wrote in a spec or op
  (owner decision, 2026-12-16). The CLI and MCP server fetch template, music, picture and
  OCR files from GladOffice's own sites when a command needs them and the installation does not
  have them.
- **Outside content never runs on the app's origin.** Never insert outside HTML or SVG
  markup into an app page: parse it into our own model and render from data, or sanitise it
  with an allowlist and show it in a sandboxed frame without `allow-same-origin`; the one
  exception is the content origin's HTML-to-Word page, which needs `allow-same-origin` on
  that origin for html2canvas (owner decision, 2026-12-16) (docs/spec/architecture.md,
  Outside content).
- **Licenses.** GladOffice code is Apache-2.0: every new source file starts with
  `SPDX-License-Identifier: Apache-2.0`. Files from GenOffice stay Apache-2.0 and, once
  changed, say `Modified by GladOffice.` after their SPDX line (one short sentence, the same
  everywhere). Code from the owner's earlier internal projects (the PDF editor, the design
  editor and the vector editor) is Apache-2.0, like the rest of GladOffice. Templates
  (`packages/templates`) stay MIT; pictures and music scores stay CC0-1.0. Third-party code
  keeps its own licence. Record copied assets in `ASSET-MODIFICATIONS.md` and attribution in
  `NOTICE.md`.
- **English** in code, comments, commit messages and tracked `.md` files
  (`bun run check:english-comments`). Chat with the user in their language.
- Large data stays out of this repository: `bun run check:repo-growth` refuses a change that adds more than 3 MB.

## Who does what

- Work lands on `next`; `main` is fast-forwarded to `next` after every update (user
  decision, 2026-10-11). In the main checkout, which has `main` checked out, use
  `git merge --ff-only next`.
- Several agents may work at once. Give each one its own git worktree and a
  disjoint set of files; merge through commits, not by editing the same tree.
- **Translations are never written or reviewed by the coordinating model.**
  Delegate them (owner decisions, 2026-10-14 and 2026-12-02):
  - all sizeable translation (UI dictionaries, template text in
    `packages/templates/translations/`, style data, guides, help and docs pages):
    Dot, in a package the owner sends it;
  - when Codex translates instead (work that cannot wait for Dot): a small set of
    strings with Codex `gpt-6.2-astra` at high effort
    (`codex exec -m gpt-6.2-astra -c model_reasoning_effort=high …`), a larger set
    with Codex `gpt-6.2-sol` at high effort
    (`codex exec -m gpt-6.2-sol -c model_reasoning_effort=high …`);
  - when the Codex quota is used up: a Claude Sonnet subagent (`model: "sonnet"`)
    translates instead, with the same inputs and checks (owner decision, 2026-10-25).

  Give the translator the English source, the glossary in `docs/spec/i18n.md` and
  the placeholder rules. Traditional Chinese is never translated: it is generated
  from Simplified Chinese (`tools/zh-tw.mjs`, `docs/spec/i18n.md`).

- Templates, their translations and the lexicon live in `gladoffice/assets`: `bun run assets:edit templates`, change them, `bun run assets:save templates`, commit there, then `bun run assets:pack --snapshot templates`.
- Coding subagents on Claude Code use the newest Opus.
- Every code review is registered in `../reviews/log.jsonl` (its `README.md` explains the
  fields): the commits or paths read, the model, what was found and what was not looked at. A
  review without an entry does not count. Never register as read what was only skimmed.

## Commands

```bash
bun install
bun run assets:fetch            # template pictures and fonts (kept out of git) after clone or pull
bun run dev                     # Vite dev server (the user's own, usually :4173)
bun run build:web               # static build into dist/
node tools/check-web-build.mjs  # bundle graph and initial-JS budget
bun run typecheck:all
bun run lint                    # Oxlint for TS and JS, then ESLint for every .svelte file
bun run format:check            # Prettier on the files your change touches
bun run check:dead-code         # knip: unused files, exports and dependencies (knip.ts)
bun run test:affected           # the unit tests, typechecks, checks and E2E specs your change needs (vs next; -- --run runs them)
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
  --project=chromium --max-failures 3
```

- A new worktree has no templates, music library, PDF fonts, pictures, hosted fonts or model files (git does not hold them): run `bun run assets:fetch` in it before a build or a test. Worktrees no longer need a sparse checkout.
- Every other test mode: the template, font and picture sites, sparse builds, CI shards, the
  render harness, and WebKit and `xmllint` on this Linux box are in
  [`docs/testing/e2e.md`](docs/testing/e2e.md).
- CI tiers (the push gate, the release suites started by hand, the release gate), what runs where and how to run each tier locally: [docs/testing/ci.md](docs/testing/ci.md); the release runbook: [docs/RELEASE.md](docs/RELEASE.md).
- Keep runs short: `--max-failures`, one project first, then the other engines.
- On this Linux box `/tmp` is a tmpfs with per-user quotas; long runs can fail when
  Chromium cannot write there. Run E2E with `TMPDIR=~/.cache/gladoffice-e2e-tmp`.
- Stop servers by port (`ss -ltnp | grep ':4174 '`, then `kill <pid>`), never with
  `pkill -f`.
- macOS and Windows run in CI only (`.github/workflows`); keep tests portable
  (no hard-coded `/`, no Linux-only binaries).
- Temporary job files (renders, scans, extracts, comparisons) go under `../tmp/<job>/`
  next to the checkout, never in new top-level folders; remove them when the job is merged.
- `bun run lint` and `bun run format:check` must pass before a merge into `next`.
  The lint configuration covers every `.svelte` file by pattern; never list folders by hand.

## The easiest pitfalls

Owner-approved, 2026-11-15 (from the architecture refactor):

1. Import another workspace only through its package `exports`, never `../../packages/...`; `bun run check:imports` refuses it (docs/spec/architecture.md → Dependency rules).
2. Packages form no dependency cycles; artboard reaches templates, PowerPoint, SVG and the picture editor only through host capabilities (`bun run check:cycles`; architecture.md → Artboard capabilities).
3. A new document kind or viewer is one entry in `apps/web/src/shell-registry.ts` (kindRegistry, kindBuild, homeCardRegistry), not edits in five files (architecture.md → Shell registry; docs/spec/map.md).
4. Core packages (docs-core, music-core, audio-core, scene3d-core, agent-core, …) use no browser global or UI package outside the allow-list (`bun run check:core-env`).
5. No own source file over 1,000 lines (tests 2,000); split before it grows, and never raise `tools/file-size-allowlist.json` without the owner's reason (`bun run check:file-size`; quality.md → Code).
6. Splitting a Svelte component: a child's CSS loads before the parent's, so a specificity tie flips to the parent; compare compiled selectors before and after, and run the visual-diff harness (e2e/web/visual-diff.spec.ts).
7. Splitting a module: a module-level `let` stays one binding in one module, and no top-level statement may read a sibling inside an import cycle; keep the old path as the re-export entry so imports and `vi.mock` paths keep working.
8. Builds and E2E runs go through the shared locks (`flock ../tmp/build.lock`, `../tmp/e2e.lock`); workers never build; every Playwright run uses `--workers=1`.
9. A new lazy module joins an existing chunk (apps/web/config/shared-helpers.ts), and every first-open time budget in kindBuild (`firstOpenMs`) must still pass `node tools/check-web-build.mjs`. Code loads in three tiers: what first open needs at once, what is likely needed next while idle (`likelyAfterOpen`), and the rest on first use (`onUseAfterOpen`). Move code to a later tier before touching a budget; a budget may rise only a little, with the reason in its comment and in the commit, and never step by step (owner decision, 2026-11-24).
10. Test helpers and fixtures are never package exports; upstream engine packages keep upstream's `exports`; publishable packages are packed by `bun run pack:packages`, never by editing package.json for publishing.
11. E2E selectors use component classes or data attributes, never styling utility classes (the Tailwind removal broke 14 tests that selected `group`).
12. A new or changed E2E test runs 20 times under 4× CPU throttling before it merges (`GLADOFFICE_E2E_CPU_THROTTLE=4`, Chromium, `--repeat-each 20 --workers=1`), and every run must pass. Before an action, a test waits for the state the action needs, such as a selected cell, an open editor or a finished load. It never waits a fixed time. (owner decision, 2026-12-21)

## UI rules

- **Theme:** two states, light and dark. The first visit follows the system; a
  choice is stored in `localStorage['gladoffice.ui.theme']`. Colours come from the tokens
  in `packages/ui/src/tokens.css`; never write raw colours in component CSS
  (`bun run check:theme-colors`). Document content (page fills, slide content,
  exports) never uses chrome tokens and exports identically in both themes.
- **Language:** 21 languages (`@gladoffice/i18n`). Switching is live, with no reload.
  English is in the initial bundle; other languages load on demand. Every UI
  string has a key; dictionaries are checked with `satisfies` against the source
  language so a missing key is a type error.
- **Links to routes:** a control that goes to an app route is an `<a href>` to that route,
  so its address can be copied; handle an unmodified primary click in-app (`plainClick`,
  `@gladoffice/ui/plain-click`). By default (and always in the desktop app) a middle click on
  an in-app link acts as a plain click, and a middle, Ctrl or ⌘ click on a control marked
  `data-opens-document` opens it in a GladOffice tab (`@gladoffice/ui/in-app-clicks`); the
  Settings option "Open links in a new browser tab on middle click" gives those clicks back to
  the browser (owner decisions, 2026-10-29 and 2026-11-20).
- **External links:** every link to another site (app UI, site pages, exported help text,
  and links in documents the user exports as HTML or as a site) opens in a new tab with
  `target="_blank" rel="noopener noreferrer"` (owner decisions, 2026-10-26 and 2026-12-16).
- **AI:** every AI control is hidden until the user configures a provider. AI
  edits go through the same undoable operations as the user's own edits.
- Brand: GladOffice. The project's former name and the internal names of the owner's
  earlier projects (the PDF editor, the design editor and the vector editor: the owner's own
  unreleased code, merged into GladOffice for good; the vector editor is the base of the Beta
  one) never appear in the UI or in public notices, and the repository does not spell them;
  the guard tests build them from parts (`apps/web/tests/site-pages.test.ts`). GenOffice and Genspark appear only as attribution: on the
  Licences & credits page (`/licenses`), in NOTICE.md and in README (owner decision, 2026-10-25); GenOffice may also appear as a compared product in the research tables under `docs/research/alternatives/` (owner decision, 2026-11-24).

## Repository map

See `docs/spec/architecture.md`. In short: `apps/web` is the Svelte 5 shell and
static build; `apps/*` are editors, and the desktop, mobile, extension and styles-site packages; `packages/*` are engines and shared libraries;
`packages/cli` is the Node CLI and MCP server for outside agents. `apps/styles-site` is the style site at gladoffice.com/styles, deployed with the main site (Astro, static, a page per
style in 21 languages; docs/spec/styles-site.md).

Where to change common things (a new editor kind, UI string, style, template, effect, export format, AI op, viewer, feature switch, theme colour): `docs/spec/map.md`. Every package and app has a README.md with its API, tests, rules and specs.
