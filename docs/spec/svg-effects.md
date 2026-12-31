<!-- SPDX-License-Identifier: Apache-2.0 -->

# SVG Vector editor: effects, clipping, blend modes, path operations and markers

Alpha (owner decision, 2026-11-19: finished Beta-gap features ship in Alpha). Capability gaps of the SVG Vector editor ([svg-editor.md](svg-editor.md)), from the
capability audit of 2026-11-18 (rows V2, V4 and V14). Each part is a plain SVG feature, so a
saved drawing still shows the same in any browser. They are part of the editor and load with
it: gated by the editor's own switch `FEATURE_SVG` (architecture.md, Feature switches), no
switch of their own, nothing in a first-open bundle.

These features are for the user's own drawings. Library assets keep their rule
(svg-asset-library.md: no `clipPath`, `mask` or `filter` in an asset).

## Filters: blur and drop shadow

Any layer (a shape, text, image, group or kept markup) can be blurred and can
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

## Clipping: clip with the top shape

A clipping group shows its layers only inside its top layer's shape, as
Illustrator's clipping mask.

- **Model:** `GroupNode.clip?: true` (`model/types.ts`). In a clipping group the top child
  (the last in `children`) is the **clipping shape**: a rectangle, ellipse, polygon, path or
  text (`model/clip.ts`, `isClipShape`). It is not painted; its geometry and transform cut
  the group's other children. A clipping group whose top child is missing or no clip shape
  draws as an ordinary group. The project file keeps `clip`.
- **Commands** (Edit menu, after Ungroup; no shortcuts):
  - **Make Clipping Mask**: from two or more selected layers whose top-most (in layer order)
    is a clip shape: they become one clipping group (Group's own command, `GroupCommand`, so
    the layers keep where they are drawn), named "Clip group", selected; one undo step.
    Disabled otherwise.
  - **Release Clipping Mask**: on a selected clipping group, or a layer inside one: the group
    stays an ordinary group and the clipping shape is drawn again; one undo step. Disabled
    when no selected layer is or is inside a clipping group.
  - Ungroup on a clipping group ungroups it as any group (the shape is drawn again).
- **Canvas:** the clipping shape is not drawn; it is selected from Layers (the Layers row
  works as any layer: move, rename, edit its geometry in Properties) and the canvas shows its
  selection box. The group's other layers are cut live, also while the shape animates.
- **SVG:** the group gets `clip-path="url(#clip-N)"` and `<defs>` a
  `<clipPath id="clip-N">` holding the clipping shape's geometry and transform (no paint;
  an ellipse is written as `<ellipse>`; `clipPathUnits` userSpaceOnUse, the group's own
  coordinates; `io/svg-serialization.ts`, `clipShapeMarkup`, which the canvas draws too). Limit: in the **animated SVG** the clipping shape is written at its base
  values, so keys on the clipping shape itself do not play there (CSS animation of a
  `<clipPath>` child is not portable); the canvas, PNG, video, GIF and frames show it
  animated (they draw sampled frames).
- **PDF** clips to the shape. A clipping text without outlines (no carried font) cannot cut: the
  layers are drawn whole and the notice of left-out clip paths says so. Acceptance
  (`io/pdf-export.test.ts`): `a clipping group is cut by its top shape, which is not drawn`.
- **Lottie** has no clipping in this exporter: the group is written unclipped, the clipping
  shape left out, and the export warns once ("Clipping groups are not supported by the Lottie
  subset; their layers were written unclipped.").
- **Opening a plain SVG:** a `<g clip-path="url(#id)">` (attribute or style) whose
  `<clipPath>` has no attributes but `id` and `clipPathUnits="userSpaceOnUse"` (or none) and
  holds exactly one rectangle, circle, ellipse, polygon, polyline or path (no
  `clip-path` of its own) becomes a clipping group with that shape on top. The `<clipPath>`
  leaves the kept `<defs>` when every reference to it was taken over. Any other clip (on a
  single shape, `objectBoundingBox` units, several shapes, text, a `<use>`) and every
  `<mask>` the next section does not take stay verbatim, as before.
- **Agent:** `clip {ids, id?, name?}` (group `shapes`): makes a clipping group
  of the layers, the top-most of which must be a clip shape; `releaseClip {id}` (a clipping
  group). `svg_read` shows `clip: true` on a clipping group.
- **Acceptance** (`model/clip.test.ts`, `io/svg-clip.test.ts`, `agent/svg-ops.test.ts`,
  `components/MenuBar/MenuBar.svelte.test.ts`, E2E `e2e/web/svg-effects.spec.ts`):
  - `make clipping mask groups the layers and clips them with the top shape`
  - `make clipping mask is refused when the top layer is no clip shape`
  - `release clipping mask draws the shape again as one undo step`
  - `a clipping group exports a clipPath with the top shape and leaves it out of the content`
  - `a clipping group survives save and reopen`
  - `a plain SVG group clip opens as a clipping group`
  - `a clip on a single shape or with several shapes stays verbatim`
  - `the Lottie export warns once about clipping groups`
  - `clip and releaseClip make and release a clipping group`
  - `the Edit menu makes and releases a clipping mask`
  - `make clipping mask from the Edit menu cuts the canvas and the saved file` (E2E)

## Opacity masks (Beta)

A masked group shows its layers through its top layer: where the mask is white (luminance
mode) or opaque (alpha mode) they show, where it is black or transparent they are hidden,
in between they fade. Illustrator's opacity mask, SVG's `<mask>`, a PDF soft mask.

- **Model:** `GroupNode.mask?: 'luminance' | 'alpha'` (`model/types.ts`). The group's top
  child (the last in `children`) is the **mask layer**: any layer, a group included; it is
  not painted, it is drawn into the mask with its own transform in the group's coordinates
  (`model/clip.ts`, `maskLayerOf`). A group with `clip` ignores `mask`. A masked group with
  fewer than two children draws as an ordinary group. The project file keeps `mask`; another
  value is dropped on reading. Importers (a PDF soft mask, for one) make the same shape:
  a group whose last child is the mask content, `mask` the soft mask's subtype (Luminosity →
  `luminance`, Alpha → `alpha`).
- **Commands** (Edit menu, after Release Clipping Mask; no shortcuts):
  - **Make Opacity Mask**: from two or more selected layers: they become one masked group
    (Group's own command, so the layers keep where they are drawn), luminance mode, named
    "Mask group", selected; one undo step. The top-most layer is the mask.
  - **Release Opacity Mask**: on a selected masked group or a layer inside one: the group
    stays an ordinary group and the mask layer is drawn again; one undo step.
  - Ungroup on a masked group ungroups it as any group.
  - **Opacity mask** (Properties › Effects, after Blend mode, shown when every selected
    layer is a masked group): a dropdown, Luminance or Alpha; a change is one undo step for
    every selected masked group.
- **Canvas:** a `<mask>` beside the group (not inside it), holding the mask layer drawn as
  any layer; `mask-type="alpha"` in alpha mode. The mask layer is selected from Layers. A
  hidden mask layer makes an empty mask, so the group's layers are hidden too, on the canvas
  and in every export alike (as a browser draws such a file).
- **SVG:** the group gets `mask="url(#mask-N)"` and `<defs>` a `<mask id="mask-N">` holding
  the mask layer's full markup (`mask-type="alpha"` in alpha mode; content
  in userSpaceOnUse, the group's own coordinates; `serializeMaskDefinitions`). The region is
  explicit, on the canvas too: 200,000 units wide and high around the origin (`maskRegion`), as
  the default region, the group's box and 10 %, is empty for a straight line. For a mask layer
  far from the origin (map coordinates) it is around the nearest multiple of 100,000. The animated
  SVG writes the mask layer with its animation.
- **Lottie:** written unmasked, the mask layer left out, one warning
  (`io.lottie.maskIgnored`).
- **Opening a plain SVG:** a `<g mask="url(#id)">` whose `<mask>` has no attributes but
  `id`, `mask-type`, a `style` of only `mask-type` and `maskContentUnits="userSpaceOnUse"`
  (the default), and has the default region or the one we write, and holds at least one element becomes
  a masked group; its content is imported as any layer (sanitised by the same importer), one
  element as that layer, several as a group of them. The `<mask>` then leaves the kept
  `<defs>`. A mask on a single shape, on a clipping or empty group, used more than once, with its own
  region or other units stays verbatim (a copy for each use would let a small file grow
  without a limit). So does a mask that inherits a style (from the root, a `<defs>` or a
  group around it, by attribute, `style` or stylesheet), as a layer holds only some of them;
  what it inherits is written on the `<mask>`, also in place of `inherit`, a relative font size
  in px, so it draws the same from the kept `<defs>`.
- **PDF export:** written unmasked, the mask layer left out, with the notice
  `export.pdf.keptMarkup`.
- **Agent:** `mask {ids, id?, name?, mode?}` (group `shapes`, default luminance);
  `releaseMask {id}`; `setMaskMode {id, mode}`. `svg_read` shows `mask: "luminance"` or
  `"alpha"`.
- **Acceptance** (`io/svg-mask.test.ts`, `agent/svg-ops.test.ts`,
  `components/MenuBar/MenuBar.svelte.test.ts`, E2E
  `e2e/web/svg-effects.spec.ts`):
  - `make opacity mask groups the layers and masks them with the top layer`
  - `release opacity mask draws the mask layer again`
  - `a masked group exports a mask with the top layer and leaves it out of the content`
  - `a masked group survives save and reopen in both modes`
  - `a plain SVG group mask opens as a masked group`
  - `a mask on a single shape or with its own region stays verbatim`
  - `a masked straight line keeps its mask region and opens as a masked group again`
  - `a mask two groups share, or on a clipping group, stays verbatim`
  - `a mask that inherits styles stays verbatim and takes them along`
  - `a mask that says inherit takes the value it inherits`
  - `a mask takes a relative font size once`
  - `a masked group far from the origin keeps its artwork inside the mask region`
  - `the PDF export leaves the mask layer out and says so` (`io/pdf-export.test.ts`)
  - `mask and releaseMask make and release an opacity mask`
  - `the Edit menu makes and releases an opacity mask`
  - `the Opacity mask dropdown sets a masked group’s mode as one undo step`
  - `make opacity mask from the Edit menu masks the canvas and the saved file` (E2E)

## Blend modes

Each layer can mix with what is drawn below it, as CSS `mix-blend-mode`.

- **Model:** `BaseNode.blend?`: `multiply`, `screen`, `overlay`, `darken`, `lighten`,
  `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`,
  `saturation`, `color` or `luminosity` (`BLEND_MODES`, `model/effects.ts`); absent is
  normal. Not animated. The project file keeps it (an unknown value is dropped on reading).
- **SVG:** `style="mix-blend-mode:<mode>"` on the layer's element, after any kept `style`
  declarations (a style property, so every browser reads it; kept markup gets it on its
  wrapping `<g>`). A layer blends with what is below it inside its nearest isolated group (a
  group with opacity below 1 or a filter), else with the whole artboard and its background,
  as browsers do; the canvas draws the same. Raster exports draw it; **Lottie** leaves it out
  with one warning ("Blend modes are not supported by the Lottie subset and were left out.").
- **Opening a plain SVG:** a `mix-blend-mode` attribute or style declaration with one of
  these values becomes the layer's blend mode; `normal` is dropped; another value stays kept.
- **Panel:** Properties › Effects starts with **Blend mode**, a dropdown (Normal, then the
  modes above in that order, named "Multiply", "Screen", "Overlay", "Darken", "Lighten",
  "Color dodge", "Color burn", "Hard light", "Soft light", "Difference", "Exclusion", "Hue",
  "Saturation", "Color", "Luminosity"); a change is one undo step for every selected layer.
- **Agent:** `setStyle` takes `blend` (`normal` or a mode); `svg_read` shows `blend`.
- **Acceptance** (`io/svg-effects.test.ts`, `agent/svg-ops.test.ts`,
  `components/PropertiesPanel/EffectsSection.test.ts`, E2E `e2e/web/svg-effects.spec.ts`):
  - `a blend mode exports as mix-blend-mode after the kept style`
  - `a blend mode survives save and reopen`
  - `a plain SVG mix-blend-mode opens as the layer's blend mode`
  - `the Lottie export warns once about blend modes`
  - `setStyle sets and removes the blend mode`
  - `the Blend mode dropdown sets the selected layers' blend mode as one undo step`
  - `a blend mode chosen in Effects draws on the canvas and is saved` (E2E)

## Path operations

Edits of a path's own anchors, which keep its curves, and Offset path. Structural
edits go through the Node tool's own command (`ApplyPathStructureCommand`,
`store/path-commands.ts`): `pathD` keyframes with the same structure follow, the others are
left and reported, as for Add and Delete node. The anchor edits live in `engine/path-ops.ts`
(DOM-free), the layer edits in `store/path-ops.ts`, shared by the editor and the ops (which
check their input in `agent/path-ops.ts`).

- **Reverse path direction:** every subpath is drawn the other way (each anchor's handles swap
  sides); an open subpath starts at its old end, a closed one keeps its first anchor. Matters
  for markers, dashes, `dashOffset` line drawing and the non-zero fill of overlapping
  subpaths.
- **Simplify path:** within each run of straight segments (between curved segments, and
  never across a closed subpath's first anchor), Ramer–Douglas–Peucker removes the anchors
  that lie within the tolerance of the line between the anchors it keeps; the default
  tolerance is 0.5 px (the path's own units, 0.01 to 100). Curved segments and their anchors
  stay, so curves are never flattened. It is meant for paths of many straight pieces, such as
  a boolean result or a trace.
- **Break at point:** at an inner anchor of an open subpath, the subpath splits in two that
  both keep a copy of the anchor; at any anchor of a closed subpath, it opens there and starts
  and ends at the anchor. An end anchor of an open subpath cannot be broken.
- **Join end points:** two different end anchors of open subpaths of one path: the two ends
  of one subpath close it; ends of two subpaths become one open subpath with a straight
  segment between them (the second subpath turned as needed). Ends on the same point (within
  10⁻⁶) merge into one anchor that keeps both outer handles.
- **Offset path:** the path's filled region (its fill rule) grows by the distance, or shrinks
  for a negative one, in its own units (−1,000 to 1,000), with round corners: curves are
  flattened within 0.1 px, every edge's band and every corner's disc (24 points) are joined
  with the region or taken from it by `polygon-clipping`, loaded on first use as for the
  boolean ops. The result replaces the path's data (straight segments; `fill-rule="evenodd"`
  when it has holes); a path with `pathD` keyframes is refused, and a result with nothing left
  is refused. The layer keeps its id, style, transform and keys of other properties.
- **Which layers:** paths only; a rectangle, ellipse or polygon is turned into a path first
  (Convert to Path, `toPath`).
- **UI:**
  - Edit › **Reverse Path Direction** and **Simplify Path** (after Convert to Path), for the
    selected paths, enabled when a path is selected; one undo step.
  - The Node tool's Path section gets a second row of actions: **Break at point** (one
    selected anchor that can break) and **Join end points** (two selected end anchors of one
    path); disabled otherwise, with a tooltip that says what to select. One undo step each.
  - **Offset path** (Beta): the Node tool's Path section gets an **Offset** field (px, −1,000
    to 1,000, default 4), a **Corners** dropdown (Round, Bevel, Miter), for Miter a **Miter
    limit** field (1 to 100, default 4) and an **Offset path** button for the selected
    paths; one undo step. A refusal leaves every path as it was and names the layer and the
    reason under the button: nothing would be left, it has `pathD` keys, or its data cannot
    be read (said too when `polygon-clipping` fails on it, as it does on a few outlines).
- **Corners:** round (a disc at each corner), bevel (each corner cut straight between the
  two edges' offset ends) or miter (the offset edges extended until they meet; a corner
  whose miter is longer than the miter limit times the distance is bevelled, as SVG's
  `stroke-miterlimit`).
- **Agent** (group `path`): `reversePath {ids}`, `simplifyPath {ids, tolerance?}`,
  `breakPath {id, subpath, index}`, `joinPath {id, from: {subpath, index}, to: {subpath,
index}}`, `offsetPath {ids, distance, join?, miterLimit?}` (`round`, the default, `bevel` or
  `miter`; limit default 4). Anchors count from 0: subpaths by their `M`, anchors
  by their place in the subpath, a closing point on the start not counted. A batch with
  `offsetPath` loads the clipper as one with `boolean` does.
- **Acceptance** (`engine/path-ops.test.ts`, `agent/svg-ops.test.ts`,
  `store/path-ops-actions.test.ts`, E2E `e2e/web/svg-effects.spec.ts`):
  - `reverse draws an open path from its end and a closed one the other way round`
  - `break splits an open path at an inner anchor and opens a closed one there`
  - `join closes one open subpath or links two with a line, merging ends on one point`
  - `simplify removes anchors of straight runs within the tolerance and keeps curves`
  - `offset grows a square by the distance with round corners and shrinks it`
  - `a bevel offset cuts the corners straight`
  - `a miter offset keeps sharp corners within the miter limit and bevels sharper ones`
  - `Offset path offsets the selected path as one undo step and names why it refuses`
  - `Offset path in the Path section offsets the selected path as one undo step` (E2E)
  - `path operations reverse, simplify, break, join and offset paths`
  - `Reverse Path Direction and Simplify Path edit the selected paths as undo steps`
  - `Break at point and Join end points act on the selected anchors`
  - `Simplify Path from the Edit menu removes the straight run's extra points` (E2E)

## Markers

Arrowheads and other end marks on lines, paths and polygons.

- **Model:** `BaseNode.markerStart?` and `markerEnd?`: `arrow` (an open chevron), `triangle`
  (filled), `circle`, `square` or `bar` (`MARKER_KINDS`, `model/markers.ts`); absent is none.
  They are drawn on lines, paths and polygons (SVG draws markers on `line`, `path`,
  `polyline` and `polygon`) that have a stroke: a marker is four stroke widths wide
  (`markerUnits="strokeWidth"`) and takes the stroke's colour (a gradient stroke: its first
  stop's colour). A layer without a stroke keeps its markers in the model but draws none. The
  start marker is turned round (`orient="auto-start-reverse"`), so both point outwards along
  the path; an arrow or triangle's tip reaches a little past the end point so a round cap
  does not show beyond it. Not animated; an animated stroke colour does not recolour the
  markers in the animated SVG (they keep the base colour). The project file keeps them.
- **SVG:** `marker-start="url(#marker-start-N)"` and `marker-end="url(#marker-end-N)"` on the
  element, one `<marker data-gladoffice-marker="<kind>">` per end in `<defs>`. Raster exports
  draw them; **Lottie** leaves them out with one warning ("Line end markers are not
  supported by the Lottie subset and were left out.").
- **Opening a plain SVG:** a marker reference to a `<marker>` with `data-gladoffice-marker`
  (written by this editor) becomes the layer's marker and the `<marker>` leaves the kept
  `<defs>` once every reference was taken over; markers from other tools stay verbatim.
- **Panel:** Properties › Stroke, while every selected layer is a line, path or polygon:
  **Start marker** and **End marker** dropdowns (None, Arrow, Triangle, Circle, Square, Bar);
  one undo step each.
- **Agent:** `setStyle` takes `markerStart` and `markerEnd` (`none` or a kind) on lines,
  paths and polygons (another layer is refused); `svg_read` shows them.
- **Acceptance** (`io/svg-markers.test.ts`, `agent/svg-ops.test.ts`, E2E
  `e2e/web/svg-effects.spec.ts`):
  - `an end marker exports a marker element in the stroke colour, four stroke widths wide`
  - `the start marker turns round and a layer without a stroke draws none`
  - `markers survive save and reopen, and the plain artwork opens with them`
  - `a marker from another tool stays verbatim`
  - `the Lottie export warns once about markers`
  - `setStyle sets markers on lines and paths and refuses other layers`
  - `the Start and End marker dropdowns set the line's markers`
  - `an arrow end chosen in Stroke draws on the canvas and is saved` (E2E)
