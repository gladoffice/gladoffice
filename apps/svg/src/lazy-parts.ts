// SPDX-License-Identifier: Apache-2.0
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

/**
 * The editor's parts that load on first use, never in its first open (docs/spec/svg-editor.md,
 * Lazy; quality.md, Budgets). Each `component` is reactive: undefined until it has arrived,
 * then a render takes it at once. Kept here so the tests can load them ahead.
 */

/**
 * The parts only some layers or the Node tool need (`hooks/handles-kit.ts`): the rectangle's
 * and the ellipse's handles with their Properties section, the Node tool's points and
 * Properties › Path, a line's or a path's markers, an embedded HTML layer's section. Loaded
 * with the first of them shown, and fetched ahead while the editor is idle (`likelyAfterOpen`).
 */
export const handleKit = lazyPart(() =>
  import('./hooks/handles-kit').then((kit) => ({ default: kit })),
)

/** Runs `use` with the handles' parts: at once when they are there, else when they arrive. */
export function withHandles(use: (kit: typeof import('./hooks/handles-kit')) => void): void {
  const kit = handleKit.need()
  if (kit) use(kit)
  // `need` has told of a failure
  else void handleKit.load().then(use, () => {})
}

/**
 * The Basic shapes flyout's thumbnails and a gallery shape's yellow handles, in the shape
 * gallery's chunk (`shapes/shape-path.ts`): both wait for the gallery anyway (svg-editor.md,
 * Basic shapes).
 */
export const shapesGallery = lazyPart(() => import('./components/Toolbar/ShapesGallery.svelte'))
export const adjustHandles = lazyPart(
  () => import('./components/CanvasStage/ShapeAdjustHandles.svelte'),
)

/** The canvas's right-click layer menu, in the Layers panel's chunk, which shows it too. */
export const layerMenu = lazyPart(() => import('./components/LayersPanel/LayerContextMenu.svelte'))

/** Properties of the selected bone, in the Bones panel's chunk (svg-bones.md, Editing). */
export const boneSection = lazyPart(() => import('./components/PropertiesPanel/BoneSection.svelte'))

/**
 * The box a text layer is typed in on the canvas, shown while one is edited; fetched ahead
 * while the editor is idle (`likelyAfterOpen`).
 */
export const textEditBox = lazyPart(() => import('./components/CanvasStage/TextEditBox.svelte'))

/** The timeline's curve editor, in the easing editor's chunk (svg-editor.md, Curve editor). */
export const curveEditor = lazyPart(() => import('./components/CurveEditor/CurveEditor.svelte'))

/**
 * Animate mode's timeline: a drawing without tracks opens in Design mode, which shows none.
 * Fetched ahead while the editor is idle (`likelyAfterOpen`); a drawing that opens in Animate
 * mode waits for it (mount.ts).
 */
export const timeline = lazyPart(() => import('./components/Timeline/Timeline.svelte'))

/** Every part above, loaded (the tests that use them at once). */
export function loadLazyParts(): Promise<unknown> {
  return Promise.all(
    [
      handleKit,
      shapesGallery,
      adjustHandles,
      layerMenu,
      boneSection,
      textEditBox,
      curveEditor,
      timeline,
    ].map((part) => part.load()),
  )
}

/**
 * Code mode's pane with Code & Text's code field and CodeMirror, loaded the first time Code
 * mode is entered (svg-editor.md, Code mode); not in `loadLazyParts`, which tests that never
 * enter Code mode use.
 */
export const codePane = lazyPart(() => import('./components/CodePane/CodePane.svelte'))
