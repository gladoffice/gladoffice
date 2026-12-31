<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-kit

The frame every viewer shares: the File row with Open and Save As, the viewer's content
below it, Save As through the viewer's converters, and the viewer's read-only agent
surface. It is not a viewer itself: each format lives in its own `packages/viewer-*`
package (the e-book viewer in `packages/ebook`).

## Public API

One entry, `.` (`src/index.ts`):

- `mountViewer(container, context, kind, open)`: turns a viewer into the shell's
  `EditorHandle`; every viewer's `mountEditor` calls it.
- `Viewer`, `Converter` (a `SaveFormat` with `convert()`), `ViewerReader`: the interfaces a
  viewer implements.
- `baseName(name)`, `renameTo(name, ext)`: file-name helpers for Save As.

## Layout

- `src/frame.svelte.ts`, `src/ViewerTab.svelte`: the tab and its File row.
- `src/agent.ts`: `viewerAgent` (`viewer_info`, `viewer_read`, `viewer_formats`,
  `viewer_convert`, and `viewer_save` where the reader saves parts), loaded with the first agent call, never with the viewer.
- `tests/`: frame and agent tests.

## Tests

- `bun run --filter @gladoffice/viewer-kit test` and `bun run --filter @gladoffice/viewer-kit typecheck`
- E2E: `e2e/web/viewers.spec.ts`, `viewers-ai.spec.ts`, `file-menu-actions.spec.ts`.

## Rules

- A viewer never changes its file, except the hex viewer; a conversion is a new file the shell's
  export writes.
- Nothing here may pull a viewer, encoder or writer into the shell's initial JavaScript
  (`tools/check-web-build.mjs`; viewers.md, Budgets).
- Theme tokens only (`packages/ui/src/tokens.css`), no raw colours.

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (The viewer frame, AI, Budgets).
