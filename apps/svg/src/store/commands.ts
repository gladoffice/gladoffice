// SPDX-License-Identifier: Apache-2.0
import type { BoneLocal, PosePatch } from '../bones/types'
import { readsCoordinates } from '../model/geometry'
import { keepSwatchRefs } from '../model/swatches'
import type {
  ArcType,
  BlendMode,
  BoneId,
  DropShadow,
  MarkerKind,
  NodeId,
  Paint,
  Project,
  SceneNode,
  Stroke,
  SvgRect,
  Transform,
  Vec2,
} from '../model/types'

export interface Command {
  label: string
  mergeKey?: string
  nodePropsChange?: {
    nodeIds: NodeId[]
    patches: NodePropsPatches
  }
  /** Bone values at the playhead (Animate mode); the auto-key path keys or previews them. */
  bonePoseChange?: {
    boneId: BoneId
    values: Partial<BoneLocal>
  }
  /** Values the editor shows at the playhead without writing them (auto-key off). */
  bonePreview?: PosePatch
  apply(p: Project): Project
  invert(p: Project): Project
}

export interface NodePropsPatch {
  name?: string
  visible?: boolean
  locked?: boolean
  opacity?: number
  transform?: Partial<Transform>
  fill?: Paint
  stroke?: Stroke | null
  width?: number
  height?: number
  rx?: number
  ry?: number
  /** a partial ellipse; `undefined` values make it whole again (model/arc.ts, arcFields) */
  startAngle?: number
  endAngle?: number
  arcType?: ArcType
  x2?: number
  y2?: number
  points?: Vec2[]
  closed?: boolean
  d?: string
  /** a gallery shape's handles (docs/spec/svg-editor.md, Basic shapes), with its new `d` */
  adjust?: Record<string, number>
  text?: string
  fontFamily?: string
  fontSize?: number
  fontWeight?: number
  textAnchor?: 'start' | 'middle' | 'end'
  href?: string
  attrs?: Record<string, string>
  preservedChildren?: string
  markup?: string
  bbox?: SvgRect | null
  /** 0 or undefined removes it (docs/spec/svg-effects.md) */
  blur?: number
  shadow?: DropShadow
  /** undefined is normal */
  blend?: BlendMode
  /** undefined is none (docs/spec/svg-effects.md, Markers) */
  markerStart?: MarkerKind
  markerEnd?: MarkerKind
}

/** Only `forAll` and `byNode` make a `NodePropsPatches`: a plain object is a type error. */
declare const PATCHES: unique symbol

/**
 * What `SetNodePropsCommand` writes: one patch for every layer (`forAll`) or a patch for
 * each layer (`byNode`). The two never mix, so a layer whose id is a property name
 * (`<rect id="width">`) never reads as that property.
 */
export type NodePropsPatches = { readonly [PATCHES]: true } & (
  | { readonly kind: 'all'; readonly patch: NodePropsPatch }
  | { readonly kind: 'byNode'; readonly patches: Partial<Record<NodeId, NodePropsPatch>> }
)

/** The same patch for every layer of the command. */
export function forAll(patch: NodePropsPatch): NodePropsPatches {
  return { kind: 'all', patch } as NodePropsPatches
}

/** One patch for each layer (`SetNodePropsCommand` with different values per layer). */
export function byNode(patches: Partial<Record<NodeId, NodePropsPatch>>): NodePropsPatches {
  return { kind: 'byNode', patches } as NodePropsPatches
}

/** The patch a command applies to one layer. */
export function patchFor(patches: NodePropsPatches, nodeId: NodeId): NodePropsPatch | undefined {
  if (patches.kind === 'all') return patches.patch
  // own keys only: a layer may be named "constructor"
  return Object.hasOwn(patches.patches, nodeId) ? patches.patches[nodeId] : undefined
}

/**
 * A paint the importer could not model is kept verbatim in `attrs` and exported
 * from there; editing that paint takes over, so the preserved value is dropped
 * (the same for a kept `filter` when a blur or shadow is set). A kept stroke paint's stroke
 * is a normal stroke with paint none: an edit of its width, cap, join or dash carries that
 * same paint and keeps it; another paint (None in the picker too) or no stroke drops it.
 */
function attrsAfterPaintEdit(
  node: SceneNode,
  patch: NodePropsPatch,
): Record<string, string> | null {
  const attrs = patch.attrs ?? node.attrs
  if (!attrs) return null
  const edited = {
    fill: patch.fill !== undefined,
    stroke: patch.stroke === null || (!!patch.stroke && patch.stroke.paint !== node.stroke?.paint),
  }
  const stale: string[] = (['fill', 'stroke'] as const).filter(
    (name) => edited[name] && attrs[name] !== undefined,
  )
  // an element has one filter: a modelled blur or shadow takes over a kept one
  if (attrs.filter !== undefined && ((patch.blur ?? 0) > 0 || patch.shadow !== undefined))
    stale.push('filter')
  if (stale.length === 0) return null
  const next = { ...attrs }
  for (const name of stale) delete next[name]
  return next
}

function patchNode(node: SceneNode, patch: NodePropsPatch): SceneNode {
  const { transform, ...properties } = patch
  const attrs = attrsAfterPaintEdit(node, patch)
  const propertyChanged =
    attrs !== null ||
    Object.entries(properties).some(([key, value]) => node[key as keyof SceneNode] !== value)
  const transformChanged = transform
    ? Object.entries(transform).some(
        ([key, value]) => node.transform[key as keyof Transform] !== value,
      )
    : false
  if (!propertyChanged && !transformChanged) return node

  return {
    ...node,
    ...properties,
    ...(attrs ? { attrs } : {}),
    // the last kept reference is gone, and with it the need of an origin
    ...(attrs && node.origin && !readsCoordinates({ ...node, attrs }) ? { origin: undefined } : {}),
    transform: transform ? { ...node.transform, ...transform } : node.transform,
  } as SceneNode
}

export function SetNodePropsCommand(nodeIds: NodeId[], patches: NodePropsPatches): Command {
  return {
    label: nodeIds.length === 1 ? 'Change property' : 'Change properties',
    nodePropsChange: { nodeIds, patches },
    apply(project) {
      let changed = false
      const nodes = { ...project.nodes }

      for (const id of nodeIds) {
        const node = project.nodes[id]
        const patch = patchFor(patches, id)
        if (!node || !patch || Object.keys(patch).length === 0) continue
        const updated = keepSwatchRefs(project.swatches, node, patchNode(node, patch))
        if (updated === node) continue
        nodes[id] = updated
        changed = true
      }

      return changed ? { ...project, nodes } : project
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
