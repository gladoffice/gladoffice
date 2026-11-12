// SPDX-License-Identifier: Apache-2.0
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
}
export type Paint =
  | { kind: 'none' }
  | { kind: 'solid'; color: string }
  | { kind: 'linear-gradient'; from: Vec2; to: Vec2; stops: GradientStop[] }

export interface Stroke {
  paint: Paint
  width: number
  cap: 'butt' | 'round' | 'square'
  join: 'miter' | 'round' | 'bevel'
  dash: number[]
  dashOffset: number
}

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
}
export interface GroupNode extends BaseNode {
  type: 'group'
  children: NodeId[]
}
export interface RectNode extends BaseNode {
  type: 'rect'
  width: number
  height: number
  rx: number
}
export interface EllipseNode extends BaseNode {
  type: 'ellipse'
  rx: number
  ry: number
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
  nodeId: NodeId
  property: AnimatableProperty
  keyframes: Keyframe[]
}

export interface Project {
  version: 1
  id: string
  name: string
  width: number
  height: number
  background: string
  fps: number
  duration: number
  nodes: Record<NodeId, SceneNode>
  rootIds: NodeId[]
  tracks: AnimTrack[]
  preserved?: PreservedSvg
}
