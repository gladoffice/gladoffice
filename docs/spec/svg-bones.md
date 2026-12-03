<!-- SPDX-License-Identifier: Apache-2.0 -->

# SVG editor: 2D bone (skeletal) animation

Owner decision, 2026-11-11: characters made of parts (head, torso, arms, legs) on a bone
hierarchy with pivots, keyframed rotations and two-bone IK for limbs; exports animated
SVG, Lottie, video and a frame sequence. Part of the SVG editor
([svg-editor.md](svg-editor.md)): it was built on the `beta` branch, which was merged into
`next` and retired on 2026-11-14, and ships with the editor in Alpha behind `FEATURE_SVG`. Mesh deformation (weights, a part
bending over several bones) comes later and is not in this file.

## What we take from other tools

The workflow follows what Spine, DragonBones, Rive and Synfig share, in our own code:

- **Two modes.** A skeleton is built and bound in a setup pose (Spine: Setup; DragonBones:
  Armature; Rive: Design) and posed over time in an animation mode. These are the SVG
  editor's existing **Design** and **Animate** modes.
- **Bones are a tree, draw order is not.** A part's place in the layer order has nothing to
  do with its bone (an arm in front of the torso, the other behind). Parts keep their place
  in the Layers panel; bones have their own tree (Spine: bones and slots; Rive: bones and
  hierarchy; Synfig: a skeleton layer linked to layers).
- **Rigid binding first.** A part belongs to one bone and moves rigidly with it (Spine
  region attachments, DragonBones slots). Weighted meshes come later.
- **IK is a constraint with a target** (Spine, DragonBones, Rive): the animator moves a
  target and the two bones of a limb follow, with a bend direction. The target is keyed;
  the bones' rotations are solved.
- **Auto-key** in the animation mode: rotating a bone at the playhead writes a keyframe
  (already how the SVG editor keys shapes).

No runtime or code from those tools is used. Spine's runtimes need a Spine licence and are
never used; no importer for other skeleton formats in this version (DragonBones JSON and
Rive are candidates later, by licence).

## Model

In the project model (`apps/svg/src/model/types.ts`), all optional so older files open
unchanged (`version` stays 1):

```ts
type BoneId = string
interface Bone {
  id: BoneId
  name: string
  parentId: BoneId | null
  /** origin (the pivot) in the parent bone's space; a root bone's is in artboard space */
  x: number
  y: number
  /** degrees, clockwise as SVG, relative to the parent bone */
  rotation: number
  /** from the pivot along the bone's x axis; 0 for a target or a pure pivot */
  length: number
}
interface IkConstraint {
  id: string
  name: string
  /** the chain, parent first: one bone (aims at the target) or two (a limb) */
  boneIds: [BoneId] | [BoneId, BoneId]
  /** a bone whose origin the chain's tip reaches for; never inside the chain */
  targetId: BoneId
  /** which way a two-bone chain bends */
  bend: 1 | -1
}
interface Project {
  bones?: Record<BoneId, Bone>
  /** root bones and each bone's children are ordered by this list (display order) */
  boneOrder?: BoneId[]
  ik?: IkConstraint[]
}
interface BaseNode {
  boneId?: BoneId
} // the bone a part is attached to
interface AnimTrack {
  boneId?: BoneId
} // a bone track: `nodeId` is '' and unused
```

- The values in `bones` are the **setup pose**. Bone tracks animate `x`, `y` and `rotation`
  only (the existing `AnimatableProperty` names), with the same keyframes and easing as
  node tracks. Rotation interpolates as a plain number, so 350° to 370° turns 20° and
  several turns are possible.
- A bone's local matrix is `translate(x, y) · rotate(rotation)`; its world matrix is its
  parent's world matrix times its local one. Bones have no scale in this version.
- **Binding.** A part (any node, a group too) with `boneId` is drawn with one more matrix
  in front of its own: `D = W(t) · W(setup)⁻¹`, where `W` is the bone's world matrix now
  and in the setup pose. In the setup pose `D` is the identity, so attaching and detaching
  never move anything. A part inside a group takes `P⁻¹ · D · P` (`P`: the world matrix of
  the part's parent group), so `D` always acts in artboard space. A part inside a group
  that is itself attached moves with both (the group's `D`, then its own).
- **IK**, solved after the tracks are sampled and before the world matrices are used, in
  the order of `ik`:
  - one bone: its rotation is set so its x axis points at the target's origin;
  - two bones `[a, b]` (`b` a child of `a`): `l1` is the distance from `a`'s origin to
    `b`'s origin (`b`'s offset in `a`'s space; its angle is added to `a`'s solved
    rotation), `l2` is `b.length`. The target distance is clamped to
    `[|l1 − l2|, l1 + l2]`; the law of cosines gives both angles; `bend` chooses the
    elbow's side. A target out of reach leaves the limb straight, pointing at it. Zero
    lengths never divide by zero (the pose is left as sampled).
  - Rotation tracks of a bone inside an IK chain are ignored while the constraint exists
    (the timeline shows them greyed).
  - A constraint that cannot be solved is skipped: a missing bone, a chain whose second
    bone is not a child of the first, a target inside the chain or under it. A bone is in
    at most one constraint.
  - A solved rotation is the turn nearest to the bone's current rotation, and baked
    rotations are unwrapped from frame to frame, so a limb never spins the long way round.
- Everything above is one pure module, `apps/svg/src/bones/` (`pose.ts`: sample bones,
  solve IK, world matrices, part matrices; `ik.ts`: the solver; `matrix.ts` if the editor
  has no 2D matrix helper yet), with no DOM and no Svelte, so the canvas, every exporter
  and the tests use the same numbers.

## Editing

- **Bone tool** (toolbar, shortcut `B`; Design mode only, disabled in Animate): press and
  drag from the pivot to the tip to make a bone. With a bone selected the new bone is its
  child, and a drag that starts within 8 px of the selected bone's tip starts exactly at
  the tip (a chain). With nothing selected it is a root bone. A click without a drag makes
  a zero-length bone (a pivot or an IK target), drawn at once as a clear cross on its
  pivot, so a stray click is seen (and undone like any edit). Escape ends the tool.
- **Design mode shows the setup pose:** bone tracks and IK targets' tracks are not
  sampled there, so what a Design-mode drag changes is what the canvas shows; Animate mode
  shows the pose at the playhead. Static SVG and PNG export show the same pose.
- **Bones on the canvas:** an overlay above the artwork, never part of the file's artwork
  or any export: each bone a tapered shape from pivot to tip with a round joint, over a
  light halo so it shows on the default blue fill; the selected bone and its IK target in
  the accent colour. **View › Show bones** hides and
  shows the overlay (on by default when the document has bones). With the Select tool a
  bone is selected by clicking it; bones are above parts, and above the selection's
  handles, for hit-testing only while the overlay shows: dragging a bone's tip where a
  selected part's handle lies turns the bone and never scales the part. Selecting a bone
  outlines its attached parts on the canvas (a dashed box in the accent colour per part),
  so the rig can be checked without moving it.
- **Posing with the Select tool:**
  - drag a bone's body or tip: rotates it about its pivot;
  - drag a bone's joint (pivot): moves it (`x`, `y`); for a child bone in Animate mode this
    is allowed too (translation tracks), though rarely wanted;
  - in **Design** mode these change the setup pose, and the attached parts and child bones
    follow (each attached part's own transform is rewritten so it looks rigidly carried:
    `M' = Δ · M` with `Δ` the change of the bone's world matrix, decomposed back into the
    node's transform; one undo step for the bone and its parts). With Alt held only the
    bone moves (adjust a pivot under the artwork; children keep their world place);
  - in **Animate** mode they write keyframes at the playhead when auto-key is on (bone
    tracks), exactly as shapes do; with auto-key off, a property that already has keys
    still gets a key (as shapes do), and one without a track is a preview that the next
    seek discards; the first such preview after auto-key was turned off shows the toast
    "Auto-key is off: this pose is not saved." (once until auto-key is switched again).
    Auto-key creating a bone track after time 0 also writes a key at 0 with the value
    before the edit, as for shapes;
  - dragging an **IK target** moves it; the chain follows live. Dragging a bone inside an
    IK chain moves the target instead (the tip follows the pointer).
- **Attaching parts:** with one or more parts selected, the Properties panel shows a
  **Bone** dropdown (None and every bone, indented by depth); choosing sets `boneId`. The
  Layers panel context menu has the same as **Attach to bone ▸**. With a bone selected,
  the Bones panel's **Attach selection** is not needed: there is one selection. No
  auto-binding by geometry in this version. A canvas drag and the arrow keys move a part
  the same way: as shown, its bone pose folded in, by the same distance on the artboard
  (one shared helper, `store/move.ts`).
- **Bones panel** (a tab beside Layers): the bone tree (indent per depth), rename by
  double-click, drag to reparent (never under its own descendant; the bone keeps its world
  place), Delete (children move to the deleted bone's parent keeping their world place;
  attached parts are detached and keep the look of the setup pose; its tracks and any IK
  constraint that uses it are removed; one undo step). Under each bone, its attached parts
  (one level deeper, by name, in the Layers panel's order); clicking a part selects it.
  Below the tree, **IK**: each constraint with its bend toggle and a remove button. In
  Animate mode a tab without bones adds the Bone tool's tooltip sentence ("Bone (B):
  Design mode only"), so the disabled tool is explained where its bones would be.
- **Add IK:** with a bone selected (Design mode), Properties › **Add IK** makes a
  constraint for that bone and its parent (two bones) or for the bone alone when it has no
  parent or **One bone** is chosen, and creates the target: a zero-length root bone named
  `<bone> target` at the chain's tip. The constraint is named `<bone> IK` and takes the
  bend the limb is drawn with, so adding IK moves nothing. **Flip bend** toggles `bend`.
  Removing a constraint keeps its target bone. The IK controls explain themselves in
  tooltips: the IK heading and Add IK "IK: drag the hand and the arm follows", One bone
  and Flip bend say what they do.
- **Properties of a bone:** name, X, Y, Rotation, Length (full words, never cut); in
  Animate mode X, Y and rotation have the keyframe button like a shape's properties.
- **Timeline:** bone tracks are rows like node tracks, labelled with the bone's name and
  a bone glyph; selecting a bone shows its rows; keys move, copy, delete and ease as any
  other.
- Deleting or reparenting a bone, and carrying parts in Design mode, keep the world place
  of the setup pose; position tracks of the moved bones and parts are shifted by the same
  change so the animation keeps its shape.
- Undo and redo cover every bone command. Copying parts to another document drops their
  `boneId`. Deleting a part leaves the bone.

## Rendering and playback

- The canvas applies each part's `D` (above) at the playhead; playback uses the editor's
  sampler, so bones, IK and shape tracks move together.

## Onion skin and motion paths (Alpha)

Owner approval 2026-12-02 (from the bone-editor comparison, items 3 and 4), moved into
Alpha the same day. Two view aids of **Animate** mode, for bones and shapes alike: they
show how a pose moves without playing it. Ideas from Bone-2D (MIT; read, never run or
imported; no code taken): fixed-step ghosts that wrap round a looping animation, warm
before and cool after, the nearest ghost the strongest, and a cap on the samples of a path.

- **Where:** View › **Onion skin** (shortcut **Shift+O**, in Animate mode; free in the
  editor, and Shift+letter like the mode switch Shift+A) and View › **Motion paths**, two
  checkbox rows after Show bones. Both are off by default and are view options of the tab
  (`editor.view`), kept for the session and never saved in the file, like Show bones and
  Snap. In Design mode the rows are disabled and nothing is drawn (Design shows the setup
  pose; the choice is kept and shows again in Animate).
- **Onion skin:** the document at `before` times before the playhead and `after` times
  after it (2 and 2 by default), each `step` frames apart at the document's frame rate (2 by
  default), counted from the playhead's frame (a last frame shorter than the others is still
  a frame: 10 fps over 1,040 ms has a frame at 1,000 ms).
  **A fixed step, not the keyframes:** ghosts evenly spaced in time show speed and easing by
  their spacing (close together: slow), and they show what the keys do between them (IK,
  eases, a bone chain); keys of different tracks lie at scattered times, so ghosts at keys
  would be uneven and say nothing about timing. A ghost time past either end wraps round by
  the duration when the document loops (the timeline's Loop), as playback wraps it: the end
  is the start, so a ghost at the end shows the start, and past a shorter last frame a
  wrapped ghost is off the frame grid as playback is. Playing once, it is left out. A ghost
  at the playhead's own time is left out.
  - Each ghost is a flat silhouette of everything drawn at its time (images and gradients
    too: an SVG filter floods the shape's alpha with one colour), before ghosts in the
    `--svg-onion-before` token colour (warm), after ghosts in `--svg-onion-after` (cool),
    each theme's own value (`apps/svg/src/styles/theme.css`). The ghost next to the playhead
    has opacity 0.5; the `k`-th of `n` on a side `0.5 × (n + 1 − k) / n`.
  - Drawn under the artwork, over the artboard's background and inside its clip, with no
    pointer events and no `data-node-id`, so clicks, selection, hit-testing and the
    canvas's queries never see a ghost. Each ghost is `inert` and an important rule takes
    pointer events from it and everything in it, so imported markup or an imported
    stylesheet never makes a ghost hit; imported markup in a ghost also loses its own node
    ids, and its links take no keyboard focus. Not in the document, the undo history or any
    export.
  - Hidden while the animation plays (the ghosts would trail the playhead and cost frames);
    they come back when it stops, at once at the stopped frame (a pause, or the end, where
    playback seeks and pauses in one step). While the playhead is scrubbed the ghosts wait and follow it
    once it has rested for two frames: each ghost is a full drawing, and four of them more than
    doubled a scrub step on the walker (measured 25 ms off, 52–64 ms on, on a loaded machine),
    so a moving playhead never waits for them. A frame step (`.` or `,`) rests, so its ghosts
    show a frame later.
  - **Settings:** while Onion skin is on in Animate mode, the timeline's settings row
    (after Frame rate and Loop) shows **Onion skin**: **Before**, **After** (0 to 10 each)
    and **Every** (1 to 60 `fr`), the same number fields as Duration and Frame rate (typed,
    committed on Enter or leaving the field, Escape restores); a value is stored as a whole
    number within its limits (below the least, the least) and the field then shows what was
    stored (2.4 shows 2, 0 in Every shows 1). Kept per tab with the toggle. At 960 px or
    narrower the timeline hides its fields' labels; this group keeps its own, so Before and
    After never show as two bare numbers (owner decision, 2026-12-03).
- **Motion paths:** for the selected bone (its tip; a zero-length bone's pivot) and each
  selected layer (the centre of its own box, a group's spanning its contents, carried by its
  transform, groups and bone), the path it travels from 0 to the document's duration: one
  point per whole frame (a shorter last one included) and the end, at most 600 (a coarser
  whole-frame stride beyond), plus a point at each key time, so a key between coarse samples
  is on the line; drawn as a line in the `--svg-motion-path` token colour with a dot at each
  key, within the animation, of the tracks that move it (position, rotation, scale and path
  shape; not paint, opacity or dashes): on itself, its groups and, for a group, everything in
  it; on the bones any of those hang from and their ancestors; and for a bone in an IK chain,
  on the chain's other bones (their offsets move the solved angles) and the target, but not
  the rotation keys of the chain's bones, which the solver overrides. A target that no such
  track keys, or that never moves, draws nothing and costs no sampling. Over the artwork and under the selection handles and bones; no pointer events;
  shown while playing too.
- **Cost:** both use the editor's sampler (`displayProjectAt`, `poseAt` with
  `boneWorldMatrices`), nothing of their own. A frame's bone pose is cached for the latest
  document version (the project object, which every edit replaces) and time (`cachedPoseAt`
  in `bones/pose.ts`), and so is the sampled document built from it, which the ghosts and
  the layers' paths share; scrubbing back and forth never samples a frame or solves its IK
  twice. Paths are cached for the latest version per selection. Only the latest version's
  samples are kept (an edit drops the older ones, even when nothing is drawn after it, so
  the undo history never keeps them), and turning an overlay off drops them all. A path and
  the sampler's bone-attached parts find their groups through one index of the document per
  sample, and the selected layers are sampled time by time, so each sampled document serves
  them all once, however many keys they have: selecting many layers stays cheap. On the humanoid walk sample the ghosts'
  sampling stays far below a 60 Hz frame (`onion sampling of the walker fits a frame`).
- **Loading:** the overlays, their sampling and the settings fields are one lazy module
  (`apps/svg/src/anim-overlay/`), imported on the first toggle, never at the editor's first
  open (quality.md, Budgets; the SVG first-open budget is unchanged). It is one of the SVG
  editor's on-use parts (`onUseAfterOpen` in `apps/web/src/shell-registry.ts`), so the
  installed app keeps it for a first use offline; should it fail to load, nothing is drawn.

## Save and export

All exports use `bones/pose.ts`; none ships a runtime.

- **Saved file and animated SVG** (CSS animations, as today). A part attached to a bone is
  wrapped, in place (so its draw order is kept), in one `<g>` per bone of its chain, root
  first, then a static `<g transform="matrix(…)">` with `W(setup)⁻¹`:

  ```svg
  <g class="b-hip"><g class="b-thigh"><g class="b-shin">
    <g transform="matrix(…)"><path id="shin" …/></g>
  </g></g></g>
  ```

  Each bone class carries that bone's local transform (`translate` then `rotate`) as a
  static style when the bone never moves, else as one `@keyframes` rule shared by every
  part on that chain, with the track's own easing per segment (`transform-box: view-box;
transform-origin: 0 0`). Bones driven by IK have their solved rotations baked, one
  keyframe per frame at the project's fps, dropping keys a linear interpolation reproduces
  within 0.05°. A part inside a group gets the `P⁻¹`/`P` matrices as static groups around
  the chain. Wrapper groups carry `data-gladoffice-bone` and are dropped when the file is
  imported without its metadata (dropping them changes nothing: together they are the
  identity in the setup pose). A document with bones but no tracks is saved the same way.
  A document without bones writes exactly what it wrote
  before.

- **Static SVG and PNG:** the pose at the playhead, each attached part with `D` folded
  into its transform; no wrappers.
- **Lottie** (transforms follow the players' rules: the anchor lands at the position, skew
  as lottie-web composes it; svg-editor.md, Export)**:** each bone is a null layer (`ty: 3`) parented to its parent bone's layer,
  with position and rotation from the bone's tracks (IK baked per frame as above). Each
  attached part's layer is parented to a null layer that holds `W(setup)⁻¹` and is
  parented to the bone's layer, so the part's own transform and tracks are written
  unchanged. Layer order (draw order) is the artwork's; inside a layer the shape items follow
  the Lottie conventions (svg-editor.md, Export: top item first, stroke before fill). A group that contains attached
  parts is written as a null layer and its children as separate layers (the group's
  opacity is multiplied into them, since Lottie parenting does not pass opacity down); a
  group that is itself attached is one layer, and attachments of parts inside it are
  ignored there. Baked IK keys are exact at the kept frames and within about 0.2 px
  between them.
- **Video, GIF, frame sequence:** frames are rendered from the sampler at
  `frame / fps` (svg-editor.md, Export); bones need nothing special there.
- **Lottie import** does not create bones: a parented layer imports inside one group per
  parent, with the parent's transform and tracks; null layers draw nothing.

## Limits of this version

No mesh deformation or weights, no bone scale or shear, no IK mix, stretch or chains
longer than two bones, no constraints other than IK, no skins, no events, no importer for
other skeleton formats.

## Acceptance

Unit tests in `apps/svg/src/bones/*.test.ts` and beside the commands, exporters and
components they cover; E2E `e2e/web/svg-bones.spec.ts`:

- `a child bone's world matrix is its parents' chain`
- `a part attached in the setup pose does not move, and follows its bone's rotation about the pivot`
- `a part inside a group follows its bone in artboard space`
- `two-bone IK reaches a target in range with either bend`
- `two-bone IK straightens toward a target out of reach and never returns NaN`
- `one-bone IK points at the target`
- `an IK chain ignores its bones' rotation tracks`
- `the bone tool makes a root bone, a child at the tip and a zero-length bone`
- `a zero-length bone shows as a cross at once`
- `a bone's tip wins over the selection handles while bones show`
- `selecting a bone outlines its attached parts`
- `the Bones panel lists each bone's parts and a click selects the part`
- `the empty Bones tab in Animate says the Bone tool is Design mode only`
- `the IK controls explain themselves in tooltips`
- `rotating a bone in Design mode carries its parts and children in one undo step`
- `Alt-dragging a bone in Design mode leaves parts and children in place`
- `rotating a bone in Animate mode with auto-key writes a rotation keyframe`
- `a bone pose previewed with auto-key off shows a toast once`
- `auto-key keys a bone's start value at 0 when it creates the track later`
- `deleting a bone reparents its children, detaches its parts and removes its tracks and IK`
- `reparenting a bone keeps its world place and refuses its own descendant`
- `bones, attachments, IK and bone tracks survive save and reopen`
- `a file without bones saves the same bytes as before`
- `animated SVG wraps an attached part in its bone chain and keeps the draw order`
- `the exported animated SVG's computed part matrices match the sampler at several times` (E2E)
- `IK rotations are baked per frame and thinned within tolerance`
- `Lottie export parents part layers to bone null layers and matches the sampler's matrices`
- `static SVG and PNG export the pose at the playhead`
- `a two-bone leg with IK is built, keyed, played and exported` (E2E)
- `the bone properties are labelled Rotation and Length`
- `the arrow keys move an attached part as a drag does`
- `onion ghost times step from the playhead's frame, wrap when the document loops and skip the playhead`
- `onion ghosts fade with distance and take the before and after token colours`
- `ghost documents are cached per document version and frame`
- `a frame's pose is solved once per document version`
- `onion sampling of the walker fits a frame`
- `onion ghosts follow the playhead once it rests`
- `a pause shows the ghosts of the paused frame at once`
- `imported markup in a ghost takes no focus, no pointer and no node id`
- `a motion path passes through every key of its tracks, even between coarse samples`
- `a motion path marks only the keys that move it, within the animation`
- `a group's path follows the centre of its own box, turned with it`
- `the overlays keep the samples of the latest document version only, and let them go`
- `motion paths of many selected layers stay cheap`
- `bone-attached layers find their groups without searching the document per sample`
- `selected layers share each sampled document, however many keys they have`
- `a group moves with its contents' keys`
- `an IK chain moves with the offsets of its bones, not the rotation keys the solver overrides`
- `a last frame shorter than the others is still a frame`
- `a layer that stops moving lets the old samples go`
- `a build with the SVG editor off writes the preload lists without it` (apps/web)
- `onion skin shows ghosts under the artwork and leaves the export unchanged` (E2E: a scrub with the ghosts on takes about as long as with them off)
- `a motion path samples a bone tip every frame with dots at the keys that move it`
- `a motion path follows a layer carried by its bone and caps its samples`
- `the onion skin and motion paths change neither the document nor the undo history`
- `View › Onion skin and Shift+O toggle the ghosts in Animate mode only`
- `onion skin shows ghosts under the artwork and leaves the export unchanged` (E2E)
