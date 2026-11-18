<!-- SPDX-License-Identifier: Apache-2.0 -->

# SVG Vector editor: effects, clipping, blend modes, path operations and markers (Beta)

Beta capability gaps of the SVG Vector editor ([svg-editor.md](svg-editor.md)), from the
capability audit of 2026-11-18 (rows V2, V4 and V14). Each part is a plain SVG feature, so a
saved drawing still shows the same in any browser. They are part of the editor and load with
it: gated by the editor's own switch `FEATURE_SVG` (architecture.md, Feature switches), no
switch of their own, nothing in a first-open bundle.

These features are for the user's own drawings. Library assets keep their rule
(svg-asset-library.md: no `clipPath`, `mask` or `filter` in an asset).

## Filters: blur and drop shadow

**Beta.** Any layer (a shape, text, image, group or kept markup) can be blurred and can
cast a drop shadow.

- **Model** (`BaseNode`, `model/types.ts`; helpers in `model/effects.ts`):
  - `blur?: number`: a Gaussian blur, its standard deviation in the layer's own units (SVG's
    `stdDeviation`), 0 to 100; absent or 0 means none.
  - `shadow?: { x, y, blur, color, opacity }`: a drop shadow: the offset `x`, `y` (-1,000 to
    1,000), its `blur` (standard deviation, 0 to 100), `color` `#rrggbb` and `opacity` (0 to
    1). A new shadow is `{ x: 0, y: 4, blur: 4, color: '#000000', opacity: 0.35 }`.
  - Both are in the layer's own coordinates: they turn and scale with it, as SVG draws them.
    Neither is animated (no track property).
  - The project file (`<metadata>`) keeps both; values out of range are clamped on reading.
- **SVG** (static, animated, saved file): a layer with an effect gets
  `filter="url(#filter-N)"` and one `<filter>` in `<defs>`:
  - blur only: `<feGaussianBlur stdDeviation="b"/>`;
  - shadow only: `<feDropShadow dx dy stdDeviation flood-color flood-opacity/>`;
  - both: the blur, then the shadow of the blurred layer (`<feGaussianBlur/>` then
    `<feDropShadow/>`).
  - The filter region is `filterUnits="userSpaceOnUse"` in the layer's own coordinates: the
    layer's box (a group's: its contents') grown by three times each blur plus the shadow's
    offset, joined with the artboard grown by its own size on every side, so a moved or
    animated layer is not cut and a flat line (no height) still draws.
  - Ids are the export's own (`filter-1`, …), unique like the gradients'; the canvas scopes
    its ids to the tab (`io/render-ids.ts` rule).
- **Raster exports** (PNG, video, GIF, frame sequence) draw the same SVG, so they show the
  effects. **Lottie** and **dotLottie** have no filters in this exporter: the layer is
  written without them and the export warns once ("Blur and drop shadow are not supported by
  the Lottie subset and were left out.").
- **Opening a plain SVG:** a `filter="url(#id)"` (attribute or style) whose `<filter>` the
  model can hold becomes `blur` and `shadow`: a filter with only `id`, `x`, `y`, `width`,
  `height`, `filterUnits` and `color-interpolation-filters` absent or `linearRGB`, holding
  exactly one `<feGaussianBlur>` (input absent or `SourceGraphic`, one `stdDeviation`
  number, no `edgeMode`), one `<feDropShadow>` (input absent or `SourceGraphic`; `dx`, `dy`,
  one `stdDeviation`, `flood-color`, `flood-opacity`), or the two in the order the editor
  writes them (the shadow's input absent or the blur's `result`). The region is the editor's
  own from then on. When every reference to that filter was taken over, the `<filter>` is not
  kept in the preserved `<defs>`. Any other filter stays as today: the `filter` attribute
  and its definition are kept verbatim and draw as before.
- **Editing a kept filter:** setting a blur or shadow on a layer that has a kept `filter`
  attribute replaces it (as editing a kept paint does: `store/commands.ts`), since an
  element has one filter.
- **Panel:** Properties › **Effects**, after Appearance, for every selection:
  - **Blur** (a number field, 0 to 100, one undo step per typing run, like the other fields);
  - **Drop shadow** with an add/remove button (the Stroke section's `+`/`−` toggle); while on:
    Offset X, Offset Y, Shadow blur, Shadow opacity (%) (number fields) and Shadow color
    (the colour picker, solid only).
  - A layer that keeps an imported filter the model cannot hold shows "Kept filter from the
    file; a blur or shadow replaces it." under the heading; setting Blur or adding a shadow replaces it.
  - With several layers selected the fields show the first layer's shadow, as Stroke does,
    and a change applies to them all.
- **Agent:** `setStyle` takes `blur` (0 to 100, 0 removes it) and `shadow` (`"none"`, or the
  fields to change: `x`, `y`, `blur`, `color`, `opacity`; a new shadow starts from the
  default above). `svg_read` shows `blur` and `shadow` of a layer and, for kept markup the
  model does not hold, `kept: ["filter", "clip-path", "mask"]` (the attribute names), so an
  agent sees that a layer is filtered.
- **Acceptance** (`io/svg-effects.test.ts`, `agent/svg-ops.test.ts`,
  `agent/describe.test.ts`, `components/PropertiesPanel/EffectsSection.test.ts`,
  E2E `e2e/web/svg-effects.spec.ts`):
  - `a blurred layer exports a filter with a Gaussian blur`
  - `a drop shadow exports feDropShadow with its offset, blur, colour and opacity`
  - `blur and shadow together export the blur then the shadow`
  - `the filter region covers the artboard and the layer grown by its blur and offset`
  - `blur and shadow survive save and reopen`
  - `a plain SVG Gaussian blur filter opens as an editable blur`
  - `a plain SVG feDropShadow filter opens as an editable shadow`
  - `a filter the model cannot hold stays verbatim`
  - `a filter shared with kept markup stays in the defs`
  - `setting a blur replaces a kept filter attribute`
  - `the Lottie export warns once about blur and shadow`
  - `setStyle sets and removes blur and shadow`
  - `svg_read shows blur, shadow and kept filter attributes`
  - `the Effects section sets blur and toggles the drop shadow as undo steps`
  - `blur and drop shadow from the Effects section show on the canvas and in the saved file` (E2E)
