// SPDX-License-Identifier: Apache-2.0
import type { Metadata } from '@gladoffice/gladformat/metadata'

export type NodeId = string
export interface Vec2 {
  x: number
  y: number
}

export interface Transform {
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
  anchorX: number
  anchorY: number
  /** Horizontal skew in degrees; undefined means 0. Applied first in local space. */
  skewX?: number
}

export interface SvgRect {
  x: number
  y: number
  width: number
  height: number
}

export interface GradientStop {
  offset: number
  color: string
  opacity: number
  /** the swatch reference (`id` or `id.tone`) of an asset's stop (svg-asset-library.md, 12) */
  swatch?: string
}
export type Paint =
  | { kind: 'none' }
  | { kind: 'solid'; color: string }
  | { kind: 'linear-gradient'; from: Vec2; to: Vec2; stops: GradientStop[] }
  /**
   * SVG `<radialGradient gradientUnits="userSpaceOnUse">` in the shape's own coordinates:
   * the end circle at `center` with `radius` (px, more than 0); the start circle at
   * `focal` (default: the centre) with radius 0 (docs/spec/svg-editor.md, Radial gradients)
   */
  | {
      kind: 'radial-gradient'
      center: Vec2
      radius: number
      focal?: Vec2
      stops: GradientStop[]
    }

/** A linear or radial gradient: stops in the shape's own coordinates. */
export type GradientPaint = Extract<Paint, { kind: 'linear-gradient' | 'radial-gradient' }>

export function isGradient(paint: Paint): paint is GradientPaint {
  return paint.kind === 'linear-gradient' || paint.kind === 'radial-gradient'
}

export interface Stroke {
  paint: Paint
  width: number
  cap: 'butt' | 'round' | 'square'
  join: 'miter' | 'round' | 'bevel'
  dash: number[]
  dashOffset: number
}

/** A drop shadow (docs/spec/svg-effects.md, Filters); in the layer's own units. */
export interface DropShadow {
  x: number
  y: number
  /** standard deviation of its blur */
  blur: number
  color: string
  opacity: number
}

/** A layer's `mix-blend-mode` (docs/spec/svg-effects.md, Blend modes); absent is normal. */
export type BlendMode =
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'

/** An end marker of a line, path or polygon (docs/spec/svg-effects.md, Markers). */
export type MarkerKind = 'arrow' | 'triangle' | 'circle' | 'square' | 'bar'

export interface BaseNode {
  id: NodeId
  name: string
  visible: boolean
  locked: boolean
  opacity: number
  transform: Transform
  fill: Paint
  stroke: Stroke | null
  /** Attributes the editor does not model, kept verbatim; includes the original `id`. */
  attrs?: Record<string, string>
  /** Verbatim markup of non-rendering children (title, desc, metadata, animate…). */
  preservedChildren?: string
  /**
   * An imported shape's own `x`, `y` (`cx`, `cy`; `x1`, `y1`), where a kept `url()` reference or
   * animation needs them: the layer is drawn and written at this point, with its transform
   * taking it back (docs/spec/svg-editor.md, Source coordinates).
   */
  origin?: Vec2
  /** The bone this part is attached to (docs/spec/svg-bones.md, Model). */
  boneId?: BoneId
  /** Gaussian blur, its standard deviation; absent or 0: none (docs/spec/svg-effects.md). */
  blur?: number
  shadow?: DropShadow
  blend?: BlendMode
  /** drawn at the first point of a line, path or polygon; needs a stroke */
  markerStart?: MarkerKind
  /** drawn at the last point */
  markerEnd?: MarkerKind
}
export interface GroupNode extends BaseNode {
  type: 'group'
  children: NodeId[]
  /** A clipping group: its top child cuts the others and is not drawn (docs/spec/svg-effects.md). */
  clip?: true
  /**
   * An opacity mask: the top child is not drawn but masks the others by its luminance or
   * alpha (docs/spec/svg-effects.md, Opacity masks). Ignored on a clipping group.
   */
  mask?: 'luminance' | 'alpha'
}
export interface RectNode extends BaseNode {
  type: 'rect'
  width: number
  height: number
  rx: number
  /** the vertical corner radius; absent: equal to `rx`, as in SVG */
  ry?: number
}
/** How a partial ellipse closes (docs/spec/svg-editor.md, Shape handles). */
export type ArcType = 'slice' | 'arc' | 'chord'
export interface EllipseNode extends BaseNode {
  type: 'ellipse'
  rx: number
  ry: number
  /**
   * A partial ellipse: degrees, clockwise from the right, 0 to 360; the outline runs from
   * start to end. All three are absent on a whole ellipse.
   */
  startAngle?: number
  endAngle?: number
  arcType?: ArcType
}
export interface LineNode extends BaseNode {
  type: 'line'
  x2: number
  y2: number
}
export interface PolygonNode extends BaseNode {
  type: 'polygon'
  points: Vec2[]
  closed: boolean
}
export interface PathNode extends BaseNode {
  type: 'path'
  d: string
  /** More bones, beside `boneId`, that it bends over (docs/spec/svg-bones.md, Mesh skinning). */
  bendBoneIds?: BoneId[]
}
/**
 * A shape of the Design editor's gallery, kept parametric (docs/spec/svg-editor.md, Basic
 * shapes): `d` is the outline the gallery draws for `shapeId` at width × height with
 * `adjust`, in the layer's own coordinates; everything but editing draws `d` alone.
 */
export interface ShapeNode extends BaseNode {
  type: 'shape'
  shapeId: string
  width: number
  height: number
  /** the yellow handles' values (PowerPoint's, 1/100000 units); absent: the shape's own */
  adjust?: Record<string, number>
  /** a ring-like shape's `fill-rule="evenodd"` is in `attrs`, as an imported path's */
  d: string
}
export interface TextNode extends BaseNode {
  type: 'text'
  text: string
  fontFamily: string
  fontSize: number
  fontWeight: number
  textAnchor: 'start' | 'middle' | 'end'
}
export interface ImageNode extends BaseNode {
  type: 'image'
  href: string
  width: number
  height: number
}
/** Rendering element the editor cannot model; its markup is preserved verbatim. */
export interface ForeignNode extends BaseNode {
  type: 'foreign'
  tag: string
  markup: string
  bbox: SvgRect | null
}
export type SceneNode =
  | GroupNode
  | RectNode
  | EllipseNode
  | LineNode
  | PolygonNode
  | PathNode
  | ShapeNode
  | TextNode
  | ImageNode
  | ForeignNode

/** Parts of an imported SVG document that are round-tripped untouched. */
export interface PreservedSvg {
  rootAttributes: Record<string, string>
  head: string[]
  defs: string
}

export type AnimatableProperty =
  | 'x'
  | 'y'
  | 'rotation'
  | 'scaleX'
  | 'scaleY'
  | 'opacity'
  | 'fillColor'
  | 'strokeColor'
  | 'strokeWidth'
  | 'pathD'
  | 'dashOffset'
  // an IK constraint's keyed mix and bend, on its chain's last bone (svg-bones.md, Model)
  | 'ikMix'
  | 'ikBend'

export type EasingPresetName =
  | 'easeInQuad'
  | 'easeOutQuad'
  | 'easeInOutQuad'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeInBack'
  | 'easeOutBack'
  | 'easeInOutBack'
  | 'easeOutBounce'
  | 'easeOutElastic'
export type Easing =
  | { kind: 'linear' }
  | { kind: 'hold' }
  | { kind: 'preset'; name: EasingPresetName }
  | { kind: 'bezier'; p1: Vec2; p2: Vec2 }

export type KeyframeValue = number | string
export interface Keyframe {
  id: string
  time: number
  value: KeyframeValue
  easing: Easing
}
export interface AnimTrack {
  id: string
  /** '' (and unused) on a bone track. */
  nodeId: NodeId
  /** Set on a bone track: it animates this bone's `x`, `y` or `rotation`. */
  boneId?: BoneId
  property: AnimatableProperty
  keyframes: Keyframe[]
}

export type BoneId = string

/** A bone of the skeleton; its values are the setup pose (docs/spec/svg-bones.md, Model). */
export interface Bone {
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

export interface IkConstraint {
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
  /** px: a two-bone limb eases out over this distance near full reach; absent means 0 */
  softness?: number
}

/** The attribute that names an element's swatch (docs/spec/svg-asset-library.md, 3). */
export const SWATCH_ATTR = 'data-gladoffice-swatch'

/**
 * A web picture's address, or one of this computer's, kept on its layer under a name nothing
 * loads; a written file has it as its `href` again (`withWebAddresses`).
 */
export const WEB_ADDRESS = 'data-gladoffice-href'

/**
 * On a rectangle that is an artboard: a part of the drawing with a name, exported as a file of
 * its own (docs/spec/svg-editor.md, Artboards).
 */
export const ARTBOARD_ATTR = 'data-gladoffice-artboard'

/** A named colour of a library asset (docs/spec/svg-asset-library.md, 3). */
export interface Swatch {
  id: string
  color: string
  /** named variants of the same material: shade, deep, light, rim */
  tones?: Record<string, string>
}

/** What an opened library asset was (docs/spec/svg-asset-library.md, 11). */
export interface AssetInfo {
  id: string
  /** `humanoid-v1`, `quadruped-v1`, `parts`, `frames` or `none` */
  rig: string
  /** `side`, `front`, `three-quarter`, `top` or `icon` */
  view: string
  /** the asset's own values for the rig's standard poses */
  poses?: Record<string, Record<string, number>>
  /**
   * a pixel `frames` asset's clips (svg-asset-library.md, 15): frame names in play order at
   * `fps`; a frame is the group whose `data-gladoffice-skin` names it
   */
  frames?: AssetFrames
}

export interface AssetFrames {
  fps: number
  clips: Record<string, string[]>
}

export interface Project {
  schema: 1
  id: string
  name: string
  width: number
  height: number
  background: string
  fps: number
  duration: number
  /** false: the animation plays once and holds its last frame; absent or true: it loops */
  loop?: boolean
  nodes: Record<NodeId, SceneNode>
  rootIds: NodeId[]
  tracks: AnimTrack[]
  preserved?: PreservedSvg
  bones?: Record<BoneId, Bone>
  /** root bones and each bone's children are ordered by this list (display order) */
  boneOrder?: BoneId[]
  ik?: IkConstraint[]
  /** the swatches of an opened library asset; elements name them in `data-gladoffice-swatch` */
  swatches?: Swatch[]
  asset?: AssetInfo
  /** the common metadata (docs/spec/svg-editor.md, File format, Info; glad-svg 1.1) */
  info?: Metadata
  /** never saved: in an exported part, the size of the whole drawing, which filter regions keep */
  whole?: { width: number; height: number }
}
