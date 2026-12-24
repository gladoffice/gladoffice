// SPDX-License-Identifier: Apache-2.0
/**
 * Path operations on anchors (docs/spec/svg-effects.md, Path operations): reverse the
 * direction, break at an anchor, join two end points and find the anchors Simplify
 * removes. Pure, index-based edits of an `EditablePath`, so `pathD` keyframes of the same
 * structure can follow (`store/path-commands.ts`).
 */
import type { Vec2 } from '../model/types'
import type { AnchorRef, EditablePath, EditableSubpath, PathAnchor } from './path-edit'

const JOIN_EPSILON = 1e-6

/** Offset path's corners (`agent/path-offset.ts`), here so the editor's panel need not load it. */
export const OFFSET_JOINS = ['round', 'bevel', 'miter'] as const
export type OffsetJoin = (typeof OFFSET_JOINS)[number]
/** `miterLimit` as SVG's stroke-miterlimit: a sharper corner is bevelled. */
export interface OffsetCorners {
  join: OffsetJoin
  miterLimit?: number
}
export const DEFAULT_MITER_LIMIT = 4

const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y)

/** The anchor run backwards: each anchor's handles swap sides. */
function reversedAnchors(anchors: PathAnchor[]): PathAnchor[] {
  return [...anchors]
    .reverse()
    .map((anchor) => ({ ...anchor, handleIn: anchor.handleOut, handleOut: anchor.handleIn }))
}

/** Every subpath drawn the other way; a closed one keeps its first anchor first. */
export function reversePath(path: EditablePath): EditablePath {
  return {
    subpaths: path.subpaths.map((subpath) => {
      const reversed = reversedAnchors(subpath.anchors)
      return {
        ...subpath,
        anchors:
          subpath.closed && reversed.length > 0
            ? [reversed.at(-1)!, ...reversed.slice(0, -1)]
            : reversed,
      }
    }),
  }
}

/**
 * Breaks a subpath at an anchor: an open one splits in two that both keep the anchor (an end
 * anchor changes nothing); a closed one opens there, starting and ending at it.
 */
export function breakAtAnchor(path: EditablePath, ref: AnchorRef): EditablePath {
  const subpath = path.subpaths[ref.subpath]
  const anchor = subpath?.anchors[ref.index]
  if (!subpath || !anchor) return path
  const { anchors } = subpath
  let pieces: EditableSubpath[]
  if (subpath.closed) {
    const rotated = [...anchors.slice(ref.index), ...anchors.slice(0, ref.index)]
    pieces = [
      {
        closed: false,
        anchors: [
          { ...anchor, handleIn: null },
          ...rotated.slice(1),
          { ...anchor, handleOut: null },
        ],
      },
    ]
  } else {
    if (ref.index === 0 || ref.index === anchors.length - 1) return path
    pieces = [
      { closed: false, anchors: [...anchors.slice(0, ref.index), { ...anchor, handleOut: null }] },
      { closed: false, anchors: [{ ...anchor, handleIn: null }, ...anchors.slice(ref.index + 1)] },
    ]
  }
  return {
    subpaths: [
      ...path.subpaths.slice(0, ref.subpath),
      ...pieces,
      ...path.subpaths.slice(ref.subpath + 1),
    ],
  }
}

/** True for the first or last anchor of an open subpath with two or more anchors. */
export function isEndAnchor(path: EditablePath, ref: AnchorRef): boolean {
  const subpath = path.subpaths[ref.subpath]
  if (!subpath || subpath.closed || subpath.anchors.length < 2) return false
  return ref.index === 0 || ref.index === subpath.anchors.length - 1
}

/**
 * Joins two end anchors: the two ends of one open subpath close it; ends of two subpaths
 * become one open subpath, with a straight segment between them. Ends on the same point
 * merge into one anchor. Anything else returns the path unchanged.
 */
export function joinEndpoints(path: EditablePath, a: AnchorRef, b: AnchorRef): EditablePath {
  if (!isEndAnchor(path, a) || !isEndAnchor(path, b)) return path
  if (a.subpath === b.subpath) {
    if (a.index === b.index) return path
    const subpath = path.subpaths[a.subpath]!
    const anchors = [...subpath.anchors]
    const first = anchors[0]!
    const last = anchors.at(-1)!
    if (distance(first.point, last.point) < JOIN_EPSILON && anchors.length > 2) {
      anchors[0] = { ...first, handleIn: last.handleIn }
      anchors.pop()
    }
    return replace(path, [a.subpath], { closed: true, anchors })
  }
  // `a` ends the first run and `b` starts the second
  const atEnd = (ref: AnchorRef) => {
    const anchors = path.subpaths[ref.subpath]!.anchors
    return ref.index === anchors.length - 1 ? anchors : reversedAnchors(anchors)
  }
  const head = atEnd(a)
  const tail = reversedAnchors(atEnd(b))
  const last = head.at(-1)!
  const first = tail[0]!
  const anchors =
    distance(last.point, first.point) < JOIN_EPSILON
      ? [...head.slice(0, -1), { ...last, handleOut: first.handleOut }, ...tail.slice(1)]
      : [...head, ...tail]
  return replace(path, [a.subpath, b.subpath], { closed: false, anchors })
}

/** The subpaths at `indexes` replaced by one, at the first index's place. */
function replace(path: EditablePath, indexes: number[], subpath: EditableSubpath): EditablePath {
  const at = Math.min(...indexes)
  return {
    subpaths: path.subpaths.flatMap((candidate, index) =>
      index === at ? [subpath] : indexes.includes(index) ? [] : [candidate],
    ),
  }
}

function distanceToLine(point: Vec2, from: Vec2, to: Vec2): number {
  const length = distance(from, to)
  if (length < 1e-12) return distance(point, from)
  return (
    Math.abs((point.x - from.x) * (to.y - from.y) - (point.y - from.y) * (to.x - from.x)) / length
  )
}

const straightAnchor = (anchor: PathAnchor) => anchor.handleIn === null && anchor.handleOut === null

/**
 * The anchors Simplify removes: within each run of straight segments, Ramer-Douglas-Peucker
 * keeps the anchors more than `tolerance` from the line between the kept ones. Curved
 * segments and their anchors stay as they are, so curves are never flattened.
 */
export function simplifiableAnchors(path: EditablePath, tolerance: number): AnchorRef[] {
  const refs: AnchorRef[] = []
  path.subpaths.forEach((subpath, subpathIndex) => {
    const { anchors } = subpath
    const count = anchors.length
    if (count < 3) return
    // a closed subpath keeps its first anchor; runs never cross it
    const order = Array.from({ length: subpath.closed ? count + 1 : count }, (_, i) => i % count)
    let start = 0
    for (let i = 1; i < order.length; i++) {
      const index = order[i]!
      const inner = i < order.length - 1 && straightAnchor(anchors[index]!)
      if (inner) continue
      reduce(order.slice(start, i + 1))
      start = i
    }
    function reduce(run: number[]): void {
      if (run.length < 3) return
      const from = anchors[run[0]!]!.point
      const to = anchors[run.at(-1)!]!.point
      let farthest = -1
      let far = 0
      for (let i = 1; i < run.length - 1; i++) {
        const d = distanceToLine(anchors[run[i]!]!.point, from, to)
        if (d > far) {
          far = d
          farthest = i
        }
      }
      if (far > tolerance) {
        reduce(run.slice(0, farthest + 1))
        reduce(run.slice(farthest))
        return
      }
      for (const index of run.slice(1, -1)) refs.push({ subpath: subpathIndex, index })
    }
  })
  return refs
}
