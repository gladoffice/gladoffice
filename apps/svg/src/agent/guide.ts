// SPDX-License-Identifier: Apache-2.0
/**
 * The SVG guide (docs/spec/svg-editor.md, AI): one topic per op group, generated from the
 * catalog (each op with its fields as compact JSON schema) plus a few lines of how-to.
 * The CLI's `gladoffice guide svg [group]` and the in-app `guide {topic}` read the same.
 */
import { opGroupTopics, type GuideTopic, type OpCatalogBody } from '@gladoffice/platform/op-catalog'

/** The introduction of `guide svg`, before the groups. */
export const SVG_GUIDE_INTRO = [
  'SVG ops: a JSON array; every entry has "op". The batch is atomic: one rejected op changes nothing.',
  'Coordinates are artboard px, x to the right and y down; angles are degrees, clockwise; times are ms; colours #rrggbb or #rrggbbaa.',
  'Use the layer IDs from `svg_read` in `svg_apply`. Repeated reads of an unchanged plain SVG return the same IDs. A new layer or bone takes the id you give, else a free one the result lists.',
]

const HOW_TO: Record<string, string[]> = {
  shapes: [
    'How to: x, y of a layer is its position in its parent group (the artboard at the top level): a rectangle’s or image’s top-left, an ellipse’s centre, a line’s start, a path’s origin (0,0 of its d), a text’s baseline start. A polygon’s points are in the parent’s space; it is placed at their box.',
    'Layers are drawn in order: later layers are on top. index counts from the back (0 = bottom).',
    'clip groups the layers; the top-most becomes the clipping shape (not drawn) and the others show only inside it. releaseClip draws the shape again; svg_read marks a clipping group clip: true.',
    'mask groups the layers; the top-most becomes the opacity mask (not drawn): in luminance mode white shows the others and black hides them, in alpha mode its opacity does. releaseMask draws it again; svg_read marks a masked group mask: luminance or alpha.',
    'Rotation and scale turn about the anchor: a rectangle’s, image’s or shape’s centre, else the layer’s origin (an ellipse’s centre); svg_read shows any other anchor as ax, ay (a polygon added here turns about the centre of its box).',
    'Rounded corners: rx, and ry for elliptical ones (default rx). A pie, an open arc or a chord is an ellipse with startAngle and endAngle (degrees clockwise from the right; the outline runs from start to end) and arcType slice, arc or chord; equal angles make it whole again. It stays an editable ellipse; toPath turns it into a path.',
  ],
  style: [
    'How to: gradients use the shape’s own coordinates (px).',
    'blur and shadow turn and scale with the layer; svg_read lists an imported file’s filters, clip paths and masks as kept. blend is the CSS mix-blend-mode. Markers are four stroke widths wide, in the stroke colour.',
  ],
  arrange: [
    'How to: transform sets the base values; a property with keyframes shows its keys instead, so transform refuses it: change its keys with setKeys (or removeTrack first).',
    'align and distribute move layers by their boxes on the artboard; layers inside a selected group move with it.',
  ],
  path: [
    'How to: d is SVG path data in the path’s own coordinates (M, L, H, V, C, S, Q, T, A, Z, absolute or relative).',
    'reversePath, simplifyPath, breakPath and joinPath keep curves and carry pathD keys along. Each M starts a subpath; a closing point on the start is not an anchor. offsetPath refuses a path with pathD keys.',
    'boolean flattens curves within 0.1 px and writes one path with the first shape’s style, at its place in the layer order; the shapes it used are removed. Text, images, lines and groups are refused.',
  ],
  animate: [
    'How to: the timeline runs from 0 to duration (ms). setKeys writes a key per time (replacing a key at the same time); a key’s easing shapes the move to the next key (linear by default, hold, a preset or a cubic bezier [x1, y1, x2, y2] with x1 and x2 from 0 to 1). Properties: x, y (position), rotation, scaleX, scaleY, opacity, fillColor, strokeColor (solid paints only), strokeWidth, dashOffset (line drawing: dash the stroke first) and pathD (morph: the same commands as the path’s d).',
    'A loop: give the last key the same value as the first. Keys of a bone move it relative to its parent bone, like setBone.',
  ],
  bones: [
    'A drawn person whose layers are named for the standard rig (chest, head, upper-arm-l, forearm-l, hand-l, thigh-l, shin-l, foot-l, the same with -r) is rigged in one op, {"op":"autoRig"}, and then takes applyMotion; draw and name the parts so when a character is to walk.',
    'How to rig: add a root bone at the hip, then child bones from each pivot to the next (thigh from the hip to the knee, shin from the knee to the ankle); attach each part to its bone (attach), which moves it rigidly about the pivot. Draw order stays the layers’ order.',
    'How to animate a limb with IK: {"op":"addIk","bone":"shin","id":"legIk","target":"foot"} adds the IK constraint legIk to the shin (its parent, the thigh, joins the chain) and makes the target bone foot at the ankle. The target is a bone: key its x and y with setKeys {"bone":"foot"}, and the two bones follow. Rotation keys of bones in an IK chain are ignored while it is on (the result warns, listing them). flipBend turns the knee the other way.',
    'Squash and stretch: key a bone’s scaleX (1: as drawn). Its parts stretch along the bone, its child bones move with its tip and keep their size, and an IK limb reaches farther.',
    'Pin a limb, then let go: key ikMix (0–1) or ikBend (1 or -1, held) on the chain’s last bone.',
    'A walk cycle: duration about 1000 ms; key each foot target’s x and y at 0, 250, 500, 750 and 1000 ms (lift the foot by a negative y while it moves forward, the last key equal to the first), the second foot half a cycle later, and the hip’s y down a little at each step.',
  ],
  document: [
    'How to: the artboard is the exported image; its background colour is the page behind it.',
  ],
}

/**
 * The how-to lines of a group (after its ops), for a guide that renders the ops its own way.
 * `shapeNote` names the gallery's shapes (`SHAPE_ID_NOTE`, which comes with the gallery
 * itself, so a reader that does not show the shapes topic need not load it).
 */
export function svgGuideHowTo(group: string, shapeNote: string): readonly string[] {
  const lines = HOW_TO[group] ?? []
  if (group !== 'shapes') return lines
  return [
    ...lines,
    `addShape draws a shape of the Design editor’s gallery and keeps it parametric: update its width, height, adjust or shapeId and the outline is drawn again; toPath makes it a plain path. ${shapeNote}. Stars also as prst:star4 to prst:star32.`,
  ]
}

/** The guide topics of a catalog: one per group, with the how-to lines after its ops. */
export function svgGuideTopics(
  catalog: Pick<OpCatalogBody, 'groups' | 'ops'>,
  shapeNote: string,
): GuideTopic[] {
  return opGroupTopics(catalog, { ...HOW_TO, shapes: [...svgGuideHowTo('shapes', shapeNote)] })
}
