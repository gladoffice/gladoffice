<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/scene3d

The 3D editor (Svelte 5): scenes of models, primitives, parametric objects, materials,
lights and cameras, with an outliner, viewport, properties panel, edit mode for meshes,
a keyframe timeline, picture and video rendering, and the model library browser. The shell
mounts it in its page for the `scene3d` kind. All document logic, reading, rendering and
the op catalogue are in `@gladoffice/scene3d-core`; the catalogue of models is
`@gladoffice/model-library`. Opening a model without editing is `@gladoffice/viewer-model`.

## Public API

- `.`: `mountEditor(container, context)` (the editor contract of `@gladoffice/platform`).
- `./library`: the model library browser for other editors (Insert › 3D model), loaded on use.

## Layout

- `src/mount.svelte.ts`, `src/Scene3dEditor.svelte`, `Toolbar`, `Outliner`, `Viewport`, `Properties`: the UI.
- `src/controller.svelte.ts`: state and commands. `src/core.ts`: the one door into scene3d-core.
- `src/editmode/`: mesh edit mode. `src/timeline/`: the keyframe timeline.
- `src/render/`, `src/video/`: Render image and video export. `src/library/`: the browsers.
- `src/agent.ts`: the agent surface, its core part loaded on the first call.
- `src/i18n.ts`, `src/locales/`, `src/*/strings.en.ts`: the editor's strings.
- `tests/`: controller, editor, edit mode, library, render and save tests (with a fake document).

## Test

- `bun run --filter @gladoffice/scene3d test` and `bun run --filter @gladoffice/scene3d typecheck`

E2E (run only with `GLADOFFICE_FEATURE_3D=on`): `e2e/web/scene3d.spec.ts`,
`scene3d-editmode.spec.ts`, `scene3d-video.spec.ts`; `feature-3d-off.spec.ts` checks the off build.

## Rules

- Behind `FEATURE_3D`, off in Alpha: every entry point checks it and no `import()` of this
  app is reachable from the first open when it is off.
- Colours only from theme tokens; UI strings by key, translations not written by coding agents.

Spec: [docs/spec/scene3d.md](../../docs/spec/scene3d.md) (The editor; Feature switch), [docs/spec/scene3d-embed.md](../../docs/spec/scene3d-embed.md).
