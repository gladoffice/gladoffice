// SPDX-License-Identifier: Apache-2.0
import type { BoneLocal, PosePatch } from '../bones/types'
import { attrsAfterStrokeEdit, type StrokePart } from '../model/kept-paint'
import { keepSwatchRefs } from '../model/swatches'
import type {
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
  /** The stroke parts this edit sets; beside a kept stroke paint only they are written. */
  strokeParts?: readonly StrokePart[]
  width?: number
  height?: number
  rx?: number
  ry?: number
  x2?: number
  y2?: number
  points?: Vec2[]
  closed?: boolean
  d?: string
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

export type NodePropsPatches = NodePropsPatch | Partial<Record<NodeId, NodePropsPatch>>

const PATCH_FIELDS = new Set<keyof NodePropsPatch>([
  'name',
  'visible',
  'locked',
  'opacity',
  'transform',
  'fill',
  'stroke',
  'strokeParts',
  'width',
  'height',
  'rx',
  'ry',
  'x2',
  'y2',
  'points',
  'closed',
  'd',
  'text',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'textAnchor',
  'href',
  'attrs',
  'preservedChildren',
  'markup',
  'bbox',
  'blur',
  'shadow',
  'blend',
  'markerStart',
  'markerEnd',
])

function isSharedPatch(patches: NodePropsPatches): patches is NodePropsPatch {
  return Object.keys(patches).some((key) => PATCH_FIELDS.has(key as keyof NodePropsPatch))
}

/**
 * A paint the importer could not model is kept verbatim in `attrs` and exported
 * from there; editing that paint takes over, so the preserved value is dropped
 * (the same for a kept `filter` when a blur or shadow is set). A stroke edit that keeps a
 * kept stroke paint writes the parts it changes in place (model/kept-paint.ts).
 */
function attrsAfterPaintEdit(
  node: SceneNode,
  patch: NodePropsPatch,
): Record<string, string> | null {
  const attrs = patch.attrs ?? node.attrs
  if (!attrs) return null
  const stroked =
    patch.stroke === undefined
      ? null
      : attrsAfterStrokeEdit(node, attrs, patch.stroke, patch.strokeParts)
  const stale: string[] = (['fill'] as const).filter(
    (name) => patch[name] !== undefined && attrs[name] !== undefined,
  )
  // an element has one filter: a modelled blur or shadow takes over a kept one
  if (attrs.filter !== undefined && ((patch.blur ?? 0) > 0 || patch.shadow !== undefined))
    stale.push('filter')
  if (stale.length === 0 && !stroked) return null
  const next = { ...(stroked ?? attrs) }
  for (const name of stale) delete next[name]
  return next
}

function patchNode(node: SceneNode, patch: NodePropsPatch): SceneNode {
  const { transform, strokeParts: _set, ...properties } = patch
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
      const sharedPatch = isSharedPatch(patches) ? patches : null
      const patchMap = sharedPatch ? {} : (patches as Partial<Record<NodeId, NodePropsPatch>>)

      for (const id of nodeIds) {
        const node = project.nodes[id]
        const patch = sharedPatch ?? patchMap[id]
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
