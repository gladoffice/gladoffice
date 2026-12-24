<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/scene3d-core

The 3D core on three.js, without UI: model readers and writers, the shared WebGL view, the
scene document and its operations, recipes, rendering, animation, mesh modelling, 3D models
on pages and Office's `am3d:model3d`. The editor is `apps/scene3d`, the catalogue
`@gladoffice/model-library`, the viewer `@gladoffice/viewer-model`; artboard and docs use it too.

## Public API

Subpath exports only (no root), so each user loads what it needs:

- `./io`: `loadModel`, `saveModel`, `modelStats`. `./io/obj`: an OBJ or STL read and packed in a worker. `./view`, `./view/rig`: `SceneView`, picking, the light rig.
- `./doc`: `SceneDoc`, `SceneOpError`, `LIMITS`. `./recipe`: parametric objects.
- `./render`: `renderPicture`, `renderFrames`. `./anim`: playback (`Player`), keys and clips.
- `./agent`: op catalogue, `applyOps`, read, check, guide. `./mesh`: modelling. `./am3d`: Office 3D.
- `./embed`, `./embed/draw`, `./embed/live`, `./embed/file`, `./embed/clip`: a 3D model on a page.

`./io`, `./doc`, `./recipe`, `./agent` and `./anim` run in Node (unit tests, the CLI).

## Layout

- `src/<subpath>/`: one folder per export above; `src/recipe/GUIDE.md` and `src/recipe/gallery/` (recipe JSON).
- `dev/`: a real-WebGL render harness (`render.html`). `tests/`: unit tests, `tests/fixtures/`.

## Test

- `bun run --filter @gladoffice/scene3d-core test` and `bun run --filter @gladoffice/scene3d-core typecheck`

E2E: `e2e/web/scene3d*.spec.ts`, `docs-model3d.spec.ts`, `slides-model3d.spec.ts`, `video-model3d.spec.ts`.

## Rules

- The 3D editor is behind `FEATURE_3D` (off in Alpha), but the modules that render existing
  content (viewer, posters, live view, clips) are not and must keep working with it off.
- Nothing of it or three.js in the shell's or another kind's first open (`tools/check-web-build.mjs`).

Spec: [docs/spec/scene3d.md](../../docs/spec/scene3d.md) (Packages, Budgets); [docs/spec/scene3d-embed.md](../../docs/spec/scene3d-embed.md),
[docs/spec/docs-model3d.md](../../docs/spec/docs-model3d.md), [docs/spec/pptx-3d.md](../../docs/spec/pptx-3d.md).
