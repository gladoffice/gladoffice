<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs React retirement

Audit baseline: `b95f3bfb`, plus read-only inspection of the pending native
`web/mount.ts` and `web-svelte/BrowserDocs.svelte`.

**Status (2026-10-10, `claude/cleanup`): batches 1–4 are done.** `App.tsx`, the
alternate renderer entry (`main.tsx`, `index.html`, `vite.renderer.config.ts`,
`dev:renderer`), the 55 component adapters plus `ListDialogs.tsx` and
`modal-keys.ts`, the orphan helpers, `web/text-bridge.ts` and the Docs manifest
entries `@tiptap/react`, `@tiptap/extensions`, `marked`, `@gladoffice/file-parse` and
`@gladoffice/font-metrics` are deleted. An import walk from `web/index.ts`, every test,
the scripts and the Vitest config reached none of them. The seven-file AI branch
remains, because the shell dock does not yet cover its entry points; see
[docs-legacy-ai-boundary.md](docs-legacy-ai-boundary.md). The `tests/web` harness
still uses the React Vite plugin and was not migrated. Update (2026-10-11): the last
Docs-local TSX files (`renderer/i18n/locale.tsx`, `renderer/components/icons.tsx`,
`web/GladOfficeMark.tsx`) had no importer left and are deleted; Docs code imports the
string tables from `@gladoffice/docs-core/i18n/locale`. The prototype
`web-svelte/Home.svelte` and `CommandBar.svelte` (superseded by `Ribbon.svelte`) are
deleted with their tests. The rest of this file is the original plan.
Paths below are relative to `apps/docs/src` unless otherwise stated.

## Entry and retention boundary

The native route is `web/index.ts` → `web/mount.ts` →
`web-svelte/BrowserDocs.svelte` → `web-svelte/Docs.svelte`. The Docs root and
controller have no Docs-local runtime TSX dependency. Update (2026-10-10): the AI
surfaces are retired too — AI runs in the shell dock and the Ask AI popover is
native Svelte, so the four AI files below are deleted; the list is kept as the
audit record.

Of 65 Docs-local TSX files at the audit baseline, these seven were retained until phase 9b:

- `renderer/components/legacy-ai-surfaces.tsx`
- `renderer/ai/AiPanel.tsx` and `renderer/ai/EditQueueCard.tsx`
- `renderer/components/AiAskPopover.tsx`
- `renderer/i18n/locale.tsx` (including `ControlledLocaleProvider`)
- `renderer/components/icons.tsx` and `web/GladOfficeMark.tsx`

Also retain their AI assets and framework-free helpers. AiPanel imports shared
React `AiComposer`, `Markdown`, `AiScopeQuote`, `AiTypingIndicator` and
`AiPanelSideButton` from `@gladoffice/ui`; deleting Docs adapters does not retire that
shared React surface. Keep `web/host.ts` types and the native host adapter; do not
remove a whole directory based on the old App's imports.

## Deletion batches after the browser gate

1. Delete `renderer/App.tsx`. Its source importers are only the old
   `web/mount.tsx` and `renderer/main.tsx`; no test imports App directly.
   `svelte-legacy-ai-surfaces.test.ts` has a defensive mock of its module path,
   which should instead guard the surviving boundary without keeping App alive.
   The native entry change already replaces `web/mount.tsx`; retain `web/mount.ts`.
2. Retire the unused alternate renderer entry together: `renderer/main.tsx`,
   `renderer/index.html`, `apps/docs/vite.renderer.config.ts`, and the
   `dev:renderer` script in `apps/docs/package.json`. The HTML still names
   `main.tsx`; merely replacing the browser mount leaves this parallel App live.
   Repository search finds `DOCS_RENDERER_URL` only in the config comment and
   `DOCS_DEV_PORT` only in that config, with no shell consumer. Normal repository
   `bun run dev` uses the web shell. If standalone renderer development is retained
   instead, it needs an explicit native host adapter; it must not retain App.
3. Migrate the consumers below, then delete every
   `renderer/components/*.tsx` file except `AiAskPopover.tsx`, `icons.tsx` and
   `legacy-ai-surfaces.tsx`: exactly 55 files at the baseline. Most are temporary
   React-to-Svelte adapters; `ribbon-tabs.tsx` is a legacy command/export barrel,
   and `toast.tsx` is replaced by `web-svelte/ToastHost.svelte`. Preserve adjacent
   `.ts` models such as `ribbon-format-state.ts` and `paragraph-line-spacing.ts`.
4. Remove orphan React helpers: `renderer/system-fonts.ts` (no importers),
   `renderer/use-measurement.ts` (only LengthInput), `renderer/use-stable.ts`,
   `renderer/ui-theme.ts`, and `renderer/components/modal-keys.ts`, after migrating
   the helper tests described below. Keep `system-font-cache.ts`,
   `length-measurement.svelte.ts`, `document-preferences.svelte.ts` and
   `modal-behavior.ts`, which implement the native behavior.

## Consumer migration

There are 53 test files with direct imports from the 55 retiring component files.
Many import pure reexports and need no UI test rewrite. Use the following targets:

| Old entry/export                                                             | Retained target                      |
| ---------------------------------------------------------------------------- | ------------------------------------ |
| `ribbon-tabs`: insert table, shape, image and break actions                  | `renderer/insert-actions.ts`         |
| `ribbon-tabs`: `setParaAttrs`, `toggleParaSpace`, `clearParagraphFormatting` | `renderer/paragraph-actions.ts`      |
| `ribbon-tabs`: paragraph/style application helpers                           | `renderer/style-actions.ts`          |
| `Ribbon`: picture sizing constants and clamp                                 | `renderer/picture-tab-actions.ts`    |
| `Ribbon`: `numberPresetLevels`                                               | `renderer/list-presets.ts`           |
| `FontDialog`: model/selection helpers                                        | `renderer/font-dialog-model.ts`      |
| `PictureDialogs`: `fitCropPreview`                                           | `web-svelte/picture-dialog-model.ts` |
| `TablePropertiesDialog`: values and patches                                  | `renderer/table-dialog-values.ts`    |
| `ListDialogs`: `ListDialogKind`                                              | `renderer/list-dialog-model.ts`      |
| `modal-keys`: `trapTab`, `focusOutsideModal`                                 | `renderer/modal-behavior.ts`         |

`renderer/paragraph-group.ts` still imports `ListDialogKind` through the retiring
ListDialogs wrapper. Repoint that type import even though it adds no runtime React.
For future 9b cleanup, `renderer/shortcuts.ts`, `renderer/style-gallery.ts` and
`renderer/components/translate-langs.ts` also import types through React locale;
use the framework-free locale/i18n definitions when retiring that provider.

Port component assertions to direct Svelte mounts with explicit language/host
props; keep unique document/selection/export assertions. Existing `svelte-*`
suites are the reference harness, not a reason to delete old assertions blindly.
`render-isolation.test.ts` contains React hook-specific tests: replace its behavior
contracts with native stable-editor/lifecycle checks before deleting those hooks.
Move `doc-page-theme.test.ts` onto native preferences, and the hook portion of
`modal-keys-trap.test.ts` onto `Dialog.svelte`. `measurement-units.test.ts` needs the
native length/paragraph/margin/ruler controls rather than `use-measurement`.

`direction.test.ts:361` reads Ribbon.tsx source and expects button JSX no longer
present in the adapter. Replace that assertion with actual Svelte direction-button
DOM checks. Update source-read assertions and defensive mocks as well as imports.
Find the current migration set with:

```bash
rg -n 'components/|ui-theme|use-stable|use-measurement|modal-keys|renderer/App' apps/docs/tests
rg -n 'components/ListDialogs|i18n/locale' apps/docs/src/renderer/paragraph-group.ts apps/docs/src/renderer/{shortcuts,style-gallery}.ts apps/docs/src/renderer/components/translate-langs.ts
```

## Dependency and graph checks

`@tiptap/react` has one source consumer: App.tsx. Remove the Docs manifest dependency
and update the lockfile after App retires. Keep React, ReactDOM, their types and
shared UI dependencies while the seven-file AI branch remains. The Vite React plugin is also imported by
`apps/docs/tests/web/vite.config.ts`; keep it until that harness is retired or
migrated. Do not remove workspace dependencies needed by other editors. Keep the migrated renderer CSS, fonts and browser styles.

There is a second browser-test entry: `apps/docs/tests/web/harness.ts` dynamically
imports `web/index.ts`, while its Vite config installs only `react()`. The native
entry needs Svelte compilation there. Move useful roundtrip assertions into the
central 4174 E2E suite or update that harness deliberately; its old Playwright
config starts a separate server on 4194. This audit did not start that server.

Retirement acceptance criteria:

- `Docs browser entry resolves mount.ts and has no App or React component adapter dependency outside the legacy AI boundary`
- `Docs legacy AI surfaces remain provider-gated and preserve drafts and undoable operations`
- `Docs tests import pure operations and native Svelte controls after React adapters are deleted`
- `Docs has no alternate HTML or development entry that mounts the retired App`
- `Docs production bundle contains no @tiptap/react after root retirement`

The audit traced local static imports and checked repository references. It did
not build a production bundle or run browser tests. Run typechecks, migrated unit
suites, the native browser parity suite and the existing bundle graph/budget checks
after deletion. Do not claim a React-free editor bundle until phase 9b also retires
the AI boundary and its shared React imports.
