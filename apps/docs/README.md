<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/docs

GladOffice Docs: the Word editor (`.docx`, plus Markdown, HTML, text and, through the
office converter, `.doc`, OpenDocument and RTF), a Svelte 5 UI around one Tiptap editor on
`@gladoffice/docx-engine`. The framework-free core (schema, DOCX glue, pagination, AI op
catalog, strings) is `@gladoffice/docs-core`; put code there when the CLI or the shell's
agent dock needs it too.

## Public API

No `exports`: the shell loads `src/web/index.ts` (`mountEditor`; named in
`kindBuild` in `apps/web/src/shell-registry.ts`, read by `apps/web/config/build-env.ts`). `save()` only serializes (`src/web/README.md`).

## Layout

- `src/web/`: the browser entry (`mount.ts`, `host.ts`), Save As, the Markdown session,
  encrypted files, PDF export (`pdf-export/`).
- `src/web-svelte/`: the UI (`BrowserDocs.svelte`, `Ribbon.svelte`, tabs, dialogs, panels);
  `ribbon-tabs.ts`, `docs-dialogs.ts`, `docs-panels.ts` load them on first use.
- `src/renderer/`: the document controller, ribbon and dialog models, HTML import/export,
  fonts (`fonts/`, bundled OFL subsets), the AI agent surface (`ai/`).
- `tests/`: unit tests with `fixtures/`, `encrypted-fixtures/` and `pagination-corpus/`
  (its `docx/` and `meta/` written by `scripts/generate-corpus.ts`).

## Tests

- `bun run --filter @gladoffice/docs test` and `bun run --filter @gladoffice/docs typecheck`
- E2E: `e2e/web/docs-*.spec.ts`, `narrow-docs-dialogs.spec.ts`.

## Rules

- Mixed licence: files from the original Docs app are Apache-2.0 and say `Modified by
GladOffice.` after their SPDX line once changed; new files are Apache-2.0.
- First open: every ribbon tab but Home, the dialogs, the side panels and other
  languages' dictionaries load on use (editors.md, Document › First open).
- `FEATURE_3D` gates the 3D picture commands; `FEATURE_SVG` gates Edit in the SVG Vector
  editor (`link-host.ts`). Theme tokens only; page content never uses chrome tokens.
- Strings live in `@gladoffice/docs-core` (`src/i18n/`); translations come from the
  delegated translators, never from coding agents.

## Spec

[docs/spec/editors.md](../../docs/spec/editors.md) (Document; Docs UI) and `docs/spec/docs-*.md` ([index](../../docs/spec/README.md)).
