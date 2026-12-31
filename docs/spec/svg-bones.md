<!-- SPDX-License-Identifier: Apache-2.0 -->

# SVG editor: 2D bone (skeletal) animation

Owner decision, 2026-11-11: characters made of parts (head, torso, arms, legs) on a bone
hierarchy with pivots, keyframed rotations and two-bone IK for limbs; exports animated
SVG, Lottie, video and a frame sequence. Part of the SVG editor
([svg-editor.md](svg-editor.md)): it was built on the `beta` branch, which was merged into
`next` and retired on 2026-11-14, and ships with the editor in Alpha behind `FEATURE_SVG`. Mesh deformation (a path
bending over several bones) is a Beta addition (Mesh skinning).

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
  region attachments, DragonBones slots). A path may bend over more bones (Mesh skinning).
- **IK is a constraint with a target** (Spine, DragonBones, Rive): the animator moves a
  target and the two bones of a limb follow, with a bend direction. The target is keyed;
  the bones' rotations are solved.
- **Auto-key** in the animation mode: rotating a bone at the playhead writes a keyframe
  (already how the SVG editor keys shapes).

No runtime or code from those tools is used. Spine's runtimes need a Spine licence and are
never used. DragonBones JSON is imported (below); Rive is a candidate later, by licence.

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
  /** 0–1: how much of the solved pose is used over the FK pose; absent means 1 */
  mix?: number
  /** px, at least 0: a two-bone limb eases out over this distance near full reach; absent means 0 */
  softness?: number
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
} // a bone track: `nodeId` is '' and unused; `ikMix` and `ikBend` key IK (below)
```

- The values in `bones` are the **setup pose**. Bone tracks animate `x`, `y` and `rotation`
  (the existing `AnimatableProperty` names; the last bone of an IK chain also keys the
  constraint's `ikMix` and `ikBend`, IK below), with the same keyframes and easing as
  node tracks. Rotation interpolates as a plain number, so 350° to 370° turns 20° and
  several turns are possible.
- A bone's local matrix is `translate(x, y) · rotate(rotation)`; its world matrix is its
  parent's world matrix times its local one (a stretched parent: Stretch, below).
- **Binding.** A part (any node, a group too) with `boneId` is drawn with one more matrix
  in front of its own: `D = W(t) · W(setup)⁻¹`, where `W` is the bone's world matrix now
  and in the setup pose. A part inside a group takes `P⁻¹ · D · P` (`P`: the world matrix of
  the part's parent group), so `D` always acts in artboard space. A part inside a group
  that is itself attached moves with both (the group's `D`, then its own).
- **Attaching and detaching never move the drawing on screen** (owner rule, 2026-12-02;
  deleting a bone detaches its parts the same way).
  They act in the pose shown: Design mode's (the setup pose with IK solved, which differs
  from the setup pose after a chain's bone is turned without its target) or, in Animate
  mode, the pose at the playhead. The view is the drawing as shown (`BoneView`: the time,
  whether the setup pose is used, and a pose preview posed with auto-key off): node tracks
  are sampled at the playhead in both modes, so an animated group around a part counts as it
  is drawn (review 2026-12-03), and a previewed pose counts as shown (review 2026-12-04).
  The edit ends the preview (any change to the document does), so the result is placed in
  the pose shown after it: a part detached from inside an attached group stays where it was
  while the group goes back to its keyed pose (review 2026-12-05).
  The part's own transform, and that of each attached part inside it (outermost first), is
  rewritten so its drawn matrix in that view after the change equals the one before: its
  place and turn change by the same amount (its `x`, `y` and `rotation` tracks too), its
  scales by the same factor (its `scaleX` and `scaleY` tracks too, by the factor of the
  scale shown, so keys scale even where the setup scale is 0; review 2026-12-05), and its skew is the one
  the new matrix needs (none when it needs none); deleting a bone compares with the drawing
  after the whole deletion (its IK constraint gone, chains re-solved). The agent's
  `attach`, `detach` and `removeBone` use Design mode's pose. A part with its own position or rotation
  keys keeps its look at the playhead only as far as the shifted keys allow.
- **IK**, solved after the tracks are sampled and before the world matrices are used, in
  the order of `ik`:
  - one bone: its rotation is set so its x axis points at the target's origin;
  - two bones `[a, b]` (`b` a child of `a`): `l1` is the distance from `a`'s origin to
    `b`'s origin (`b`'s offset in `a`'s space; its angle is added to `a`'s solved
    rotation), `l2` is `b.length`. The target distance is clamped to
    `[|l1 − l2|, l1 + l2]`; the law of cosines gives both angles; `bend` chooses the
    elbow's side. A target out of reach leaves the limb straight, pointing at it. Zero
    lengths never divide by zero (the pose is left as sampled).
  - **Softness and mix** (owner approval 2026-12-02 15:45: IK softness and mix moved into
    Alpha, the interface included; the mix and keying rules are item 2 of the DragonBones
    notes of that day, ideas only, no code taken):
  - **Softness** `s` (two bones only): with `m = l1 + l2`, a target distance `d` above
    `m − s` is eased before the clamp: `d' = m − s + s·(1 − (1 − u)²)` with
    `u = (d − (m − s)) / 2s`, and `d' = m` from `d ≥ m + s`. The limb is fully straight
    only when the target is `s` beyond its reach, and the solved distance changes without a
    kink in speed as the target crosses into and out of reach, so the limb eases out instead
    of snapping straight. Softness 0 (or absent) is the hard clamp above; a one-bone chain
    has none.
  - **Mix** `k` (0–1): each chain bone's rotation is `fk + k·(ik − fk)`, where `fk` is its
    rotation before the constraint (setup pose, rotation tracks, a preview) and `ik` the
    solved one, the turn nearest `fk`, so the blend is of joint angles along the shorter
    arc, never of positions, and the limb keeps its lengths. Mix 0 is the FK pose, mix 1 the
    solved pose.
  - Rotation tracks of a bone inside an IK chain are ignored while the constraint's mix is
    1 and has no keys (the timeline shows them greyed); otherwise they are the FK pose the
    mix blends with, keyed and shown as usual.
  - **Keyed mix and bend:** `ikMix` and `ikBend` are bone tracks of the chain's **last**
    bone (a bone is in at most one constraint, so it names the constraint); a keyed value
    wins over the constraint's own, so a hand can be pinned to a wall and let go. `ikMix`
    interpolates with each key's easing like any number, then is clamped to 0–1; `ikBend`
    holds each key's sign until the next key, and before the first key it is the first
    key's. Design mode uses the constraint's own values. Softness is not keyed. Removing a
    constraint, or a bone of it, removes these tracks. A library motion that replaces a chain
    in full from its start (not additive, weight 1 at its start, nothing keying the
    target yet; the same condition as its bend flip) plays it at full IK: it sets the
    constraint's mix back to 1 and, on a chain with these tracks, replaces their keys inside
    the motion's span with `ikMix` 1 and the motion's bend at its start and end; keys outside
    the span stay, and between them and those edge keys Mix interpolates and Bend holds as
    usual. Any other motion writes no `ikMix` or `ikBend` keys, leaves the chain's mix, bend
    and their keys unchanged, and solves the limb with them (svg-asset-library.md, 10). `redundant_keys`
    skips `ikBend` (held keys), and motion paths count `ikMix` and `ikBend` keys as motion.
  - `mix` and `softness` are written only when they differ from their defaults, so a file
    without them saves the same bytes as before. The reader treats a mix outside 0–1 or a
    negative or non-finite softness as a malformed constraint (dropped with its warning, as
    a bad `bend`), and drops an `ikMix` or `ikBend` track on a node or on a bone that ends
    no constraint. The fields and the two track properties are additive (`version` stays 1).
  - A constraint that cannot be solved is skipped: a missing bone, a chain whose second
    bone is not a child of the first, a target inside the chain or under it. A bone is in
    at most one constraint.
  - A solved rotation is the turn nearest to the bone's current rotation, and baked
    rotations are unwrapped from frame to frame, so a limb never spins the long way round.
- Everything above is one pure module, `apps/svg/src/bones/` (`pose.ts`: sample bones,
  solve IK, world matrices, part matrices; `ik.ts`: the solver; `matrix.ts` if the editor
  has no 2D matrix helper yet), with no DOM and no Svelte, so the canvas, every exporter
  and the tests use the same numbers.

### Stretch (Beta)

A bone may be stretched along its own x axis over time: squash and stretch, and the scale
DragonBones gives its bones. Only a track holds it (property `scaleX` of a bone, 1: as
drawn, at least 0.01); the setup pose has none, since there the drawing itself is changed.

- The bone's parts are drawn with `D = W(t) · S(t) · W(setup)⁻¹`, `S = scale(s, 1)`.
- A child bone takes no stretch. It keeps its place on the stretched bone: its `x` counts
  `s` times, its `y`, its turn and its own parts stay (`placedPose`). So a forearm stays at
  the elbow of a stretched upper arm, and is not stretched.
- IK solves the limb with its stretched lengths (it reaches farther) and turns it as before; it
  never stretches a limb by itself.
- **Editing:** Animate mode's Properties of a bone show **Scale X** with its keyframe button;
  the timeline has its row, the curve editor its curve. No canvas handle.
- **Export:** the animated SVG writes the stretch on one more `<g>` inside the bone's own, round
  the part only, and Lottie on a null layer between the bone's and the part's; a child's `x`
  keys are the parent's stretch keys times its `x`, with their easing. A child whose own `x` or `y` is
  keyed too is baked per frame with the bones of IK chains. No runtime.
- A file with such a track is model minor 3, so an older version opens it read-only.
- A back easing towards a stretch near 0 may pass below 0.01 between two keys: the editor stops
  at 0.01, the exports follow the easing.
- Agents: `setKeys {bone, property: "scaleX"}`; `svg_read` with a time lists `scaleX`.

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
    "Auto-key is off: this pose is not saved." (once until auto-key is switched again);
    giving the property its keyed value again shows that value.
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
  attached parts are detached and keep the look shown (Binding); its tracks and any IK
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
- **Mix and Softness:** with a bone of a constraint selected, Properties › IK shows, under
  the constraint's name and Flip bend, number fields like the bone's own: **Mix** in
  percent (0–100 %, default 100) and, for a two-bone chain, **Softness** in px (at least 0,
  default 0). One typed value is one undo step; a Mix out of range is clamped before it is
  set or keyed. Design mode sets the
  constraint's own values. In Animate mode Mix shows the value at the playhead and has the
  keyframe button; an edit keys it at the playhead when it has keys or auto-key is on (a new
  track after 0 also keys the value before the edit at 0, as for bones), else it sets the
  constraint's own value. **Flip bend** (here and in the Bones panel) follows the same rule
  for `ikBend`. Softness sets the constraint's own value in both modes. With a mix below 1
  or keyed, the Rotation field of a chain bone shows and keys its FK rotation. The keyed
  settings are timeline rows of the chain's last bone, "IK mix" and "IK bend". Tooltips: Mix
  "How much the IK pose is used: 0 % keeps the bones' own rotation, 100 % follows the
  target"; Softness "The limb eases out over this distance before it is fully straight,
  instead of snapping straight". They are part of the Properties panel's bone section,
  which loads when a bone is first selected.
- **Properties of a bone:** name, X, Y, Rotation, Length (full words, never cut); in
  Animate mode X, Y and rotation have the keyframe button like a shape's properties.
- **Timeline:** bone tracks are rows like node tracks, labelled with the bone's name and
  a bone glyph; selecting a bone shows its rows; keys move, copy, delete and ease as any
  other. A bend holds each key, so its segments are drawn held and offer no easing, and a
  selection with other keys eases only those. A paste of IK keys whose constraint is gone adds
  nothing (2026-12-31).
- Deleting or reparenting a bone, and carrying parts in Design mode, keep the world place
  of the setup pose; position tracks of the moved bones and parts are shifted by the same
  change so the animation keeps its shape.
- Undo and redo cover every bone command. Copying parts to another document drops their
  `boneId`. Deleting a part leaves the bone.

## Rig by layer names (Beta)

A person drawn anywhere gets the standard humanoid rig in one step when its layers are named
for the rig's bones (svg-asset-library.md, 6): the bones, the attached parts, the arms' and
legs' IK, and with them the motion library. `apps/svg/src/library/auto-rig.ts` finds the
joints and hands them to `rigAsset`, which opens the library's own assets.

- **Names:** a layer of any kind named `chest`, `head`, `upper-arm-l`, `forearm-l`,
  `thigh-l`, `shin-l`, `foot-l` and the same with `-r` (the person's right side); `hand-l`,
  `hand-r`, `hips`, `spine` and `neck` when drawn apart. Case, spaces, underscores and dots do
  not matter, and `left` and `right` are `l` and `r`. Several layers may carry one name. A part
  may lie inside another (a forearm in its upper arm's group): then the layers around it are
  attached one by one and the group is not, so the draw order stays and nothing moves twice.
- **Joints** come from the parts' boxes: a joint is the middle of two neighbours' overlap (or
  of the gap between them), the far end of a limb's first and last part lies across its middle
  from the joint it has. The hips lie between the hip joints, the waist and the ribcage at a
  fifth and a half of the way to the neck. A knee or elbow off the limb's line by less than an
  eighth of its length, and to the wrong side, goes onto the line, so that the rig chooses the bend (just past
  it for the left arm of a front view, whose elbow also bends away from the body):
  boxes tell no more. Nothing drawn moves; a joint is put right by dragging it with Alt.
- **View:** `side` when both feet point the same way from their shins, else `front`; it chooses
  the motions offered. Motions are made for a side view facing right.
- **Where:** the empty Bones panel shows **Rig by layer names** when three or more layers have
  such names; a needed layer that is missing is named in a toast. The op `autoRig {view?}`
  (assistant, CLI, MCP) refuses likewise, refuses a drawing with bones, and warns
  (`faces_left`) of a side view facing left. `svg_read`'s `hint` offers it when the names fit.
- **Not done:** animals (`quadruped-v1`), other tools' names for the same parts, and mirroring a
  person who faces left.
- Tests: `library/auto-rig.test.ts`; `the Bones panel rigs a drawing by its layers' names`.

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
transform-origin: 0 0`). Bones in an IK chain (at any mix) have their solved rotations baked, one
  keyframe per frame at the project's fps, dropping keys a linear interpolation reproduces
  closely enough that every attached part stays within 0.2 px of where the editor draws it
  at every frame (`PART_ERROR`, owner decision 2026-12-02, replacing a fixed 0.05° per bone,
  which let long chains drift past 0.5 px). The bound is verified, not estimated (review
  2026-12-04, replacing bounds worked out from each bone's reach or rate, which missed
  cancelling turns and animated artwork): each baked bone is first thinned cheaply (samples
  within 0.05° and 0.05 units of the line between kept ones are dropped; one pass keeping the
  slopes from the last kept sample that every dropped one still allows, so a long run costs
  its length, not its square; a motion's body lowered for a planted leg likewise weighs
  only the frames within its spread, `spreadDrops`); then, on every
  pass, at every frame where a sample was dropped, the rig is posed from the kept samples as the exporters
  interpolate them (linearly) and every attached part a baked bone moves (its bone's chain
  and those of attached groups around it) is drawn from it and from the sampler's pose, as
  the editor draws it at that frame (layer tracks, groups on other bones and a bone counted
  twice included), and the corners of its painted box as drawn at that frame (an animated
  shape or child counts; the stroke reaches half its width past the outline, times its miter
  limit for a miter join (the layer's kept `stroke-miterlimit`, else SVG's default 4) and √2
  for square caps, and end markers, each a box four stroke widths across, 4√2 widths; review
  2026-12-06) are compared. Where a corner
  lies more than 0.2 px off, that frame's samples of the part's baked bones are kept, and
  every frame is checked again, since a sample put back for one part changes the others on
  its bone (review 2026-12-05); a pass that puts nothing back ends the check, and after 8
  passes every frame of every baked bone is kept. A part's box is measured once unless it or
  a node inside it is animated, and the document is sampled per frame only when such a part
  or a node on a part's group chain is (an unrelated track costs nothing). Only the bones
  the parts hang from are posed again, so a verification pass costs less than the sampling
  pass (the IK is not solved again); a bake takes at most 1.5 times the sampling pass. Every
  point of a part lies inside its box, so a part within the error at its box corners is
  within it everywhere (both drawings are affine): a path's box holds its curves and arcs
  (each segment as cubics, arcs as SVG draws them with their radii scaled up as needed and
  their large-arc and sweep flags, and the control points; a straight segment adds its ends
  alone, and boxes are found in one loop, so a path of any length has one; no list is spread
  into a call's arguments anywhere in the bones or the exporters). Frame times are
  `i · 1000 / fps`, by multiplication, never by adding a step (a sum drifts: frame 60 of
  60 fps would fall before 1000 ms), and the last frame is the duration exactly (at 29.97 fps
  over 1001 ms the product falls a hair short of it; review 2026-12-06). Frames are counted
  only where an export samples them one by one (IK baked, a group drawn per frame, a bone
  segment whose properties ease differently, and the same for a layer's move, turn and
  scale, written as one CSS transform: a held move beside a linear turn no longer steps the
  turn, audit 2026-12-16), one at a time, never as a list of every
  time; an export that would sample more than `MAX_SAMPLED_FRAMES` = 216,000 frames (an
  hour at 60 fps) is refused with `TooManyFramesError`, which names the count and asks for a
  shorter animation or a lower frame rate. The editor says the same in its language
  (`export.tooManyFrames`), in the shell's notice for a save and in the Export dialog, whose
  other tabs keep working. Opening a file whose model would need more still
  works: its markup counts as not the model's own (review 2026-12-06).
  Sizes of the library samples with each motion (animated SVG / Lottie, bytes, a fixed
  0.05° per bone → verified 0.2 px): walker idle 31,352 → 31,697 / 82,598 → 83,358, walk
  90,910 → 91,276 / 219,534 → 220,268, run 91,437 / 221,351 unchanged, wave 37,951 /
  98,386 unchanged, sit 49,349 → 51,399 / 124,543 → 129,083, jump 70,407 → 70,805 /
  164,504 → 165,274, talk 54,469 → 55,245 / 137,837 → 139,565; quadruped idle 31,198 /
  64,976 → 65,092, walk and run unchanged, sit 53,947 / 112,814 unchanged. With one-key
  properties written static (review 2026-12-05) the animated SVGs are unchanged and the
  Lottie files shrink: walker idle 82,210, walk 214,822, run 215,779, wave 97,002, sit
  126,763, jump 161,946, talk 136,899; quadruped idle 64,480, walk 227,826, run 230,218,
  sit 110,470. With ten significant digits in matrices (review 2026-12-06) each animated
  SVG grows by about 300 bytes (walker idle 32,001, walk 91,580; quadruped idle 31,550,
  walk 109,454). A part inside a group gets the `P⁻¹`/`P` matrices as static groups around
  the chain; when a group around it has transform tracks, `P` changes over time, and those
  two groups are animated instead (`matrix()` keyframes at every frame, linear between them:
  exact at every frame; review 2026-12-04). Every such animated group is then drawn per
  frame too: its own transform is written as the same `matrix()` keyframes, from the same
  sampled document, so the group and its parts' wrappers never ease differently (review
  2026-12-05). Where one of these groups' own tracks changes at once (two keys at one time, or
  the end of a held key), the document is also sampled at the change and 0.1 ms before it (and after
  it, for two keys at one time), so the group jumps between two frames and every frame stays as
  the canvas draws it (2026-12-31).
  The document is sampled once per frame for all of them, and the wrappers are
  shared: one `P⁻¹` animation per parent group and one `W(setup)⁻¹ · P` per parent group
  and bone, whatever the number of parts. Matrix entries are written with ten significant
  digits, not a fixed count of decimals, so a tiny scale (0.0001) keeps its precision
  (review 2026-12-06). Wrapper groups carry `data-gladoffice-bone` and are dropped when the file is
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
  ignored there. Baked IK keys are the same as the animated SVG's (exact at the kept frames,
  parts within 0.2 px at every frame). Two keys at one time (a jump) stay two keys, so the
  value before the jump is kept (found by the long random sessions, 2026-12-02); a jump on a
  frame shows the value arriving before it on that frame, as the sampler does: the later key
  is written a millionth of a frame after it, or less where the next key is nearer, so keys
  never change order (reviews 2026-12-03 and 2026-12-04). A jump at a track's last key time
  keeps both keys at that time (the sampler shows the last value there). A position whose x
  or y track has a jump is written per axis (`"s": true`, x and y each with their own keys),
  so a jump at the end of one axis's track stays at the end of that track. A property with
  one value throughout (one key, or equal keys at one time) is written static: players need
  two keys to animate (lottie-web reads the next key's time). When every key of a track is
  at one time, the sampler shows the first value at that time and the last after it, so the
  later keys there are written a millionth of a frame apart (review 2026-12-05). The later
  keys of any jump stay before the next whole frame, so a jump a hair before a frame shows
  its later value on that frame, as the sampler does (review 2026-12-06).
- **Video, GIF, frame sequence:** frames are rendered from the sampler at
  `frame / fps` (svg-editor.md, Export); bones need nothing special there.
- **Lottie import** does not create bones: a parented layer imports inside one group per
  parent, with the parent's transform and tracks; null layers draw nothing.

## Motions for agents (2026-12-07)

An opened rigged asset's motions (the Bones panel's Motion menu, svg-asset-library.md, 10;
a pixel asset's clips, 15) are `svg_read`'s `motions` (`motionsFor`) and `svg_apply`'s
`applyMotion {motion, at?}` (`ApplyMotionCommand`), in the app, the CLI and MCP alike
(svg-editor.md, AI, `bones`); on a rigged asset its `mask`, `crossfade`, `additive` and
`weight` blend the motion with the keys already there (svg-asset-library.md, 10, Blending). The keys it writes are the menu's, so the checks below read them
as they read the menu's.

## Checks for agents (2026-12-02)

From the comparison of 2D bone editors (2026-12-02, items 2 and 12): the agent reads what is
likely wrong with an animation and how to fix it, with no new interface. Warnings only: no op,
save or export is ever refused because of them.

- **`checks` in `svg_read`** (`describeSvg`: the in-app tool and the opening context, CLI
  `svg read`, MCP `svg_read`) when the whole document is read (no `ids`): a list of
  `{code, message, …where, fix?}`. `fix` is one op for `svg_apply`, as JSON text, when one op
  resolves it. At most 20 are listed, then `checksMore` counts the rest. The module is
  `apps/svg/src/agent/animation-check.ts` (pure; the foot geometry is the motion library's,
  `library/motion.ts`). The codes:
  - `bone_spin`: a bone's rotation keys change by more than half a turn and less than a
    full one between two adjacent keys, usually a wrap-around (350° then 10° turns 340° back,
    where 370° turns 20° on); a full turn or more is taken as a deliberate spin (a wheel). The
    first such step of a track is named, with the bone and the two times; `fix` keys that
    value and the ones after it the short way (the same whole turns added, their easing
    kept). A rotation track that an IK chain ignores is skipped.
  - `ik_out_of_reach`: a two-bone IK target lies farther from the chain's pivot than the
    limb's length (`l1 + l2`) by more than 3 px and 2 % of it, at some sampled time (each
    frame at the document's fps, at most 600 samples, plus each key time of the target): the
    limb straightens and points at it. Names the constraint, the target, the time span and
    the largest gap.
  - `foot_slide`: on a standard rig (svg-asset-library.md, 6) only. The feet are the bones its
    motions list in `contact`; each is measured on its drawing as the motion library measures
    it (`footSlides` in `library/motion.ts`). The foot stands where its lowest point is within
    5 units of the ground of the setup pose (above or below it: a foot sunk far into the
    ground is not standing) and of the lowest it goes, and its contact point
    (the lowest point, while the same point stays lowest) moves along the ground slower than
    0.08 units per ms (faster is the foot leaving: a toe dragged as the leg swings off), for
    150 ms or more. A stance whose contact point drifts more than 4 units from where it stood
    is a slide; rolling over the heel or the toe moves the contact point by nothing. Names
    the foot, the span and the distance. A foot dragged fast along the ground reads as
    leaving and is not named.
  - `redundant_keys`: inner keys of a number track that change nothing: removing them
    together changes no value sampled at each frame and each key time by more than 0.001
    (equal within rounding, so the thinned keys a motion writes are never named). The first
    and last keys bound the animated span and are never named, nor is a key that shares its
    time with another (a jump: `removeKeys` names a key by its time); at most 32 keys in a
    row are named, so the check stays linear in the keys. Bone and layer tracks of numbers
    are checked. `fix` is `removeKeys` with their exact times (the message rounds them).
    The extra sample times of the bone checks are the IK targets' key times only (other
    tracks, however dense, do not change them); with more than 600 of them, the frames alone
    are sampled.
- **`checks` in `svg_apply`'s result** (in the app, the CLI and MCP): after a batch that
  changed bones, IK or tracks, the checks the batch brought in (those the drawing did not
  have before, compared by code and what they name).
- **Next-step hints:** `svg_read` of the whole document carries one `hint` when a rig is
  half made: bones with no part attached (`attach`, with an example), or IK whose targets
  have no keys (`setKeys` on a target, with an example).
- **Copyable examples in errors:** the bone and key errors an agent most often meets end
  with `Try: {…}`, a correct op for the same case: a key op naming neither or both of `node`
  and `bone`; a bone property other than `x`, `y` and `rotation`; a key past the duration
  (`setTiming`); `addIk` on a chain that already has IK (`removeIk`); a bone reparented under
  itself (`"parent": null`). An example's key values are ones its property takes (a number
  for a bone property). For an op on existing keys (`moveKey`, `removeKeys`, `removeTrack`)
  on a property a bone cannot take, the example names a bone property whose track has the
  keys it names, and there is no `Try:` when the bone has no such track (review
  2026-12-04). `setKeys` of the rotation of a bone in an IK chain is applied
  and warned (`ik_ignores_keys`) with `Try:` keying the chain's target.
- **IK settings for agents:** `addIk` takes `mix` (0–1) and `softness` (px, two bones);
  `setIk {id, mix?, softness?}` changes the constraint's own values; `setKeys` on the
  chain's last bone keys `ikMix` (0–1) and `ikBend` (1 or −1), and on any other bone they
  are refused with a `Try:` naming that bone. `svg_read` lists a constraint's `mix` and
  `softness` when set. The `ik_ignores_keys` warnings of `addIk` and `setKeys` are given
  only while the mix is 1 and not keyed. The same ops serve the in-app assistant, the CLI
  (`svg apply`) and MCP (`svg_apply`).
- **Batches:** a batch whose later op fails changes nothing, bone ops included: no bone,
  key, attachment or constraint of its earlier ops stays, in the app (no undo step) or in the
  CLI's strict mode (the file's bytes are kept).
- **Known and left as they are (2026-12-02):** the library's fox run straightens its hind
  legs about 7 px past their length for about 100 ms a stride (a fading paw correction), so
  `ik_out_of_reach` names `hind-l-ik` and `hind-r-ik` there; a motion's greedy thinning
  (0.1 per track) now and then keeps a key its neighbours give within rounding, which
  `redundant_keys` names; a foot dragged fast along the ground reads as leaving and is not
  a `foot_slide`.

## Randomised edit sessions (2026-12-02)

`apps/svg/src/bones/session.test.ts` plays seeded random sessions on the standard rigs
(the humanoid-v1 walker and the quadruped-v1 dog of the checker's fixtures, opened as the
editor opens them) through the editor's own commands and history: add, move, turn, resize,
reparent and remove bones; attach and detach parts; add and remove IK and flip its bend;
set and remove keys on bone tracks; apply a motion; undo and redo. After every step and at
the end:

- no number in the document, the pose or a part's matrix is NaN or infinite;
- attaching or detaching moves nothing in Design mode's view (each node's drawn matrix is
  unchanged), also when that view is not the setup pose itself (an IK chain re-solved,
  Binding), and deleting a bone moves none of the parts it detaches (those with no attached
  group around them: other parts follow its IK constraint going); a fixed case beside the
  sessions turns a chain's bone without its target and attaches, re-attaches, detaches and
  deletes a bone there, and attaches and detaches at the playhead in Animate mode;
- undoing every step gives the opening document and redoing every step the last one (deep
  equal), and no step changed an earlier document (each kept copy still equals it);
- at the end, the animated SVG (its CSS played as a browser does) and the Lottie (its layers
  played as players do) put every attached path where the editor's sampler draws it, at
  eight frames spread over the duration, within the part error (0.2 px, plus 0.01 for the
  written numbers; review 2026-12-03); Lottie only where one node of the path's chain is
  attached (an attached group is one Lottie layer, Save and export).

Seeds are fixed, so a failure names its seed and step; the normal suite runs a few short
sessions per rig, `GLADOFFICE_BONES_FUZZ=long` many long ones.

## Limits of this version

No weights set by hand, no bone scale across the bone or in the setup pose, no shear, no IK stretch, no keyed IK
softness, no IK chains longer than two bones, no constraints other than IK, no skins, no events, no importer for
other skeleton formats.

## Mesh skinning (Beta)

A path that bends over several bones: a sleeve over an elbow, a tail, hair. No triangle mesh is
laid over it: its own points move. Pictures, text and groups do not bend; another shape is turned
into a path first (Convert to path).

- **Model:** `PathNode.bendBoneIds?: BoneId[]`, further bones beside the path's own `boneId`. A
  path with none is a rigid part as before. No weights are stored. A file with such a path is
  model minor 4, so an older version opens it read-only; every other file keeps its bytes.
  Unknown bones are left out on reading; deleting a bone leaves the path on its others.
- **Shares:** each point weighs its bones by `1 / d⁴`, `d` its distance from the bone's line in the
  setup pose (at least 1), the sum 1. Only the chosen
  bones take part, so an arm by the body does not take the body along.
- **Points to bend at:** the drawing cuts each segment into pieces of at most a quarter of the
  shortest bone (16 at most), the outline unchanged; the document keeps its own points.
- **Drawing** (`bones/skin.ts`): a point takes its mix of the bones' `D` (Model,
  Binding), in the path's own space, and its handles turn and stretch as the drawing around it
  does (the change of the shares counts), so a smooth outline stays smooth. Linear blending thins a joint turned past about
  100°; there a joint is drawn overlapping, as two parts. In the setup pose the path is as drawn.
- **With a `pathD` track** the track gives the points and the bones move them. Keys of another
  shape than the path's own are weighed by themselves and keep their points uncut.
- **Editing:** Properties › **Bends with**, below Bone, for one selected path on a bone, in Design
  mode: choosing a bone adds it (✓) or takes it away. The Node tool edits the path where it is
  not bent (Design mode in the setup pose); bent, its points on screen are not the document's
  and it has no handles. Turning or moving one of its bones in Design mode fits that bone to
  the path, which stays; when all its bones move, it is carried. Detaching keeps the outline
  shown, `pathD` keys too.
- **Exports, no runtime** (`bones/skin-bake.ts`): the bent outline is written as the keys of a
  `pathD` track: `<animate>` of `d` in the animated SVG (CSS has no path keys that every browser
  plays) and `ks` keys in Lottie. Frames are dropped while every point and handle stays within
  the part error (0.2 px). The path is then inside no bone wrapper. Keys whose shape changes on
  the way are written frame by frame, each held; a held key, or one whose commands do not fit the
  next, jumps at the next frame, and stays a jump when the path is detached. Static SVG, PNG, PDF and video draw it bent.
- **Agents:** `attach {ids, bone, bendWith?}` (an empty list: rigid again); `svg_read` shows
  `bendWith`.
- **Not done:** shares set by hand (a weight brush), and dragging a bent path in Animate mode
  moves it at rest, so it follows the pointer only where its bones are not turned.

## DragonBones import (Beta)

File › Import Lottie… and the op `importLottie` (the app's AI, the CLI, MCP) also take a
DragonBones skeleton, JSON of format 5.5, 5.6 or 6.0: the `_ske.json` alone, which gives the
bones and their motion, or a `.zip` with it, its `_tex.json` and its PNG (a texture atlas or a file
for each picture). An attachment of the app's AI is the `.json` alone. It opens as a new drawing
(`io/dragonbones-import.ts`, our own code from the published format notes, loaded on use).

| DragonBones                                                 | Here                                                                   |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| the first `armature`, its bones with place, turn and length | the skeleton; the artboard is laid round the setup pose with a margin  |
| a slot, in drawing order                                    | a group attached to the slot's bone                                    |
| its image displays                                          | a picture each, cut from the atlas (8-bit PNG); the shown one opaque   |
| `displayFrame` (display switching)                          | held opacity keys on the slot's pictures                               |
| `color.aM`, `colorFrame`                                    | the group's opacity                                                    |
| `ik`: `chain`, `bendPositive`, `weight` and its frames      | an IK constraint of one or two bones, keyed mix and bend               |
| `translateFrame`, `rotateFrame` (turns by `clockwise`)      | the bone's x, y and rotation tracks                                    |
| `scaleFrame` x                                              | the bone's stretch                                                     |
| `tweenEasing`, `curve`                                      | linear, held or cubic keys; a curve through more points, a key at each |
| `defaultActions`' animation, else the first; `playTimes`    | the timeline; 0 loops, any other plays once                            |

**Left out**, said in the notice: other animations, meshes, nested skeletons, colour changes other
than the alpha, drawing order changes, deformations, a bone's scale in the setup pose, across the
bone or passed on to its children, skewing, and pictures that are not found (JPEG and WebP
pictures and atlas parts packed on their side count as such). Not said: other skins than the default
one, events, bounding boxes, and 6.0's physics and transform constraints. A file older than 5.5
is refused with that reason. Only the atlas parts in use are cut, and a file in the `.zip` that is
not JSON (macOS's hidden `._` files) is passed over.

## Acceptance

- DragonBones import (`io/dragonbones-import.test.ts`, on a skeleton made there): `its bones, slots
and pictures lie as the skeleton says, on the artboard`, `its animation moves the bones and swaps the
displays`, `a limb with IK reaches its target, and a keyed weight lets it go`, `says what it leaves
out`, `a picture goes where its bone goes`, `turns onward by clockwise from where the last turn
ended`, `a bone listed before its parent keeps it, and its limb both bones`, `a bend flips at its own
frame, and a hidden slot fades in`, `a zip made on macOS opens, its hidden files passed over`, `the importLottie op takes one too, for the AI, the CLI and MCP`, `is saved as an SVG that opens
as it was`.

Unit tests in `apps/svg/src/bones/*.test.ts` and beside the commands, exporters and
components they cover; E2E `e2e/web/svg-bones.spec.ts`:

- `bones/skin.test.ts`: `a path that bends over several bones` (drawing, exports, files, edits); `an error toast says when the bones could not be loaded` (`BoneOverlay-load.test.ts`); `attach bends a path over more bones, and says how a shape becomes one`; `Bends with adds and takes away further bones of a path, in Design mode`
- `a child bone's world matrix is its parents' chain`
- `a stretched bone stretches its own parts along its axis; a child moves with the tip, unstretched`
- `IK solves a limb with its stretched lengths`
- `animated SVG stretches a part round its bone and moves the child bones with it`
- `Lottie stretches a part on a layer of its own below the bone`
- `Scale X stretches a bone in Animate mode only, keyed as its other values`
- `a part attached in the setup pose does not move, and follows its bone's rotation about the pivot`
- `a part inside a group follows its bone in artboard space`
- `two-bone IK reaches a target in range with either bend`
- `two-bone IK straightens toward a target out of reach and never returns NaN`
- `one-bone IK points at the target`
- `an IK chain ignores its bones' rotation tracks`
- `softness keeps a two-bone limb bent at full reach and straight at reach plus softness`
- `softness is continuous across the reach boundary`
- `mix 0 is the FK pose, mix 1 the IK pose, and between blends the joint angles the short way`
- `with mix below 1 or keyed the chain's rotation tracks are the FK pose`
- `keyed mix and bend drive the constraint over time; bend holds until the next key`
- `removing a constraint or its bone removes its ikMix and ikBend tracks`
- `IK mix and softness survive save and reopen and are written only when set`
- `a malformed IK mix or softness drops the constraint; IK tracks on a node or a bone ending no chain are dropped`
- `a mixed chain is baked as the sampler poses it`
- `the IK section edits Mix and Softness, one undo step per edit`
- `a bend segment is shown held and offers no easing`
- `IK keys are pasted only while their constraint is there`
- `in Animate mode Mix and Flip bend key the constraint at the playhead`
- `addIk and setIk take mix and softness; setKeys keys ikMix and ikBend on the chain's last bone`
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
- `typing a previewed bone's old value again shows the old pose`
- `auto-key keys a bone's start value at 0 when it creates the track later`
- `deleting a bone reparents its children, detaches its parts and removes its tracks and IK`
- `reparenting a bone keeps its world place and refuses its own descendant`
- `bones, attachments, IK and bone tracks survive save and reopen`
- `a file without bones saves the same bytes as before`
- `animated SVG wraps an attached part in its bone chain and keeps the draw order`
- `the exported animated SVG's computed part matrices match the sampler at several times` (E2E)
- `IK rotations are baked per frame and thinned so every part stays within the part error`
- `a deep chain of IK-driven bones keeps every part within the part error at every frame, in both animated exports`
- `a part inside a group attached to an IK limb counts the limb, however far its own bone carries it`
- `the part error holds where a part is far from where its box first suggests (review 2026-12-03)`: `a part moved back towards the pivot by a group on another bone`, `a bone applied twice, to a group and to its child`, `a group whose own track carries the part far away`, `an arc drawn beyond its radii`
- `the kept samples are verified against the drawing at every frame (review 2026-12-04)`: `a bone applied twice whose two turns nearly cancel`, `an attached group whose unattached child is animated far out`, `an attached path whose shape grows during the animation`, `a large arc, its box as SVG draws it (large-arc and sweep flags)`, `baking 32 IK limbs beside 128 other bones costs at most 1.5 times sampling them`, `a sample put back for one part is checked again for the other parts on its bone (review 2026-12-05)`, `a stroked line, its painted outline within the part error (review 2026-12-05)`
- `an unrelated opacity track does not make the bake measure a still part every frame (review 2026-12-05)`
- `a path of 200,000 line segments has its box (no argument spread)`; `the painted box holds the stroke: half its width, a miter up to its limit` (`model/geometry.test.ts`)
- `a split position writes a one-key axis as a static value and an axis keyed at one time as a jump (review 2026-12-05)`
- `animated SVG plays an animated group and its parts from one sampled pose, at exact frame times (review 2026-12-05)`
- `a jump or a held key of an animated group around a part jumps at once, between two frames`
- `animated SVG ends on the pose at the duration and keeps tiny matrix entries exact (review 2026-12-06)`
- `animated SVG samples nothing per frame without groups to draw, and refuses too many frames (review 2026-12-06)`
- `a save with too many frames to sample says so` (`mount.test.ts`); `an animation with too many frames to sample says so instead of closing the dialog` (`ExportDialog.test.ts`)
- `a group of 150,000 children on an IK bone bakes (no argument spread) (review 2026-12-06)`
- `redundant_keys compares the exact frame times, never rounded ones (review 2026-12-06)`
- `detaching a part inside an attached group, a pose previewed, keeps it where it shows after the edit (review 2026-12-05)`
- `a jump on a frame shows the value arriving before it on that frame (review 2026-12-03)`
- `a jump at the end of one axis and keys a hair apart keep their order and values (review 2026-12-04)`
- `animated SVG puts a part inside an animated group where the sampler draws it (review 2026-12-04)`
- `a jump (two keys at one time) in a bone or layer position plays as the sampler draws it`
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
- `bone_spin flags a wrap-around between two rotation keys and its fix keys the short way`
- `ik_out_of_reach names the span where the target is beyond the limb`
- `ik_out_of_reach sees a target key between frames, whatever other tracks hold (review 2026-12-04)`
- `redundant_keys finds keys a line or a hold already gives, and removeKeys drops them`
- `redundant_keys never names a key that shares its time, and its fix keeps exact times (review 2026-12-03)`
- `redundant_keys stays linear on a dense track (review 2026-12-03)`
- `foot_slide finds a planted foot moving along the ground on a standard rig`
- `foot_slide does not count a foot far below the ground as standing (review 2026-12-03)`
- `every motion of the library on the pilot assets passes the checks`
- `svg_read lists the checks and a next-step hint; svg_apply reports the checks it brought in`
- `bone and key errors end with a copyable op that works`
- `a batch of bone ops that fails changes nothing`
- `random bone edit sessions on <rig> keep undo, redo, exports and the drawing consistent (seed <n>)` (one test per rig and seed: humanoid-v1 from seed 100, quadruped-v1 from seed 200)
- `attaching, detaching and deleting a bone keep the drawing where it is shown, with an IK chain re-solved in Design mode and at the playhead in Animate mode`
- `attaching at the playhead keeps a part in an animated group where it is shown`
- `deleting an IK target keeps the part it detaches where it is shown, inside a group on the chain`
- `attaching in a scaled group keeps a part with keyed scales or a skew where it is shown (review 2026-12-04)` (a setup scale of 0 too, review 2026-12-05)
- `detaching or deleting with a pose previewed (auto-key off) keeps the part where it is shown (review 2026-12-04)`
