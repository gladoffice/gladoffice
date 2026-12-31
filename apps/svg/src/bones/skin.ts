// SPDX-License-Identifier: Apache-2.0
// A path that bends over several bones (docs/spec/svg-bones.md, Mesh skinning): the canvas and
// every export draw it with these numbers.
import { arePathDataCompatible } from '../engine/interpolate'
import { type EditablePath, type PathAnchor, parseEditablePath } from '../engine/path-edit'
import { segmentCount, serializeEditablePath } from '../engine/path-edit'
import {
  applyMatrix,
  getNodeWorldMatrix,
  invertMatrix,
  type Matrix,
  multiplyMatrices,
} from '../model/geometry'
import type { Keyframe, NodeId, Project, SceneNode, Vec2 } from '../model/types'
import {
  bendBones,
  type BoneWorlds,
  boneWorldMatrices,
  IDENTITY,
  isIdentityMatrix,
  setupPose,
  stretchedMatrices,
} from './pose'
import type { BoneId, BoneProject, Pose } from './types'

/** A segment is cut so that a piece is at most this part of the shortest bone it bends over. */
const PIECES_PER_BONE = 4
const MAX_PIECES = 16

type Cubic = [Vec2, Vec2, Vec2, Vec2]

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
})

/** The blossom of a cubic: `(t, t, t)` is its point at t, mixed arguments a piece's handles. */
function blossom([a, b, c, d]: Cubic, t: number, u: number, v: number): Vec2 {
  const [ab, bc, cd] = [lerp(a, b, t), lerp(b, c, t), lerp(c, d, t)]
  return lerp(lerp(ab, bc, u), lerp(bc, cd, u), v)
}

/** Segment `index` as a cubic; a straight one with its handles at the thirds. */
function cubicOf(anchors: PathAnchor[], index: number): Cubic {
  const from = anchors[index]!
  const to = anchors[(index + 1) % anchors.length]!
  if (!from.handleOut && !to.handleIn)
    return [
      from.point,
      lerp(from.point, to.point, 1 / 3),
      lerp(from.point, to.point, 2 / 3),
      to.point,
    ]
  return [from.point, from.handleOut ?? from.point, to.handleIn ?? to.point, to.point]
}

/** The same drawing with segment `i` of subpath `s` in `pieces(s, i)` cubics. */
function cutPath(path: EditablePath, pieces: (s: number, i: number) => number): EditablePath {
  return {
    subpaths: path.subpaths.map((subpath, s) => {
      const out: PathAnchor[] = subpath.anchors
        .slice(0, 1)
        .map(({ point }) => ({ point, handleIn: null, handleOut: null, kind: 'corner' }))
      for (let index = 0; index < segmentCount(subpath); index += 1) {
        const cubic = cubicOf(subpath.anchors, index)
        const count = pieces(s, index)
        for (let piece = 0; piece < count; piece += 1) {
          const [a, b] = [piece / count, (piece + 1) / count]
          out.at(-1)!.handleOut = blossom(cubic, a, a, b)
          out.push({
            point: blossom(cubic, b, b, b),
            handleIn: blossom(cubic, a, b, b),
            handleOut: null,
            kind: 'corner',
          })
        }
      }
      if (subpath.closed && out.length > 1) out[0]!.handleIn = out.pop()!.handleIn
      return { anchors: out, closed: subpath.closed }
    }),
  }
}

/** The segments of each subpath: paths of one shape are cut and weighed alike. */
const shapeOf = (path: EditablePath) =>
  path.subpaths.map((subpath) => `${segmentCount(subpath)}${subpath.closed ? 'z' : ''}`).join(' ')

/** Whether two path data have the same subpaths and segments, so one can turn into the other. */
export function sameShape(a: string, b: string): boolean {
  const [left, right] = [parseEditablePath(a), parseEditablePath(b)]
  return !!left && !!right && shapeOf(left) === shapeOf(right)
}

/** Whether path keys jump at `next` instead of turning into it. */
export const jumps = (key: Keyframe, next: Keyframe): boolean =>
  key.easing.kind === 'hold' || !arePathDataCompatible([String(key.value), String(next.value)])

function distance(point: Vec2, [from, to]: [Vec2, Vec2]): number {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const along = ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)
  const near = lerp(from, to, Math.min(1, Math.max(0, along)))
  return Math.hypot(point.x - near.x, point.y - near.y)
}

/** Each bone's share of a point: `1 / distance⁴`, the sum 1. */
function sharesOf(point: Vec2, bones: [Vec2, Vec2][]): number[] {
  const raw = bones.map((bone) => 1 / Math.max(1, distance(point, bone)) ** 4)
  const total = raw.reduce((sum, value) => sum + value, 0)
  return raw.map((value) => value / total)
}

/** A point's shares of its bones, and how they change along x and y in the path's own space. */
interface Shares {
  own: number[]
  dx: number[]
  dy: number[]
}

/** A bending path as drawn: its cuts, and each cut point's shares of its bones. */
interface Rest {
  bones: BoneId[]
  shape: string
  pieces: number[][]
  world: Matrix
  segments: [Vec2, Vec2][]
  cut: EditablePath
  shares: Shares[][]
}

function weigh(path: EditablePath, world: Matrix, segments: [Vec2, Vec2][]): Shares[][] {
  const step = 1e-3 / (Math.hypot(world.a, world.b, world.c, world.d) || 1)
  const at = (x: number, y: number) => sharesOf(applyMatrix(world, { x, y }), segments)
  const change = (after: number[], before: number[]) =>
    after.map((value, bone) => (value - before[bone]!) / (2 * step))
  return path.subpaths.map((subpath) =>
    subpath.anchors.map(({ point: { x, y } }) => ({
      own: at(x, y),
      dx: change(at(x + step, y), at(x - step, y)),
      dy: change(at(x, y + step), at(x, y - step)),
    })),
  )
}

function restOf(project: Project, id: NodeId): Rest | null {
  const node = project.nodes[id]
  const bones = node && bendBones(project, node)
  const path = bones && node.type === 'path' ? parseEditablePath(node.d) : null
  if (!bones || !path) return null
  const setup = boneWorldMatrices(project, setupPose(project))
  const segments = bones.map((bone): [Vec2, Vec2] => {
    const at = setup.get(bone)!
    return [{ x: at.e, y: at.f }, applyMatrix(at, { x: project.bones![bone]!.length, y: 0 })]
  })
  const world = getNodeWorldMatrix(project, id)
  const lengths = bones.map((bone) => project.bones![bone]!.length).filter((length) => length > 0)
  const step = lengths.length ? Math.min(...lengths) / PIECES_PER_BONE : 0
  const pieces = path.subpaths.map((subpath) =>
    Array.from({ length: segmentCount(subpath) }, (_, index) => {
      const [a, b, c, d] = cubicOf(subpath.anchors, index).map((p) => applyMatrix(world, p))
      const length =
        Math.hypot(b!.x - a!.x, b!.y - a!.y) +
        Math.hypot(c!.x - b!.x, c!.y - b!.y) +
        Math.hypot(d!.x - c!.x, d!.y - c!.y)
      return step > 0 ? Math.min(MAX_PIECES, Math.max(1, Math.ceil(length / step))) : 1
    }),
  )
  const cut = cutPath(path, (s, i) => pieces[s]![i]!)
  return {
    bones,
    shape: shapeOf(path),
    pieces,
    world,
    segments,
    cut,
    shares: weigh(cut, world, segments),
  }
}

// one per document version: a frame only moves the points
const rests = new WeakMap<Project, Map<NodeId, Rest | null>>()

function cachedRest(project: Project, id: NodeId): Rest | null {
  let known = rests.get(project)
  if (!known) rests.set(project, (known = new Map()))
  let rest = known.get(id)
  if (rest === undefined) known.set(id, (rest = restOf(project, id)))
  return rest
}

/** Every bone's matrix in `pose` and in the setup pose. */
export function boneWorlds(project: BoneProject, pose: Pose): BoneWorlds {
  return {
    now: stretchedMatrices(boneWorldMatrices(project, pose), pose),
    setup: boneWorldMatrices(project, setupPose(project)),
  }
}

const bending = new WeakMap<Project, NodeId[]>()

/** The paths that bend over several bones; looked for once per document version. */
export function bendingIds(project: Project): NodeId[] {
  if (!project.bones) return []
  let ids = bending.get(project)
  if (!ids) {
    ids = Object.values(project.nodes)
      .filter((node) => bendBones(project, node))
      .map((node) => node.id)
    bending.set(project, ids)
  }
  return ids
}

/**
 * Path data `d` of node `id` bent by its bones, in the node's own space: each point moves by the
 * mix of its bones' matrices, its handles with it. `sampled` is `project` at the time shown.
 * `moved` is false in the setup pose, where the result draws what `d` draws. Null for a path
 * that does not bend.
 */
export function bentPath(
  project: Project,
  id: NodeId,
  sampled: Project,
  worlds: BoneWorlds,
  d: string,
): { path: EditablePath; moved: boolean } | null {
  const rest = cachedRest(project, id)
  const world = getNodeWorldMatrix(sampled, id)
  const inverse = invertMatrix(world)
  if (!rest || !inverse) return null
  const node = project.nodes[id]
  let { cut, shares } = rest
  if (node?.type !== 'path' || node.d !== d) {
    const path = parseEditablePath(d)
    if (!path) return null
    // keys of another shape than the path's own keep their points and are weighed by themselves
    const own = shapeOf(path) === rest.shape
    cut = cutPath(path, (s, i) => (own ? rest.pieces[s]![i]! : 1))
    if (!own) shares = weigh(cut, rest.world, rest.segments)
  }
  const matrices = rest.bones.map((bone) => {
    const delta = multiplyMatrices(
      worlds.now.get(bone)!,
      invertMatrix(worlds.setup.get(bone)!) ?? IDENTITY,
    )
    return multiplyMatrices(multiplyMatrices(inverse, delta), world)
  })
  if (matrices.every((matrix) => isIdentityMatrix(matrix, 1e-7))) return { path: cut, moved: false }
  return {
    moved: true,
    path: {
      subpaths: cut.subpaths.map((subpath, s) => ({
        ...subpath,
        anchors: subpath.anchors.map((anchor, index) => {
          const { own, dx, dy } = shares[s]![index]!
          const { x, y } = anchor.point
          const mix = (share: number[], value: (matrix: Matrix) => number) =>
            matrices.reduce((sum, matrix, bone) => sum + share[bone]! * value(matrix), 0)
          const toX = (m: Matrix) => m.a * x + m.c * y + m.e
          const toY = (m: Matrix) => m.b * x + m.d * y + m.f
          const point = { x: mix(own, toX), y: mix(own, toY) }
          // a handle turns and stretches as the drawing around its point does, the change of the
          // shares included: the outline runs on without a bump and a smooth point stays smooth
          const a = mix(own, (m) => m.a) + mix(dx, toX)
          const b = mix(own, (m) => m.b) + mix(dx, toY)
          const c = mix(own, (m) => m.c) + mix(dy, toX)
          const d = mix(own, (m) => m.d) + mix(dy, toY)
          const handle = (at: Vec2 | null) =>
            at && {
              x: point.x + a * (at.x - x) + c * (at.y - y),
              y: point.y + b * (at.x - x) + d * (at.y - y),
            }
          return {
            ...anchor,
            point,
            handleIn: handle(anchor.handleIn),
            handleOut: handle(anchor.handleOut),
          }
        }),
      })),
    },
  }
}

const bentNodes = new WeakSet<SceneNode>()

/** Whether a layer of a shown document is drawn bent: its points are not the document's. */
export const isBent = (node: SceneNode | undefined): boolean => !!node && bentNodes.has(node)

/** The bending paths as drawn in `pose`; those the pose does not move are left out. */
export function bentNodesOf(project: Project, sampled: Project, pose: () => Pose): SceneNode[] {
  const ids = bendingIds(project)
  if (ids.length === 0) return []
  const worlds = boneWorlds(sampled, pose())
  return ids.flatMap((id) => {
    const node = sampled.nodes[id]!
    const bent = node.type === 'path' ? bentPath(project, id, sampled, worlds, node.d) : null
    if (!bent?.moved) return []
    const shown = { ...node, d: serializeEditablePath(bent.path) } as SceneNode
    bentNodes.add(shown)
    return [shown]
  })
}
