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
- **Search before you write a helper.** Before adding a function, component or module,
  search `packages/ui`, `packages/platform`, `packages/i18n` and the editor's own
  package for one that does the job (`rg` for the verb: escape, base64, toast, clamp,
  menu position, editable target, lazy strings…). Reuse it or extend it; never copy it
  into another package. A helper that two editors need moves to a shared package in the
  same change, and the old copies are deleted. `bun run check:duplicates` must pass.
- **No third-party requests at runtime.** Fonts are served from our own domain (the
  font site `font0.gladoffice.com`; `docs/spec/architecture.md` → Fonts site); OCR data
  from our own origin; templates from our own domain (the template site
  `tmpl0.gladoffice.com`, `docs/spec/architecture.md` → Templates). The only outgoing requests are the user's
  own AI provider, and only after they configure a key and press Send, and embedded content
  the user added themselves, only after they press Preview in the editor; an exported site
  loads its embeds as usual (owner decision, 2026-11-03).
- **Licenses.** New GladOffice files are Apache-2.0 with an `SPDX-License-Identifier: Apache-2.0`
  first line. Files from GenOffice stay Apache-2.0 and, once changed, say `Modified by
GladOffice.` after their SPDX line (one short sentence, the same everywhere). A file
  rewritten so that no GenOffice code is left becomes Apache-2.0. Code from the owner's earlier internal projects (the PDF editor, the design editor and the vector editor) is Apache-2.0, like the rest of GladOffice.
  Record copied assets in `ASSET-MODIFICATIONS.md`.
- **English** in code, comments, commit messages and tracked `.md` files
  (`bun run check:english-comments`). Chat with the user in their language.

## Who does what

- Work lands on `next`; `main` is fast-forwarded to `next` after every update (user
  decision, 2026-10-11). In the main checkout, which has `main` checked out, use
  `git merge --ff-only next`.
- Several agents may work at once. Give each one its own git worktree and a
  disjoint set of files; merge through commits, not by editing the same tree.
- **Translations are never written or reviewed by the coordinating model.**
  Delegate them (owner decisions, 2026-10-14):
  - the interface (UI dictionaries): Codex `gpt-6.1-sol` at xhigh effort
    (`codex exec -m gpt-6.1-sol -c model_reasoning_effort=xhigh …`), or Dot when
    the owner sends it a package (owner decision, 2026-11-01);
  - template text (`packages/templates/translations/`): Codex `gpt-6.1-sol` at
    xhigh effort (`codex exec -m gpt-6.1-sol -c model_reasoning_effort=xhigh …`);
  - when the Codex quota is used up: a Claude Sonnet subagent (`model: "sonnet"`)
    translates instead, with the same inputs and checks (owner decision, 2026-10-25).

  Give the translator the English source, the glossary in `docs/spec/i18n.md` and
  the placeholder rules. Traditional Chinese is never translated: it is generated
  from Simplified Chinese (`tools/zh-tw.mjs`, `docs/spec/i18n.md`).

- Coding subagents on Claude Code use Opus 5.5.

## Commands

```bash
bun install
bun run assets:fetch            # template pictures and fonts (kept out of git) after clone or pull
bun run dev                     # Vite dev server (the user's own, usually :4173)
bun run build:web               # static build into dist/
node tools/check-web-build.mjs  # bundle graph and initial-JS budget
bun run typecheck:all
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

- The template-site mode (`docs/spec/architecture.md` → Templates) needs its own
  build and a second server on port 4175:

  ```bash
  GLADOFFICE_TEMPLATES_URL=http://127.0.0.1:4175/ bun run build:web
  node tools/serve-static.mjs dist-tmpl 4175 &
  GLADOFFICE_TEST_TEMPLATES_URL=http://127.0.0.1:4175/ GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/template-site.spec.ts
  ```

- The font-site mode (`docs/spec/architecture.md` → Fonts site) works the same way,
  with its own server on port 4176:

  ```bash
  GLADOFFICE_FONTS_URL=http://127.0.0.1:4176/ bun run build:web
  node tools/serve-static.mjs dist-font 4176 &
  GLADOFFICE_TEST_FONTS_URL=http://127.0.0.1:4176/ GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/font-site.spec.ts
  ```

- The picture-site mode (`docs/spec/architecture.md` → Pictures site) works the same
  way, with two picture sites on ports 4177 and 4178; set it together with the template
  site, as a deploy does:

  ```bash
  GLADOFFICE_TEMPLATES_URL=http://127.0.0.1:4175/ \
    GLADOFFICE_IMAGES_URL=http://127.0.0.1:4177/,http://127.0.0.1:4178/ bun run build:web
  node tools/serve-static.mjs dist-tmpl 4175 &
  node tools/serve-static.mjs dist-img 4177 &
  node tools/serve-static.mjs dist-img1 4178 &
  GLADOFFICE_TEST_TEMPLATES_URL=http://127.0.0.1:4175/ \
    GLADOFFICE_TEST_IMAGES_URL=http://127.0.0.1:4177/,http://127.0.0.1:4178/ \
    GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/template-site.spec.ts
  ```

- A sparse worktree (template pictures under `packages/templates/assets/img/` and `src/`
  not checked out) builds with `GLADOFFICE_SPARSE_BUILD=1 bun run build:web`; the build is
  marked sparse, `check-web-build` skips only the template-picture checks, and `build:site`
  refuses it. Never set it for a deploy; `bun run deploy` refuses a sparse dist/. The only CI job
  that sets it is the per-push E2E build in `.github/workflows/web.yml`
  (`docs/spec/quality.md` → CI).

- CI runs E2E sharded (`docs/spec/quality.md` → CI): Chromium on every push to `main` and
  on pull requests (a sparse build, without the specs listed in `e2e/web/ci-specs.ts`),
  all three browsers and the site modes nightly. To repeat a push shard locally:
  `GLADOFFICE_E2E_SET=push GLADOFFICE_TEST_URL=http://127.0.0.1:4174 bunx playwright test -c e2e/web/playwright.config.ts --project=chromium --shard 1/8`.

- `e2e/web/flow-export*` and `e2e/web/video-glyphs.spec.ts` need the artboard render
  harness (`packages/artboard/dev/render.html`) at `GLADOFFICE_RENDER_URL`:

  ```bash
  (cd packages/artboard && bunx vite --config dev/vite.config.ts --port 4400 --strictPort --host 127.0.0.1 &)
  GLADOFFICE_RENDER_URL=http://127.0.0.1:4400/ GLADOFFICE_TEST_URL=http://127.0.0.1:4174 \
    bunx playwright test -c e2e/web/playwright.config.ts e2e/web/flow-export.spec.ts
  ```

- Keep runs short: `--max-failures`, one project first, then the other engines.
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
- Temporary job files (renders, scans, extracts, comparisons) go under `../tmp/<job>/`
  next to the checkout, never in new top-level folders; remove them when the job is merged.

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
9. A new lazy module joins an existing chunk (apps/web/config/shared-helpers.ts), and every first-open request budget in kindBuild must still pass `node tools/check-web-build.mjs`; never raise a budget to make a change fit.
10. Test helpers and fixtures are never package exports; upstream engine packages keep upstream's `exports`; publishable packages are packed by `bun run pack:packages`, never by editing package.json for publishing.
11. E2E selectors use component classes or data attributes, never styling utility classes (the Tailwind removal broke 14 tests that selected `group`).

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
- **Links to routes:** a control that goes to an app route is an `<a href>` to that route;
  handle only an unmodified primary click in-app (`plainClick`, `@gladoffice/ui/plain-click`)
  and leave modified clicks to the browser (owner decision, 2026-10-29).
- **External links:** every link to another site (app UI, site pages, exported help text)
  opens in a new tab with `target="_blank" rel="noopener noreferrer"` (owner decision, 2026-10-26).
- **AI:** every AI control is hidden until the user configures a provider. AI
  edits go through the same undoable operations as the user's own edits.
- Brand: GladOffice. The project's former name and the internal names of the owner's
  earlier projects (the PDF editor, the design editor and the vector editor: the owner's own
  unreleased code, merged into GladOffice for good; the vector editor is the base of the Beta
  one) never appear in the UI or in public notices, and the repository does not spell them;
  the guard tests build them from parts (`apps/web/tests/site-pages.test.ts`). GenOffice and Genspark appear only as attribution: on the
  Licences & credits page (`/licenses`), in NOTICE and in README (owner decision, 2026-10-25).

## Repository map

See `docs/spec/architecture.md`. In short: `apps/web` is the Svelte 5 shell and
static build; `apps/*` are editors; `packages/*` are engines and shared libraries;
`packages/cli` is the Node CLI and MCP server for outside agents. `apps/styles-site` is the style site at gladoffice.com/styles, deployed with the main site (Astro, static, a page per
style in ten languages; docs/spec/styles-site.md).

Where to change common things (a new editor kind, UI string, style, template, effect, export format, AI op, viewer, feature switch, theme colour): `docs/spec/map.md`. Every package and app has a README.md with its API, tests, rules and specs.
