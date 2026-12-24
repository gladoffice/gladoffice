<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/viewer-model

The 3D model viewer: glTF, GLB, OBJ and STL with three.js; orbit, wireframe, grid and axes;
Save As GLB, OBJ or STL. Reading, saving, statistics and the view itself live in
`@gladoffice/scene3d-core` (`./io`, `./view`), shared with the 3D editor; this package
keeps only the viewer's interface and strings. Editing a model is the 3D editor's job
(`apps/scene3d`).

## Public API

One entry, `.` (`src/index.ts`): `mountEditor(container, context)` and `EXTENSIONS`
(`glb`, `gltf`, `obj`, `stl`). The viewer module and three.js load from there on use.

## Layout

- `src/viewer.svelte.ts`, `src/ModelView.svelte`: the viewer and its view;
  `src/i18n.ts`, `src/locales/`: dictionaries.
- `src/ModelActions.svelte`: the File-row buttons (Edit in 3D editor, Reset view,
  wireframe, grid, axes).
- `src/read.ts`, `src/obj.worker.ts`: the opened file's model, a large OBJ or STL read in a worker.
- `src/reader.ts`: what the agent reads (format, size, meshes, materials, files left out).
- `tests/`: viewer, actions and reader tests.

## Tests

- `bun run --filter @gladoffice/viewer-model test` and `bun run --filter @gladoffice/viewer-model typecheck`
- Format tests: `packages/scene3d-core/tests/io.test.ts`; E2E: `e2e/web/model.spec.ts`.

## Rules

- The Edit in 3D editor button shows only with `FEATURE_3D`
  (`@gladoffice/platform/features`).
- Outside files a model names are never fetched; three.js, its decoders and each exporter
  load only on use (viewers.md, Budgets: the viewer with three.js at most 250 KiB).
- Theme tokens only. Strings in `src/locales/`: `en.ts` the source, `zh-TW.ts` generated
  by `tools/zh-tw.mjs`, the rest from the delegated translators (never by hand).

## Spec

[docs/spec/viewers.md](../../docs/spec/viewers.md) (3D model) and
[docs/spec/scene3d.md](../../docs/spec/scene3d.md) (Saving and opening).
