<!-- SPDX-License-Identifier: Apache-2.0 -->

# Agent harness: Phase 0 audit

Read-only audit of `next` at `be8b9665f0` (2026-11-18), the first phase of the agent
engineering harness. It changes no code. Owner decisions already taken (2026-11-18):
Phase 1 and later start after the Alpha release; `AGENTS.md` will be slimmed to one screen,
with rules turned into checks and the rest moved to `docs/agent-harness/`, and the owner
reviews the full text before any change; `$effect` has zero tolerance in new code, with the
existing uses in a ratchet baseline; the pre-commit hook checks staged files only and takes a
few seconds.

Counts come from scripts run at the repository root; every command is shown. Two
throw-away scripts did the AST counts. They are kept outside the repository with this
job's files (`../tmp/agent-harness/count.mjs`, `../tmp/agent-harness/ui-literals.mjs`,
`../tmp/agent-harness/runes.mjs`) and become the baseline script of Phase 1 (section 6.5);
their method is described where their numbers are used. "Own" means `apps/*` and
`packages/*` without the eleven upstream engine packages; "engines" means those eleven.
Tests (`tests/`, `e2e/`, `dev/`, `bench/`, `*.test.*`, `*.spec.*`) are counted apart or
left out, as each table says.

## 1. Stack

| Part                      | Installed (from `node_modules/<pkg>/package.json`)    | Notes                                                                                                                                                                |
| ------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package manager           | Bun 1.4.2; Node 24.21.0 runs Vite, Vitest, Playwright | `bun run`, never `bun test`                                                                                                                                          |
| Svelte                    | 5.57.2                                                | 647 of 669 components compile in runes mode; see below                                                                                                               |
| SvelteKit                 | not used                                              | the shell is a plain Vite app (`apps/web`); the style site is Astro                                                                                                  |
| Vite                      | 7.3.7, `@sveltejs/vite-plugin-svelte` 6.2.4           |                                                                                                                                                                      |
| TypeScript                | 5.9.3                                                 | `tsconfig.base.json`: `strict: true`                                                                                                                                 |
| ESLint                    | 10.8.0, `@eslint/js` 10.0.1                           | flat config `eslint.config.mjs`                                                                                                                                      |
| eslint-plugin-svelte      | 3.23.0, parser `svelte-eslint-parser` 1.8.1           |                                                                                                                                                                      |
| typescript-eslint         | 8.65.0                                                | config built with `tseslint.config()`, which 8.65 marks deprecated in favour of ESLint's `defineConfig()` (`node_modules/typescript-eslint/dist/config-helper.d.ts`) |
| eslint-plugin-react-hooks | 7.1.1                                                 | for the `.tsx` islands (React 19.2.7)                                                                                                                                |
| Prettier                  | 3.9.6                                                 | only on changed files (`tools/format-changed.mjs`)                                                                                                                   |
| svelte-check              | 4.7.6                                                 | per workspace, mostly `--fail-on-warnings`                                                                                                                           |
| Vitest                    | 4.1.12                                                | per workspace                                                                                                                                                        |
| Playwright                | 1.62.1                                                | `e2e/web` (392 files), `e2e/sweep`, `e2e/styles-site`                                                                                                                |
| knip                      | 5.88.1                                                | `check:dead-code`                                                                                                                                                    |
| fast-check                | not installed                                         | section 6.9                                                                                                                                                          |

**Runes.** No component uses Svelte 4 syntax (section 3.2), but the web build does not
force runes mode: `apps/web/svelte.config.js` is `{ preprocess: vitePreprocess() }` and
`apps/web/vite.config.ts` calls `svelte()` with it, so a component that uses no rune compiles
in legacy mode. 19 workspace configs set `compilerOptions: { runes: true }`; they apply to
those workspaces' own Vitest and svelte-check runs only. Six configs do not set it
(`apps/{code,music,sheets,svg,web}`, `packages/music-library`), and `apps/docs`, `apps/pdf`,
`packages/ai-web` and `packages/ui` have no config. Compiling every component with
`compile(src, { generate: false })` and reading `metadata.runes`:

```bash
node ../tmp/agent-harness/runes.mjs   # 669 components: 647 runes, 22 legacy mode, 0 errors
```

The 22 legacy-mode components use no props and no state (for example
`packages/artboard/src/components/ui/ToolbarDivider.svelte`,
`apps/web/src/components/Notices.svelte`); two are test fixtures. Setting
`compilerOptions: { runes: true }` in `apps/web/svelte.config.js` would make legacy syntax a
compile error everywhere the app builds.

**TypeScript strictness.** Every workspace extends the strict base except
`packages/html2docx` (`strict: false`, an engine). Stricter flags are per workspace:

| Flag                         | Workspaces                                                                                                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noUncheckedIndexedAccess`   | apps/audio, apps/extension, apps/scene3d, apps/sheets, packages/audio-core, bridge-protocol, model-library, music-core, music-library, ooxml-repair, platform, xlsx-gateway, xlsx-wasm |
| `exactOptionalPropertyTypes` | apps/extension, apps/sheets, packages/bridge-protocol, platform, xlsx-gateway, xlsx-wasm                                                                                               |

`noUnusedLocals` is off in the base (ESLint's `no-unused-vars` covers it).

**ESLint bulk suppressions (confirmed in the installed 10.8.0).** `lib/options.js` defines
`--suppress-all`, `--suppress-rule <rule>`, `--suppressions-location <path>`,
`--prune-suppressions` and `--pass-on-unpruned-suppressions`;
`lib/services/suppressions-service.js` keeps them in `eslint-suppressions.json`
(`DEFAULT_SUPPRESSIONS_FILENAME`) as `{ file: { rule: { count } } }`. Only errors
(severity 2) are suppressed. A file whose count for a rule rises above its entry reports
all of that rule's errors in it. When a count falls, `lib/cli.js` exits with code 2 ("There
are suppressions left that do not occur anymore…") until `--prune-suppressions` lowers the
entry, so the file only shrinks. `--suppress-all` cannot be combined with
`--suppress-rule` or `--prune-suppressions`, and none of them works on piped input.

**CI tiers** (`docs/testing/ci.md`): the push tier (`ci.yml`: every `check:*`, lint,
`typecheck:all`, `test:all` in four shards; `web.yml`: one sparse build, `check-web-build`,
the push E2E set on Chromium in sixteen shards), the release suites started by hand (`full.yml`, `release-lite.yml`, `release-sites.yml`:
three browsers on three systems, visual diff, UI sweep, Lighthouse, axe-core, site modes,
desktop), and the release gate (`release-gate.yml`, which only looks their runs up). CI has never run: nothing has been
pushed.

## 2. Layout and layers

| Concern                     | Where it lives                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Document models             | `packages/docs-core` (Tiptap schema, DOCX glue), `music-core`, `audio-core`, `scene3d-core`, the artboard model layer (`packages/artboard/src/model.ts` and the modules `check:core-env` follows from it), `apps/svg/src/model`, `packages/image-editor/src/doc.ts`; Sheets keeps its model in Univer plus `xlsx-gateway`                                                                                                                                                      |
| Format import and export    | the engines (`docx-engine`, `pptx-engine`, `pptx-render`, `pptx-ops`, `xlsx-gateway`, `xlsx-wasm`, `pdf2docx`, `html2docx`, `file-parse`, `font-metrics`, `zip-gate`); `markdown-docx`, `ooxml-repair`, `office-convert` (LibreOffice in WebAssembly), `pdf-text`, `pptx-artboard`; readers `ebook`, `djvu`, `viewer-*`; exporters inside editors (`packages/artboard/src/export/`, `apps/docs/src/web/pdf-export/`, `apps/svg/src/io/`, `packages/image-editor/src/formats/`) |
| Persistence                 | IndexedDB in `packages/platform/src/storage.ts` and `apps/web/src/lib/offline-files.ts` (plus `navigator.storage` in `apps/web/src/components/InstallDialog.svelte`); no OPFS; Cache Storage in `apps/web/src/service-worker.ts`; `localStorage` in 54 non-test files across 12 workspaces (section 3.4)                                                                                                                                                                       |
| Service Worker, offline     | `apps/web/src/service-worker.ts`, built by `apps/web/config/service-worker.ts`; `apps/web/src/lib/offline-mode.svelte.ts`                                                                                                                                                                                                                                                                                                                                                      |
| Web Workers                 | 27 worker entry files in 16 workspaces (`git ls-files 'apps/*' 'packages/*' \| grep -E '(\.worker\.(ts\|js)\|worker\.ts\|-worker\.ts)$'`); helpers `@gladoffice/platform/timed-worker`, `worker-task`, `trustedScriptUrl`                                                                                                                                                                                                                                                      |
| UI components               | `packages/ui` (tokens, shared Svelte controls, File menu), `packages/fonts` (FontPicker), `packages/viewer-kit`, and each editor's own components                                                                                                                                                                                                                                                                                                                              |
| Template library            | `packages/templates` (library, validator, search index, schema), rules in `packages/artboard/src/template-rules/`; styles in `packages/stylepick`                                                                                                                                                                                                                                                                                                                              |
| i18n                        | `packages/i18n` (language list, formatting), each editor's dictionaries checked with `satisfies`; zh-TW generated by `tools/zh-tw.mjs`                                                                                                                                                                                                                                                                                                                                         |
| GenOffice code (Apache-2.0) | the eleven engines; GenOffice files elsewhere carry `Modified by GladOffice.` (`packages/{ui,i18n,agent-core,cli,markdown-docx,docs-core}`, `apps/{docs,sheets}`; `docs/spec/architecture.md` › Repository layout); `check:licence-headers` compares with the clone base                                                                                                                                                                                                       |

**The owner's proposed layers on the existing packages.** Packages keep their paths (the
engines must, and the build's chunk rules name paths). A layer is a label per package, held
by a check, not a folder.

| Proposed layer | Existing packages                                                                                                                                                                                                                                                              | Fit                                                                                                                                                                                                                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| core           | the "core packages" of `docs/spec/architecture.md` › Environment-free core packages: `agent-core`, `audio-core`, `bridge-protocol`, `docs-core`, `i18n`, `markdown-docx`, `model-library`, `music-core`, `ooxml-repair`, `pipelines`, `scene3d-core`; the artboard model layer | Fits; `check:core-env` already enforces it                                                                                                                                                                                                                                                                                                       |
| formats        | the engines, `office-convert`, `pdf-text`, `djvu`, `pptx-artboard`                                                                                                                                                                                                             | Partly. The engines are already "core" by the same rule. Core and formats are peers, not a stack: `docs-core` → `docx-engine` and `pptx-render`, `markdown-docx` → `docx-engine`, `pipelines` → `pptx-engine`/`pptx-render`, `music-core` and `ooxml-repair` → `zip-gate` (from `package.json` dependencies). Exporters also live inside editors |
| storage        | `packages/platform/src/storage.ts`                                                                                                                                                                                                                                             | Does not fit as a layer: storage is one module of `platform`, and `localStorage` is used directly in 12 workspaces. A boundary rule fits better (section 6.2)                                                                                                                                                                                    |
| workers        | none                                                                                                                                                                                                                                                                           | Does not fit: worker entries sit next to their feature (27 files, 16 workspaces). A naming and creation rule fits better                                                                                                                                                                                                                         |
| platform       | `packages/platform` (the browser boundary), `ai-web` (BYOK transport), `apps/desktop` (Tauri)                                                                                                                                                                                  | Fits. Core packages may use only the environment-free subpaths listed in `check:core-env` (`audio-core`, `docs-core`, `markdown-docx`, `music-core`, `scene3d-core` and `xlsx-gateway` depend on `@gladoffice/platform` for those)                                                                                                               |
| ui             | `packages/ui`, `fonts`, `viewer-kit`, `viewer-*`, `ebook`, `cutout`, `image-editor`, `music-library`, `artboard` (UI layer), and the apps                                                                                                                                      | Fits as "everything above". `ebook` is a viewer (it depends on `ui`, `fonts`, `viewer-kit`), not a format package                                                                                                                                                                                                                                |

What does not fit any layer: `apps/web` (the composition root), `packages/cli` (a Node host
of the same packages), `packages/artboard` (one package in three layers, held by
`check:layers`), and `templates`/`stylepick` (content and data with a small engine).

A rank check on today's `package.json` dependencies, with core = 0, formats = 1,
platform = 2, other packages = 3 and apps = 4, finds 20 upward edges. 18 of them are the
core → formats and core → platform edges above, which are by design. Two are real:
`packages/artboard` depends on the apps `@gladoffice/music` and `@gladoffice/scene3d`. In
shipped source, packages import apps five times:

```bash
rg -n "(from |import\()\s*'@gladoffice/(audio|code|desktop|docs|extension|music|pdf|scene3d|sheets|styles-site|svg|web)(/[^']*)?'" packages \
  -g '!**/tests/**' -g '!*.test.*' -g '!**/dev/**' -g '!**/tools/**' | grep -v 'import type'
# packages/artboard -> music (2), scene3d (1); packages/cli -> code (1), music (3), svg (10)
```

## 3. Counts by workspace

Method. `count.mjs` parses every tracked `.svelte` file with `svelte-eslint-parser` (the
`@typescript-eslint/parser` for scripts) and every `.ts`, `.tsx`, `.js`, `.mjs` and
`.svelte.ts` file with `@typescript-eslint/typescript-estree`, under `apps/*` and
`packages/*`, skipping `.d.ts`, `vendor/`, `generated/`, `dist/` and `fixtures/`: 4,770 own
source files, 2,777 own test files, 301 engine source files, 456 engine test files, no parse
errors. It walks the ESTree and counts node types; comment markers are counted by text.

```bash
node ../tmp/agent-harness/count.mjs > ../tmp/agent-harness/counts.json   # 2 min 14 s
```

"Sync `$state` write" counts the `$effect` and `$effect.pre` calls whose callback assigns
(`=`, `+=`, `++`, …) to a variable or class field declared with `$state(...)` or
`$state.raw(...)` in the same file, outside nested functions and before the first `await`.
Name-based resolution, so a shadowed name can count wrongly; a sample of 26 of the 101
hits were all true positives (for example `apps/sheets/src/chrome/Chrome.svelte:142`, which
resets `activeTab`, and `apps/docs/src/web-svelte/Design.svelte:51`). "onMount load" counts
`onMount` callbacks that are `async` or contain `await`, `fetch(`, `import(` or `.then(`;
"state" those that assign `$state` synchronously. Timers and DOM queries are counted in
components and `.svelte.ts` modules only.

### 3.1 Own code, non-test source

Totals: 642 effects (623 `$effect`, 17 `$effect.pre`, 2 `$effect.root`) in 272 files; 101
of them write `$state` synchronously. The busiest files:
`packages/artboard/src/components/video/Timeline.svelte` (15),
`packages/image-editor/src/ImageEditor.svelte`, `apps/music/src/ScoreView.svelte`,
`apps/docs/src/web-svelte/Ribbon.svelte` (13 each), `apps/web/src/App.svelte` (12).

| Workspace                                                                                                                                                                                                                    | .svelte | .svelte.ts | $effect | .pre   | .root | sync $state write | onMount (load/state) | timers (timeout/interval/rAF/microtask) | DOM queries | {@html} | svelte-ignore | eslint-disable | @ts-expect-error | non-null ! | as unknown as | TODO-like | fetch  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------- | ------- | ------ | ----- | ----------------- | -------------------- | --------------------------------------- | ----------- | ------- | ------------- | -------------- | ---------------- | ---------- | ------------- | --------- | ------ |
| `packages/artboard`                                                                                                                                                                                                          | 188     | 17         | 159     | 6      | 0     | 29                | 0 (0/0)              | 12/6/7/1                                | 22          | 15      | 14            | 1              | 1                | 2507       | 74            | 3         | 9      |
| `apps/docs`                                                                                                                                                                                                                  | 112     | 30         | 139     | 6      | 1     | 23                | 30 (3/3)             | 9/2/6/0                                 | 70          | 8       | 28            | 1              | 0                | 159        | 11            | 0         | 2      |
| `apps/web`                                                                                                                                                                                                                   | 41      | 18         | 60      | 0      | 0     | 15                | 0 (0/0)              | 10/1/4/2                                | 24          | 49      | 7             | 0              | 0                | 116        | 7             | 0         | 8      |
| `apps/pdf`                                                                                                                                                                                                                   | 105     | 1          | 58      | 0      | 0     | 14                | 4 (1/0)              | 6/0/0/1                                 | 14          | 0       | 32            | 0              | 0                | 391        | 97            | 0         | 1      |
| `packages/image-editor`                                                                                                                                                                                                      | 52      | 16         | 42      | 1      | 0     | 3                 | 0 (0/0)              | 6/4/5/0                                 | 3           | 0       | 23            | 1              | 0                | 887        | 8             | 0         | 2      |
| `apps/music`                                                                                                                                                                                                                 | 11      | 3          | 29      | 1      | 1     | 5                 | 0 (0/0)              | 3/2/5/1                                 | 21          | 1       | 9             | 0              | 0                | 269        | 2             | 0         | 2      |
| `apps/svg`                                                                                                                                                                                                                   | 36      | 5          | 27      | 2      | 0     | 4                 | 0 (0/0)              | 0/0/5/0                                 | 2           | 2       | 26            | 1              | 0                | 185        | 7             | 0         | 0      |
| `apps/scene3d`                                                                                                                                                                                                               | 18      | 4          | 21      | 0      | 0     | 1                 | 0 (0/0)              | 4/0/0/3                                 | 18          | 0       | 6             | 0              | 0                | 41         | 3             | 0         | 3      |
| `apps/sheets`                                                                                                                                                                                                                | 40      | 2          | 19      | 0      | 0     | 2                 | 0 (0/0)              | 1/1/1/0                                 | 4           | 16      | 11            | 2              | 0                | 147        | 132           | 4         | 0      |
| `packages/ui`                                                                                                                                                                                                                | 17      | 2          | 14      | 0      | 0     | 0                 | 1 (0/0)              | 2/0/2/1                                 | 11          | 5       | 4             | 0              | 0                | 17         | 2             | 0         | 1      |
| `apps/code`                                                                                                                                                                                                                  | 1       | 1          | 10      | 1      | 0     | 1                 | 1 (0/0)              | 1/0/0/0                                 | 3           | 0       | 0             | 1              | 0                | 44         | 1             | 0         | 0      |
| `apps/audio`                                                                                                                                                                                                                 | 6       | 2          | 9       | 0      | 0     | 0                 | 3 (0/0)              | 2/2/1/0                                 | 10          | 0       | 7             | 0              | 0                | 14         | 1             | 0         | 0      |
| `packages/music-library`                                                                                                                                                                                                     | 3       | 2          | 9       | 0      | 0     | 1                 | 1 (0/0)              | 1/0/0/0                                 | 4           | 0       | 1             | 0              | 0                | 165        | 0             | 0         | 2      |
| `packages/cutout`                                                                                                                                                                                                            | 1       | 0          | 8       | 0      | 0     | 1                 | 0 (0/0)              | 0/0/0/0                                 | 2           | 0       | 0             | 0              | 0                | 41         | 0             | 0         | 0      |
| `packages/ai-web`                                                                                                                                                                                                            | 5       | 0          | 5       | 0      | 0     | 2                 | 1 (0/0)              | 1/0/0/0                                 | 0           | 0       | 1             | 2              | 0                | 44         | 2             | 0         | 0      |
| `apps/styles-site`                                                                                                                                                                                                           | 9       | 1          | 4       | 0      | 0     | 0                 | 4 (3/1)              | 4/0/0/0                                 | 5           | 0       | 3             | 0              | 0                | 123        | 3             | 0         | 8      |
| `packages/fonts`                                                                                                                                                                                                             | 1       | 0          | 4       | 0      | 0     | 0                 | 0 (0/0)              | 1/0/0/0                                 | 0           | 0       | 0             | 0              | 0                | 25         | 3             | 0         | 4      |
| `packages/viewer-cad`                                                                                                                                                                                                        | 2       | 2          | 3       | 0      | 0     | 0                 | 0 (0/0)              | 0/0/0/0                                 | 2           | 1       | 1             | 0              | 0                | 94         | 0             | 0         | 0      |
| `packages/ebook`                                                                                                                                                                                                             | 2       | 1          | 1       | 0      | 0     | 0                 | 1 (1/0)              | 2/1/0/0                                 | 1           | 0       | 2             | 0              | 0                | 62         | 1             | 0         | 3      |
| `packages/viewer-paged`                                                                                                                                                                                                      | 2       | 1          | 1       | 0      | 0     | 0                 | 0 (0/0)              | 0/0/0/0                                 | 0           | 0       | 0             | 0              | 0                | 43         | 1             | 0         | 0      |
| `packages/viewer-video`                                                                                                                                                                                                      | 1       | 1          | 1       | 0      | 0     | 0                 | 0 (0/0)              | 0/0/0/0                                 | 1           | 0       | 0             | 1              | 0                | 4          | 0             | 0         | 0      |
| `packages/viewer-{archive,calendar,email,font,hex,kit,model,notebook}`                                                                                                                                                       | 10      | 8          | 0       | 0      | 0     | 0                 | 1 (0/0)              | 0/0/0/0                                 | 3           | 1       | 3             | 8              | 0                | 169        | 0             | 0         | 0      |
| `packages/music-core`                                                                                                                                                                                                        | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 0              | 0                | 2887       | 7             | 0         | 0      |
| `packages/scene3d-core`                                                                                                                                                                                                      | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 0              | 0                | 903        | 13            | 0         | 0      |
| `packages/cli`                                                                                                                                                                                                               | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 1              | 0                | 316        | 18            | 1         | 0      |
| `packages/stylepick`                                                                                                                                                                                                         | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 0              | 0                | 270        | 23            | 0         | 1      |
| `packages/docs-core`                                                                                                                                                                                                         | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 3              | 0                | 263        | 20            | 1         | 0      |
| `packages/pptx-artboard`                                                                                                                                                                                                     | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 0              | 0                | 245        | 10            | 0         | 1      |
| `packages/djvu`                                                                                                                                                                                                              | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 0              | 0                | 218        | 0             | 0         | 0      |
| other own packages (`agent-core`, `audio-core`, `bridge-protocol`, `i18n`, `markdown-docx`, `model-library`, `office-convert`, `ooxml-repair`, `pdf-text`, `pipelines`, `platform`, `templates`), `apps/{desktop,extension}` | 0       | 0          | 0       | 0      | 0     | 0                 | —                    | —                                       | —           | 0       | 0             | 3              | 0                | 364        | 14            | 0         | 15     |
| **Own total**                                                                                                                                                                                                                | **663** | **117**    | **623** | **17** | **2** | **101**           | **47 (8/4)**         | **65/19/36/9**                          | **220**     | **98**  | **178**       | **25**         | **1**            | **11,013** | **460**       | **9**     | **62** |

Own tests add 21,976 non-null `!`, 851 `as unknown as`, 65 `any`, 6 `$effect.root`, 7
`@ts-expect-error`, 2 `eslint-disable`, 2 TODO-like comments.

Other own totals: `any` 1 in source (ESLint's `no-explicit-any` is off, yet the code avoids
it); `@ts-ignore` 0; `@ts-nocheck` 0; `workaround` comments 0 (`rg -ic workaround apps packages
-g '*.{ts,svelte}'`). Non-null `!` is concentrated where `noUncheckedIndexedAccess` is on
(`music-core` 2,887) and in `artboard` (2,507).

### 3.2 Svelte 4 legacy syntax and stores

All zero in own code and tests, by AST (`LabeledStatement` `$:` in `.svelte`,
`ExportNamedDeclaration` of `let` in `.svelte`, `SvelteElement` named `slot`,
`SvelteDirective` of kind `EventHandler`, `createEventDispatcher` calls, `$$props` and
`$$restProps`) and by text:

```bash
for p in "from 'svelte/store'" createEventDispatcher '\$\$props|\$\$restProps' '<slot\b' '\bon:[a-z]+=' '^\s*export let ' '^\s*\$:'; do
  rg -c "$p" apps packages -g '*.svelte' -g '*.ts' | awk -F: -v p="$p" '{s+=$2} END{print p, s+0}'; done
# 0, 0, 0, 0, 0, 1, 5 - the text hits are not Svelte: an `export let` in a .ts module
# (packages/docs-core/src/pagination-lines/line-boxes.ts) and `$:` object keys in .ts files
```

No `writable`, `readable` or `derived` store from `svelte/store` is used anywhere. Modern
alternatives are in use: 75 `{@attach}` tags, 38 `use:` actions, 359 `createSubscriber` or
`untrack(` calls.

### 3.3 `{@html}`

98 uses in own source, none in engines. Every one passes through `trustedHtml()`
(`@gladoffice/platform/trusted-types`), which funnels the sink into the one Trusted Types
policy and, by its own comment, does not sanitise. By argument:

- 66 constant markup from our own code: icons (`icon(...)`, `ICONS.caret`, `CARET_SVG`,
  `GLYPHS`, `LIBRARY_ICON`, the logo, `githubMark()`, `fileTile(...)`) and the presenter's
  `<style>${ANIMATION_CSS}</style>` (4).
- 32 built from document data by our own serialisers, or passed in as props: Docs page clones and split HTML
  (`apps/docs/src/web-svelte/PagePreview.svelte` ×4, `Docs.svelte`, `PreviewFloatImage.svelte`),
  MathML previews (6, from the equation renderer), chart, connector, shape, embed-placeholder,
  picture-recolour and icon SVG in artboard (9) and Sheets ribbon and dialogs (5), the SVG editor's node markup and preserved
  `<defs>` (`apps/svg/src/components/CanvasStage/CanvasNode.svelte`, `SceneDefs.svelte`;
  `apps/svg/src/io/svg-preserve.ts` filters imported SVG), the CAD viewer's layers
  (`packages/viewer-cad/src/CadView.svelte`), the notebook viewer
  (`packages/viewer-notebook/src/NotebookView.svelte`, sanitised with DOMPurify in
  `render.ts`), `GalleryFrame`'s and `MenuSelect`'s icon props.

The list with lines is `lists.html` in `counts.json`. Whether each of the 32 is safe needs a
per-site review; `svelte/no-at-html-tags` is off repository-wide, so no review is forced
today.

### 3.4 Other patterns

- **`localStorage`** in 54 non-test files: artboard 10, apps/web 9, apps/docs 9, apps/pdf 8,
  apps/sheets 4, apps/music 4, ui 3, docs-core 2, styles-site 2, ebook, ai-web, apps/svg 1
  each (`rg -l '\blocalStorage\b' apps packages -g '*.{ts,svelte}' -g '!**/tests/**' -g '!**/*.test.*' -g '!**/vendor/**'`).
- **Network calls** in own shipped source: 62 `fetch` calls by AST (identifier `fetch` or
  `window`/`globalThis`/`self.fetch`; `lists.network`), no `XMLHttpRequest`, `WebSocket`,
  `EventSource` or `sendBeacon`; `ai-web` reaches providers through an injected
  `providerFetch()` (`packages/ai-web/src/settings.ts`). Each `fetch` reads our own origin or
  a configured asset site (fonts, templates, pictures, the converter, OCR, music library),
  a user-chosen file or URL after the user's action (`packages/artboard/src/media/linked.ts`,
  `packages/ui/src/linked-picture.ts`), or runs in a build tool
  (`packages/templates/tools/**`, `apps/desktop/scripts/smoke.mjs`,
  `packages/stylepick/tools/prompts/google-fonts.ts`). No external `<script>` or CDN URL
  is loaded. Literal hosts in shipped own source are XML namespaces, help and licence
  links, `localhost`, `example.com` placeholders and the BYOK provider endpoints
  (`api.openai.com`, `api.anthropic.com`, `generativelanguage.googleapis.com`,
  `openrouter.ai`, `api.deepseek.com`). The rule "no third-party requests" is held at run
  time by `e2e/web/remote-content-privacy.spec.ts`, `paste-privacy.spec.ts` and
  `preview-privacy.spec.ts`; the CSP's `connect-src` allows `https:` (for BYOK), so the
  header does not hold it.
- **Hard-coded UI text, colours and spacing** (`ui-literals.mjs`, Svelte components, tests
  left out). Template text nodes with two or more letters: 33, all units, symbols or the
  brand (`px` ×10, `pt` ×6, `HEX`, `mm`, `in`, `DPI`, `LaTeX`, `AaBbCcYyZz`, `GladOffice`,
  `pizz.`, `arco`, `SHA-256:`); literal `aria-label`/`title`/`placeholder`/`alt`: 7. Strings
  set from scripts (toasts, menus built in TypeScript) are not measured. The i18n discipline
  holds: every UI string has a key, and `satisfies` makes a missing key a type error.
  `check:theme-colors` passes on 728 stylesheets and Svelte files; it does not read markup
  attributes (11 colour literals, e.g. `fill="#…"`) or script strings in components (107,
  mostly document colours such as default fills, which the rule allows). Spacing in
  `<style>` blocks: 448 `margin`/`padding`/`gap` declarations with a pixel length against 165
  that use `var(--space-*)`; no rule requires the spacing tokens today.

### 3.5 Upstream engines (baseline only, never cleaned)

| Engine                  | source lines | any | non-null ! | as unknown as | eslint-disable | @ts-expect-error | @ts-nocheck | TODO-like |
| ----------------------- | ------------ | --- | ---------- | ------------- | -------------- | ---------------- | ----------- | --------- |
| `packages/docx-engine`  | 32,235       | 0   | 132        | 4             | 2              | 0                | 0           | 0         |
| `packages/pptx-engine`  | 24,416       | 132 | 281        | 2             | 1              | 0                | 0           | 0         |
| `packages/pptx-render`  | 11,349       | 0   | 301        | 1             | 2              | 0                | 0           | 0         |
| `packages/pptx-ops`     | 5,190        | 0   | 40         | 0             | 1              | 0                | 0           | 0         |
| `packages/xlsx-gateway` | 23,177       | 0   | 112        | 0             | 1              | 0                | 0           | 5         |
| `packages/xlsx-wasm`    | 1,039        | 0   | 0          | 1             | 0              | 0                | 0           | 0         |
| `packages/pdf2docx`     | 21,392       | 0   | 640        | 0             | 1              | 0                | 0           | 0         |
| `packages/html2docx`    | 9,928        | 27  | 2          | 0             | 0              | 0                | 11          | 0         |
| `packages/file-parse`   | 1,295        | 7   | 0          | 0             | 0              | 1                | 0           | 0         |
| `packages/font-metrics` | 850          | 0   | 6          | 0             | 0              | 0                | 0           | 0         |
| `packages/zip-gate`     | 345          | 0   | 0          | 1             | 0              | 0                | 0           | 0         |

The engines have no Svelte, no effects and no `{@html}`.

### 3.6 What ESLint does not see today

The Svelte rules apply only to `.svelte` files under `packages/{artboard,ui,fonts,ai-web}`
and `apps/{sheets,docs,pdf}`. The other 199 components (`apps/web`, `apps/svg`,
`apps/music`, `apps/scene3d`, `apps/audio`, `apps/code`, `apps/styles-site`,
`packages/image-editor`, `cutout`, `ebook`, `music-library` and every `viewer-*`) are not
linted at all: `bunx eslint apps/web/src/components/Notices.svelte` prints "File ignored
because no matching configuration was supplied".

Linting all 669 components with `svelte.configs['flat/recommended']` plus a few stricter
rules (a temporary config, removed afterwards) found:

| Rule                                                                   | Linted today | Not linted today |
| ---------------------------------------------------------------------- | -----------: | ---------------: |
| `svelte/no-add-event-listener` (not in recommended)                    |          141 |               73 |
| `svelte/require-each-key` (off in the repo)                            |          103 |                0 |
| `svelte/no-at-html-tags` (off in the repo)                             |           44 |               53 |
| `svelte/prefer-svelte-reactivity` (off in the repo)                    |           22 |               24 |
| `svelte/no-useless-children-snippet` (off in the repo)                 |           24 |                0 |
| `svelte/no-top-level-browser-globals` (not in recommended)             |           15 |                7 |
| `svelte/no-unused-svelte-ignore` (recommended)                         |            1 |               14 |
| `svelte/no-target-blank` (not in recommended)                          |            0 |                5 |
| `@typescript-eslint/no-unused-vars`                                    |            0 |                4 |
| `no-useless-assignment`                                                |            0 |                3 |
| `no-undef` (DOM type names `ParentNode`, `VideoFrameCallbackMetadata`) |            0 |                2 |
| `svelte/prefer-writable-derived` (recommended)                         |            0 |                1 |
| `svelte/no-dom-manipulating` (recommended)                             |            0 |                1 |
| `svelte/no-useless-mustaches`                                          |            1 |                1 |

So extending the existing configuration to every component adds 26 errors of rules that
are already on (unused variables in `apps/music` and `apps/scene3d`, a writable-derived
candidate in `apps/svg/src/components/PropertiesPanel/FontField.svelte:33`, …). The five
`no-target-blank` hits are the About dialog's links (`apps/web/src/components/AboutDialog.svelte:123`
and four more) with `rel="noopener"` where `AGENTS.md` asks for `rel="noopener noreferrer"`.

`svelte/prefer-writable-derived` exists and is recommended, but it only matches an effect
whose body is exactly one `x = …` statement on a `$state` variable
(`node_modules/eslint-plugin-svelte/lib/rules/prefer-writable-derived.js`,
`isValidFunctionArgument`): it catches 1 of the 101 effects that write `$state`
synchronously.

## 4. Module graph

The repository's own tools cover the graph; no new dependency is needed.

| Command                  | Result on `next`                                                                                 |  Time |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ----: |
| `bun run check:imports`  | no relative import leaves its workspace (342 allow-listed, each with a reason)                   | 3.5 s |
| `bun run check:cycles`   | package cycles in shipped source: 0 (`KNOWN_CYCLE_EDGES` empty)                                  | 3.5 s |
| `bun run check:layers`   | the artboard's lower exports reach no UI root; consumers use only them (3 test imports reported) | 8.5 s |
| `bun run check:core-env` | 22 core packages and the artboard model layer are free of browser and UI dependencies            | see 5 |

What they do not check, from sections 2 and 3:

1. Packages importing apps: 5 import sites (artboard → `@gladoffice/music`,
   `@gladoffice/scene3d`; cli → `code`, `music`, `svg`). The documented rule covers apps
   importing apps only.
2. A layer rank between non-core packages (for example `ui` must not import an editor
   package). Not violated today as far as the manifests show, but not held.
3. `localStorage` and IndexedDB outside `platform`.

`dependency-cruiser` is not needed: these three fit into `tools/check-imports.mjs`, which
already parses every import form (static, dynamic, `vi.mock`, globs, CSS `@import`).

## 5. Quality gates today

There is no single command. The local gate is `bun run test:affected` (prints the plan;
`-- --run` runs it), which runs the unit tests and typechecks of touched workspaces and
their dependents, `check:theme-colors` when CSS changed, `check:english-comments` and touched
tools' tests. It does **not** run `lint`, `check:imports`, `check:cycles`, `check:file-size`
or `check:duplicates`. The push tier runs every guard.

Light guards, measured one at a time on 2026-11-18 at load 25-30 (20 threads, other agents'
builds and E2E running), in a fresh worktree:

| Command                  | Result                                                                                                                  |  Time |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ----: |
| `check:theme-colors`     | pass (728 files)                                                                                                        | 2.1 s |
| `check:file-size`        | pass (7,556 files, 51 allow-listed)                                                                                     | 0.8 s |
| `check:english-comments` | pass                                                                                                                    | 1.5 s |
| `check:imports`          | pass                                                                                                                    | 3.5 s |
| `check:cycles`           | pass (0)                                                                                                                | 3.5 s |
| `check:layers`           | pass                                                                                                                    | 8.5 s |
| `check:binaries`         | pass (no changed binaries)                                                                                              | 0.6 s |
| `check:licence-headers`  | pass (9,095 files)                                                                                                      | 1.4 s |
| `check:coverage-map`     | pass (4,555 commands: 4,413 covered, 3 partial, 139 exempt)                                                             | 0.2 s |
| `check:asset-sources`    | pass                                                                                                                    | 3.1 s |
| `check:skill-version`    | pass                                                                                                                    | 0.2 s |
| `format:check`           | pass (no changed files)                                                                                                 | 0.3 s |
| `licenses`               | pass (594 production licences)                                                                                          | 0.2 s |
| `check:core-env`         | fails with `ENOENT packages/fonts/hosted/manifest.json` until `bun run assets:fetch` has run in the worktree; then pass |   2 s |

Heavy gates, each under `flock ../tmp/build.lock`, started only below load 30, with
`TMPDIR=~/.cache/gladoffice-e2e-tmp` (script `../tmp/agent-harness/heavy.sh`):

| Command                                                 | Result                                      |  Time | Load at start |
| ------------------------------------------------------- | ------------------------------------------- | ----: | ------------: |
| `check:core-env` (after `assets:fetch`)                 | pass                                        |   2 s |            33 |
| `bunx eslint . --no-cache`                              | **fails: 9 errors, 1 warning**              | 479 s |            30 |
| `bun run lint`, empty cache (first run in the worktree) | same                                        | 518 s |            29 |
| `bun run lint`, warm cache                              | same                                        |  57 s |            30 |
| `check:duplicates`                                      | pass                                        | 177 s |            16 |
| `check:dead-code`                                       | pass                                        | 203 s |            20 |
| `test:affected` (plan only, no change against `next`)   | prints the plan                             |   1 s |            24 |
| `typecheck:all`                                         | pass (every workspace 0 errors, 0 warnings) | 289 s |             3 |

`typecheck:all` ran on a quiet machine; `docs/testing/ci.md` measured 750 s at load 20-50, so
expect 5-13 minutes. The load column is read just before each step took the lock.

`lint` is the only failing gate on `be8b9665f0`, and the failures are still on
`next` at `70c940f0bb` (no later commit touches these files). All come from commits of
2026-11-18, which suggests that lint is not part of the routine local check
(`test:affected` does not run it):

- `packages/ui/src/convert-map-core.js:51,53,137,148`: `no-undef` for `getComputedStyle`,
  `document`, `addEventListener`, `removeEventListener` (a browser `.js` file under the
  Node globals block);
- `packages/cutout/tests/look.test.ts:30,31`: `no-regex-spaces`;
- `packages/ui/src/svelte/GalleryFrame.svelte:115`: `svelte/no-useless-mustaches`;
- `packages/ui/src/svelte/MenuBar.svelte:157`: `svelte/no-unused-svelte-ignore`;
- `packages/viewer-cad/tests/view.test.ts:17`: `@typescript-eslint/no-unused-vars`;
- warning: `react-hooks/exhaustive-deps` at `apps/sheets/src/renderer/App.tsx:531`.

Every other gate passes: the light guards, `check:core-env`, `check:duplicates`,
`check:dead-code` and `typecheck:all`.

`test:all` was not run (about 20 minutes on all 20 threads; the sum of Vitest durations was
1,115-1,256 s on 2026-11-14, `docs/testing/ci.md` › Push tier budget). E2E was not run:
the push set is about 900 tests and 82 minutes of test time, run in sixteen CI shards.

## 6. Proposal

Priorities: **P1** in the first harness change after the Alpha release, **P2** soon after,
**P3** when there is time.

### 6.1 Layer map and boundary rules (P1)

Keep folders. Add a `LAYERS` table to `tools/check-imports.mjs` (one entry per workspace:
`core`, `format`, `platform`, `ui`, `editor`, `app`, `tool`) and a `--boundaries` mode run
by `check:imports`:

1. A package never imports an app (`apps/*`). Baseline: the 5 sites of section 4, as known
   edges in the style of `KNOWN_CYCLE_EDGES`; artboard's move behind host capabilities, the
   CLI's through package exports of the code it needs.
2. `core` and `format` import only `core`, `format` and the environment-free subpaths
   `check:core-env` lists (unchanged).
3. `ui` (`packages/ui`, `fonts`, `viewer-kit`) imports no editor or app.
4. `localStorage`, `sessionStorage` and `indexedDB` only in `packages/platform` (a
   `settings`/`storage` subpath) and the shell's offline module; the 54 files are baseline.
   Count with an AST check (`Identifier` and `globalThis.x`), as `check:core-env` does.
5. A worker is created only through `@gladoffice/platform/worker-task` or
   `timed-worker` (or `trustedScriptUrl`), so its URL passes the policy.

### 6.2 Patterns to forbid

| Pattern                                                                                   |               Today (own source) | Rule                                                                                                                             | Engines                              |
| ----------------------------------------------------------------------------------------- | -------------------------------: | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `$effect`, `$effect.pre`                                                                  |                              640 | zero in new code; ratchet                                                                                                        | n/a                                  |
| `$effect.root`                                                                            |                                2 | same, allowed inside the reactivity helpers                                                                                      | n/a                                  |
| Svelte 4 syntax (`$:`, `export let`, `<slot>`, `on:`, `createEventDispatcher`, `$$props`) |                                0 | error, no baseline; plus `runes: true` in `apps/web/svelte.config.js`                                                            | n/a                                  |
| `svelte/store` stores                                                                     |                                0 | error                                                                                                                            | n/a                                  |
| `{@html}` without `trustedHtml(...)`                                                      |                                0 | error                                                                                                                            | n/a                                  |
| `{@html trustedHtml(x)}` where `x` is not a known constant                                |                               32 | `svelte/no-at-html-tags` on with a reasoned `eslint-disable-next-line … -- sanitised in <file>`; ratchet                         | n/a                                  |
| `addEventListener` in a component                                                         |                              214 | `svelte/no-add-event-listener`; ratchet; use `on()` from `svelte/events` or an attachment                                        | n/a                                  |
| `document.querySelector` and kin in a component                                           |                              220 | ratchet; use `bind:this` or an attachment                                                                                        | n/a                                  |
| timers in a component                                                                     |                              129 | ratchet; use the scheduling helpers                                                                                              | n/a                                  |
| `onMount` that loads data                                                                 |                                8 | ratchet; load in a `.svelte.ts` store or `{#await}`                                                                              | n/a                                  |
| `target="_blank"` without `rel="noopener noreferrer"`                                     |                                5 | `svelte/no-target-blank` with `allowReferrer: false`                                                                             | n/a                                  |
| `as unknown as`                                                                           |                              460 | ratchet                                                                                                                          | baseline only                        |
| `@ts-ignore`, `@ts-nocheck`                                                               |                                0 | error (`@typescript-eslint/ban-ts-comment` is on through `recommended`; keep it)                                                 | html2docx exempt (existing override) |
| `eslint-disable` without a `-- reason`                                                    | 14 of 25 own (8 more in engines) | `@eslint-community/eslint-comments/require-description` would need a new dependency; instead a text check in the baseline script | baseline only                        |
| packages importing apps                                                                   |                                5 | 6.1 rule 1                                                                                                                       | n/a                                  |
| direct storage globals                                                                    |                         54 files | 6.1 rule 4                                                                                                                       | n/a                                  |
| `fetch` to a literal foreign origin                                                       |                  0 outside tools | text check: a `fetch(` whose first argument is a string literal with another host fails, except listed BYOK endpoints            | n/a                                  |

Non-null `!` (11,013) is not worth forbidding: most of it sits where
`noUncheckedIndexedAccess` is on and stands for a checked index. Prefer enabling
`noUncheckedIndexedAccess` workspace by workspace (P3).

### 6.3 Custom ESLint rules

All but the last two are `no-restricted-syntax` selectors on the existing parsers; each was
checked against the installed `svelte-eslint-parser` with a temporary component (the
selector reported exactly the expected lines and nothing else):

| Rule                                | Selector or approach                                                                                                                                                                                                                                                            | Files                                                                |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| no `$effect`                        | `CallExpression[callee.name='$effect']`                                                                                                                                                                                                                                         | `**/*.svelte`, `**/*.svelte.{ts,js}`, minus the helper directories   |
| no `$effect.pre` / `.root`          | `CallExpression[callee.object.name='$effect'][callee.property.name=/^(pre\|root)$/]`                                                                                                                                                                                            | same                                                                 |
| `{@html}` through the policy        | `SvelteMustacheTag[kind='raw']:not(:has(> CallExpression.expression[callee.name='trustedHtml']))`                                                                                                                                                                               | `**/*.svelte`                                                        |
| no `on:` directive                  | `SvelteDirective[kind='EventHandler']`                                                                                                                                                                                                                                          | `**/*.svelte` (also a compile error under forced runes)              |
| no `<slot>`                         | `SvelteElement[name.name='slot']`                                                                                                                                                                                                                                               | `**/*.svelte`                                                        |
| no stores                           | `no-restricted-imports` of `svelte/store`                                                                                                                                                                                                                                       | everywhere                                                           |
| no storage globals outside platform | `no-restricted-globals` for `localStorage`, `sessionStorage`, `indexedDB` plus `MemberExpression[object.name=/^(window\|globalThis\|self)$/][property.name=/^(localStorage\|sessionStorage\|indexedDB)$/]`                                                                      | own code minus `packages/platform`, the offline module               |
| no DOM query in components          | `CallExpression[callee.property.name=/^(querySelector(All)?\|getElementById\|getElementsBy(ClassName\|TagName))$/]`                                                                                                                                                             | `**/*.svelte`, `**/*.svelte.ts`                                      |
| no raw timers in components         | `CallExpression[callee.name=/^(setTimeout\|setInterval\|requestAnimationFrame\|queueMicrotask)$/]` and the `window.`/`globalThis.` forms                                                                                                                                        | same, minus the scheduling helpers                                   |
| effect writes `$state`              | a local plugin rule (`tools/eslint-rules/effect-writes-state.mjs`): in an `$effect` callback, an assignment before the first `await`, outside nested functions, to a variable whose scope definition is `$state(...)`, using `context.sourceCode.scopeManager` instead of names | only useful while effects remain; it ranks the baseline for clean-up |
| `onMount` loads data                | a local rule: `onMount` callback that is `async` or contains `await`, `fetch(` or `import(`                                                                                                                                                                                     | `**/*.svelte`                                                        |

The first rule is already covered by the owner's zero tolerance; the "writes `$state`"
rule is a report for clean-up order, not a gate. ESLint's `no-restricted-syntax` gives every
selector the same rule id, so each forbidden pattern gets its own small local rule (or a
separate config block per message) to keep a separate suppression count per pattern.

Config changes in the same step: apply `svelte.configs['flat/recommended']` to every
`**/*.svelte` and `**/*.svelte.{ts,js}` (section 3.6), switch `tseslint.config()` to
`defineConfig()` from `eslint/config`, turn `svelte/no-at-html-tags`,
`svelte/no-target-blank`, `svelte/no-add-event-listener` and
`svelte/no-unused-svelte-ignore` on. Engines keep today's rules; their findings go into the
baseline and are never fixed in place.

### 6.4 Reactivity and scheduling helpers (P1)

Two directories, the only places where the forbidden primitives are allowed:

- `packages/ui/src/reactivity/` (export `@gladoffice/ui/reactivity/*`): attachments and
  small runes helpers that replace the common effect shapes found in the sample: listen to
  an event while mounted (`on()` from `svelte/events` inside an attachment), observe size
  (`ResizeObserver` attachment), focus on open, sync a prop into local editable state (the
  writable `$derived` pattern, Svelte 5.25+), and `createSubscriber` wrappers for outside
  sources (media queries, the editor store). It reuses what exists before adding:
  `packages/ui/src/{in-view,popover-dismiss,use-dismissable-popover,editable-target}.ts` and
  `svelte/reactivity/window` (already shipped with Svelte 5.57).
- `packages/platform/src/schedule/` (export `@gladoffice/platform/schedule`): `nextFrame`,
  `afterPaint`, `debounce`/`throttle` bound to an `AbortSignal`, idle work, next to the
  existing `yield-to-main.ts` and `timed-worker.ts`. Environment-free so core packages may
  use it.

Both directories are excluded from the effect and timer rules and have their own unit tests.
`check:duplicates` keeps copies from growing elsewhere.

### 6.5 Ratchet design

Use **ESLint bulk suppressions** for every rule ESLint expresses (sections 6.2, 6.3): one
`eslint-suppressions.json` at the root, created once with `--suppress-rule` per rule (not
`--suppress-all`, so an unrelated existing error is not swallowed). ESLint itself refuses a
rising count and exits 2 on a falling one until `--prune-suppressions`, so the file only
shrinks; nothing to write.

Use **one small script** (`tools/check-ratchet.mjs`, modelled on `tools/check-file-size.mjs`
and its allow-list) for counts ESLint cannot see or should not own: package → app imports and
storage globals if they stay in `check-imports`, `eslint-disable` lines without a reason,
`as unknown as` in engines, the `runes` legacy-mode count. Baseline in
`tools/ratchet-baseline.json`, per file and metric; `--update` only lowers it.

Both: a baseline entry for an upstream engine file is permanent unless upstream changes it.

### 6.6 `verify` and `verify:fast`

| Script                                | Composition                                                                                                                                                                                                                                                                                                                                      |                                                                                                                                                 Estimated time (local, load 20-30) |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: |
| `verify:fast` (pre-commit)            | on staged files only: `prettier --check`, `eslint --cache` with the suppressions, `check:english-comments`, `check:file-size`, `check:theme-colors` when CSS is staged, `check:licence-headers`; on the import graph: `check:imports` + `--cycles` + `--layers` (one run of `check-imports.mjs`, 3.5-8.5 s; skipped when no import line changed) |                                                                                                                                                                             3-10 s |
| `verify` (before merging into `next`) | `test:affected --run` plus lint of the affected workspaces, every light guard (25 s in all), `check:core-env`, `check:coverage-map`, `check:duplicates`, `check:dead-code`                                                                                                                                                                       | 9-25 min: affected tests and typechecks (1-10 min), lint with a warm cache (1 min), guards (25 s), duplicates (3 min), dead code (3.5 min); full `typecheck:all` alone is 5-13 min |
| CI push tier                          | unchanged                                                                                                                                                                                                                                                                                                                                        |                                                                                                                                                                          unchanged |

`verify` is one `tools/verify.mjs` that runs the pieces in order, stops at the first failure,
prints one line per step with its time, and takes the shared lock for the heavy steps.

### 6.7 Hooks

- **pre-commit** (owner: staged files only, a few seconds): `verify:fast`. Installed by a
  `prepare`-free script (`bun run hooks:install` writing `.git/hooks/pre-commit`, chaining the
  existing `post-commit`/`post-merge` status hooks), since a worktree shares the main
  checkout's hooks directory. No new dependency (no husky, no lefthook).
- **pre-push**: refuse every push (`AGENTS.md`: never push) unless the owner sets
  `GLADOFFICE_ALLOW_PUSH=1`.
- **Claude Code**: a `PreToolUse` hook on `git commit` that runs `verify:fast`, and a
  `Stop`-time reminder to run `verify` when `apps/` or `packages/` changed. Configuration
  only; the owner approves it like an `AGENTS.md` change.

### 6.8 Runtime verification scenarios (P2)

Reuse the coverage map (`docs/testing/coverage/*.json`, 4,555 commands, 16 areas, guarded by
`check:coverage-map`) as the feature map instead of a new list. Add per area a short
`scenarios` list for agents: the three to five user flows that touch most commands
(open → edit → save → reopen; undo across an AI edit; export in both themes; offline
reopen). Each scenario names existing E2E specs, so `test:affected` can print "run these
scenarios" for a touched area. Plus one cross-cutting runtime guard per owner rule that is
not a static check: no outside request (the privacy specs), theme parity (visual diff), and
no console error during a flow (a fixture in the Playwright config).

### 6.9 Property tests (P3)

`fast-check` is not installed. It would pay for itself on round-trips where the input
space is large and the code is ours: `.gladmusic` read/write and the music op catalogue,
artboard op catalogue invariants (apply then undo restores the document), `escape`/`base64`/
`part-path` in `platform`, the safe expression evaluator (`@gladoffice/platform/expression`),
the OOXML repair. It is a `devDependency` (MIT, no runtime code shipped), so the licence and
bundle checks are unaffected. Start with two suites and a fixed seed in CI; do not apply
it to engines.

### 6.10 `AGENTS.md` rules: checks or prose

| Rule                                                       | Today                                                          | Proposal                                                                                                            |
| ---------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Never push, never deploy                                   | prose; `tools/check-deploy.mjs` guards deploy scripts          | pre-push hook (6.7)                                                                                                 |
| Engine packages stay upstream                              | `check:licence-headers` (header only); knip skips engines      | add a diff-size report against the clone base per engine file, report-only                                          |
| Spec first, test first                                     | prose; `check:coverage-map` holds the "test" half for commands | stays prose                                                                                                         |
| KISS, reuse, delete; search before a helper                | `check:dead-code`, `check:duplicates`                          | unchanged                                                                                                           |
| No third-party requests                                    | E2E privacy specs                                              | add the literal-origin `fetch` check (6.2)                                                                          |
| Licences, SPDX headers                                     | `check:licence-headers`, `licenses`, `check:asset-sources`     | unchanged                                                                                                           |
| English in tracked files                                   | `check:english-comments`                                       | unchanged                                                                                                           |
| Translations by Codex/Sonnet, zh-TW generated              | prose; zh-TW by `tools/zh-tw.mjs`                              | stays prose (a process rule)                                                                                        |
| Pitfall 1 (imports through exports)                        | `check:imports`                                                | unchanged                                                                                                           |
| Pitfall 2 (no cycles; artboard capabilities)               | `check:cycles`, `check:layers`, capabilities test              | unchanged                                                                                                           |
| Pitfall 3 (shell registry)                                 | tests of `shell-registry.ts`                                   | a check that no other file lists kinds would need care; stays prose                                                 |
| Pitfall 4 (core packages)                                  | `check:core-env`                                               | unchanged                                                                                                           |
| Pitfall 5 (1,000 lines)                                    | `check:file-size`                                              | unchanged                                                                                                           |
| Pitfall 6 (Svelte CSS order on split)                      | visual diff, nightly                                           | stays prose                                                                                                         |
| Pitfall 7 (module split)                                   | prose                                                          | stays prose                                                                                                         |
| Pitfall 8 (locks, `--workers=1`)                           | prose                                                          | `verify` takes the lock itself; a Playwright config default of one worker locally                                   |
| Pitfall 9 (lazy chunk budgets)                             | `check-web-build`                                              | unchanged                                                                                                           |
| Pitfall 10 (test helpers never exports)                    | partly `check:imports`                                         | a check that no `exports` target is under `tests/`, `dev/` or a fixture folder                                      |
| Pitfall 11 (E2E selectors)                                 | prose                                                          | lint `e2e/**` for `locator('.x')` where `x` is a known utility class; low value since Tailwind is gone, stays prose |
| Theme tokens, no raw colours                               | `check:theme-colors`                                           | extend to markup colour attributes (11)                                                                             |
| Theme storage key, two states                              | unit tests                                                     | unchanged                                                                                                           |
| 21 languages, `satisfies`                                  | typecheck                                                      | unchanged                                                                                                           |
| Links to routes (`<a href>`, `plainClick`)                 | prose                                                          | a local lint rule: `onclick` calling the router on a non-`<a>` element; P3                                          |
| External links `target="_blank" rel="noopener noreferrer"` | prose                                                          | `svelte/no-target-blank` (5 hits today)                                                                             |
| AI hidden until configured; AI edits undoable              | E2E and unit tests                                             | unchanged                                                                                                           |
| Brand and internal names                                   | `apps/web/tests/site-pages.test.ts`                            | unchanged                                                                                                           |
| `$effect` zero tolerance (owner, 2026-11-18)               | none                                                           | 6.3 with the ratchet                                                                                                |

What stays prose goes to `docs/agent-harness/`, with `AGENTS.md` keeping a one-screen
index once the owner approves the text.
