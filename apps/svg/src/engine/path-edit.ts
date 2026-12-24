// SPDX-License-Identifier: Apache-2.0
import { applyMatrix, type Matrix } from '../model/geometry'
import type { SceneNode, Vec2 } from '../model/types'
import { parsePathData, pathDataToCubicPaths } from './path'

export type AnchorKind = 'corner' | 'smooth' | 'symmetric'

/** Handles are absolute coordinates in the node's local space; null means “no handle”. */
export interface PathAnchor {
  point: Vec2
  handleIn: Vec2 | null
  handleOut: Vec2 | null
  kind: AnchorKind
}
export interface EditableSubpath {
  anchors: PathAnchor[]
  closed: boolean
}
export interface EditablePath {
  subpaths: EditableSubpath[]
}
export interface AnchorRef {
  subpath: number
  index: number
}

const DUPLICATE_ANCHOR_EPSILON = 1e-6
const COLLINEAR_EPSILON = 1e-3
const LENGTH_EPSILON = 1e-3
const ZERO_LENGTH = 1e-9
const SAMPLE_STEPS = 32
const REFINE_STEPS = 8

/** Same 4-decimal rule as the SVG serializer; the engine must not depend on `src/io`. */
function num(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)))
}

function point(x: number, y: number): Vec2 {
  return { x, y }
}

function add(base: Vec2, delta: Vec2): Vec2 {
  return { x: base.x + delta.x, y: base.y + delta.y }
}

function subtract(left: Vec2, right: Vec2): Vec2 {
  return { x: left.x - right.x, y: left.y - right.y }
}

function length(vector: Vec2): number {
  return Math.hypot(vector.x, vector.y)
}

function lerp(from: Vec2, to: Vec2, t: number): Vec2 {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

function isZeroVector(vector: Vec2): boolean {
  return length(vector) < ZERO_LENGTH
}

function inferKind(anchor: Omit<PathAnchor, 'kind'>): AnchorKind {
  const { point: anchorPoint, handleIn, handleOut } = anchor
  if (!handleIn || !handleOut) return 'corner'
  const incoming = subtract(anchorPoint, handleIn)
  const outgoing = subtract(handleOut, anchorPoint)
  if (isZeroVector(incoming) || isZeroVector(outgoing)) return 'corner'
  const cross = incoming.x * outgoing.y - incoming.y * outgoing.x
  const dot = incoming.x * outgoing.x + incoming.y * outgoing.y
  if (Math.abs(Math.atan2(cross, dot)) > COLLINEAR_EPSILON) return 'corner'
  return Math.abs(length(incoming) - length(outgoing)) <= LENGTH_EPSILON ? 'symmetric' : 'smooth'
}

function anchorWithKind(anchor: Omit<PathAnchor, 'kind'>): PathAnchor {
  return { ...anchor, kind: inferKind(anchor) }
}

/**
 * Read SVG path data into anchors and handles: every command becomes an
 * absolute line or cubic, arcs become cubic pieces of at most 90°, and a
 * closing anchor that duplicates the start of its subpath is dropped.
 */
export function parseEditablePath(d: string): EditablePath | null {
  const cubicPaths = pathDataToCubicPaths(d)
  if (!cubicPaths || cubicPaths.length === 0) return null

  const subpaths: EditableSubpath[] = cubicPaths.map((cubic) => {
    const anchors = cubic.vertices.map((vertex, index) => {
      const handleIn = cubic.inTangents[index]
      const handleOut = cubic.outTangents[index]
      return anchorWithKind({
        point: point(vertex.x, vertex.y),
        handleIn: isZeroVector(handleIn) ? null : add(vertex, handleIn),
        handleOut: isZeroVector(handleOut) ? null : add(vertex, handleOut),
      })
    })
    return { anchors, closed: cubic.closed }
  })

  for (const subpath of subpaths) {
    const { anchors } = subpath
    if (!subpath.closed || anchors.length < 2) continue
    const first = anchors[0]
    const last = anchors[anchors.length - 1]
    if (length(subtract(last.point, first.point)) > DUPLICATE_ANCHOR_EPSILON) continue
    anchors[0] = anchorWithKind({
      point: first.point,
      handleIn: last.handleIn,
      handleOut: first.handleOut,
    })
    anchors.pop()
  }

  return { subpaths }
}

/** Number of segments, including the closing one of a closed subpath. */
export function segmentCount(subpath: EditableSubpath): number {
  if (subpath.anchors.length === 0) return 0
  return subpath.closed ? subpath.anchors.length : subpath.anchors.length - 1
}

function segmentEnds(subpath: EditableSubpath, index: number): [PathAnchor, PathAnchor] {
  const { anchors } = subpath
  return [anchors[index], anchors[(index + 1) % anchors.length]]
}

function isStraightSegment(from: PathAnchor, to: PathAnchor): boolean {
  return from.handleOut === null && to.handleIn === null
}

/** Absolute `M`/`L`/`C`/`Z` path data; a missing handle is written as its own anchor. */
export function serializeEditablePath(path: EditablePath): string {
  const parts: string[] = []
  for (const subpath of path.subpaths) {
    const { anchors } = subpath
    if (anchors.length === 0) continue
    parts.push(`M${num(anchors[0].point.x)} ${num(anchors[0].point.y)}`)
    const total = segmentCount(subpath)
    for (let index = 0; index < total; index += 1) {
      const [from, to] = segmentEnds(subpath, index)
      const closing = subpath.closed && index === total - 1
      if (isStraightSegment(from, to)) {
        if (!closing) parts.push(`L${num(to.point.x)} ${num(to.point.y)}`)
        continue
      }
      const control1 = from.handleOut ?? from.point
      const control2 = to.handleIn ?? to.point
      parts.push(
        `C${num(control1.x)} ${num(control1.y)} ${num(control2.x)} ${num(control2.y)}` +
          ` ${num(to.point.x)} ${num(to.point.y)}`,
      )
    }
    if (subpath.closed) parts.push('Z')
  }
  return parts.join(' ')
}

/** `serializeEditablePath(parseEditablePath(d))`; null when the data cannot be read. */
export function normalizePathData(d: string): string | null {
  const path = parseEditablePath(d)
  return path ? serializeEditablePath(path) : null
}

function uniqueRefs(refs: AnchorRef[]): AnchorRef[] {
  const seen = new Set<string>()
  return refs.filter((ref) => {
    const key = `${ref.subpath}:${ref.index}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** An open subpath has no segment before its first anchor nor after its last one. */
function trimOpenEnds(subpath: EditableSubpath): EditableSubpath {
  if (subpath.closed || subpath.anchors.length === 0) return subpath
  const last = subpath.anchors.length - 1
  return {
    ...subpath,
    anchors: subpath.anchors.map((anchor, index) => {
      if (index !== 0 && index !== last) return anchor
      const handleIn = index === 0 ? null : anchor.handleIn
      const handleOut = index === last ? null : anchor.handleOut
      if (handleIn === anchor.handleIn && handleOut === anchor.handleOut) return anchor
      return anchorWithKind({ point: anchor.point, handleIn, handleOut })
    }),
  }
}

function mapAnchor(
  path: EditablePath,
  ref: AnchorRef,
  transform: (anchor: PathAnchor, subpath: EditableSubpath) => PathAnchor,
): EditablePath {
  const subpath = path.subpaths[ref.subpath]
  if (!subpath || !subpath.anchors[ref.index]) return path
  return {
    subpaths: path.subpaths.map((candidate, subpathIndex) =>
      subpathIndex === ref.subpath
        ? {
            ...candidate,
            anchors: candidate.anchors.map((anchor, anchorIndex) =>
              anchorIndex === ref.index ? transform(anchor, candidate) : anchor,
            ),
          }
        : candidate,
    ),
  }
}

/** Move anchors by `delta`, taking their handles along. */
export function moveAnchors(path: EditablePath, refs: AnchorRef[], delta: Vec2): EditablePath {
  return uniqueRefs(refs).reduce(
    (current, ref) =>
      mapAnchor(current, ref, (anchor) => ({
        ...anchor,
        point: add(anchor.point, delta),
        handleIn: anchor.handleIn ? add(anchor.handleIn, delta) : null,
        handleOut: anchor.handleOut ? add(anchor.handleOut, delta) : null,
      })),
    path,
  )
}

/** Path data with `matrix` applied to every point; data that cannot be read stays as it is. */
export function transformedPath(d: string, matrix: Matrix): string {
  const path = parseEditablePath(d)
  if (!path) return d
  const place = (at: Vec2 | null) => at && applyMatrix(matrix, at)
  return serializeEditablePath({
    subpaths: path.subpaths.map((subpath) => ({
      ...subpath,
      anchors: subpath.anchors.map((anchor) => ({
        ...anchor,
        point: applyMatrix(matrix, anchor.point),
        handleIn: place(anchor.handleIn),
        handleOut: place(anchor.handleOut),
      })),
    })),
  })
}

/**
 * A layer's path data where it is drawn: its own, moved to its `origin`. Every command stays,
 * as the keys of an outline morph only while they share theirs.
 */
export function drawnPath({ origin }: Pick<SceneNode, 'origin'>, d: string): string {
  const segments = origin && parsePathData(d)
  if (!segments) return d
  return segments
    .map(({ command, values }, index) => {
      const upper = command.toUpperCase()
      // relative data follows its start; the first m is absolute
      const absolute = command === upper || index === 0
      const moved = values.map((value, at) => {
        if (!absolute || (upper === 'A' && at < 5)) return value
        const vertical = upper === 'V' || (upper === 'A' ? at === 6 : at % 2 === 1)
        return value + (vertical ? origin.y : origin.x)
      })
      return command + moved.map(num).join(' ')
    })
    .join(' ')
}

function oppositeHandle(anchor: PathAnchor, moved: Vec2, opposite: Vec2 | null): Vec2 | null {
  if (!opposite) return null
  if (anchor.kind === 'symmetric') {
    return point(anchor.point.x * 2 - moved.x, anchor.point.y * 2 - moved.y)
  }
  if (anchor.kind !== 'smooth') return opposite
  const direction = subtract(moved, anchor.point)
  const distance = length(direction)
  if (distance < ZERO_LENGTH) return opposite
  const oppositeLength = length(subtract(opposite, anchor.point))
  return point(
    anchor.point.x - (direction.x / distance) * oppositeLength,
    anchor.point.y - (direction.y / distance) * oppositeLength,
  )
}

/**
 * Move one handle. `linked` honours the anchor kind (smooth keeps the opposite
 * handle collinear with its own length, symmetric mirrors it); `free` moves the
 * handle alone and turns the anchor into a corner.
 */
export function moveHandle(
  path: EditablePath,
  ref: AnchorRef,
  side: 'in' | 'out',
  target: Vec2,
  mode: 'free' | 'linked',
): EditablePath {
  return mapAnchor(path, ref, (anchor) => {
    if (mode === 'free') {
      return {
        ...anchor,
        kind: 'corner',
        handleIn: side === 'in' ? target : anchor.handleIn,
        handleOut: side === 'out' ? target : anchor.handleOut,
      }
    }
    const opposite = oppositeHandle(
      anchor,
      target,
      side === 'in' ? anchor.handleOut : anchor.handleIn,
    )
    return {
      ...anchor,
      handleIn: side === 'in' ? target : opposite,
      handleOut: side === 'out' ? target : opposite,
    }
  })
}

/** Split a segment at `t` with de Casteljau, keeping the curve shape. */
export function insertAnchor(
  path: EditablePath,
  subpathIndex: number,
  segmentIndex: number,
  t: number,
): EditablePath {
  const subpath = path.subpaths[subpathIndex]
  if (!subpath || segmentIndex < 0 || segmentIndex >= segmentCount(subpath)) return path
  const [from, to] = segmentEnds(subpath, segmentIndex)
  const p0 = from.point
  const p1 = from.handleOut ?? from.point
  const p2 = to.handleIn ?? to.point
  const p3 = to.point
  const straight = isStraightSegment(from, to)
  const clamped = Math.min(1, Math.max(0, t))

  const q0 = lerp(p0, p1, clamped)
  const q1 = lerp(p1, p2, clamped)
  const q2 = lerp(p2, p3, clamped)
  const r0 = lerp(q0, q1, clamped)
  const r1 = lerp(q1, q2, clamped)
  const split = lerp(r0, r1, clamped)

  const inserted: PathAnchor = straight
    ? { point: split, handleIn: null, handleOut: null, kind: 'corner' }
    : { point: split, handleIn: r0, handleOut: r1, kind: 'smooth' }
  const anchors = subpath.anchors.map((anchor, index) => {
    if (!straight && index === segmentIndex) return { ...anchor, handleOut: q0 }
    if (!straight && index === (segmentIndex + 1) % subpath.anchors.length) {
      return { ...anchor, handleIn: q2 }
    }
    return anchor
  })
  anchors.splice(segmentIndex + 1, 0, inserted)

  return {
    subpaths: path.subpaths.map((candidate, index) =>
      index === subpathIndex ? { ...candidate, anchors } : candidate,
    ),
  }
}

/**
 * Remove anchors; the neighbours are joined by a segment that keeps their outer
 * handles, and a subpath left without anchors is dropped.
 */
export function deleteAnchors(path: EditablePath, refs: AnchorRef[]): EditablePath {
  const removed = new Map<number, Set<number>>()
  for (const ref of refs) {
    const indices = removed.get(ref.subpath) ?? new Set<number>()
    indices.add(ref.index)
    removed.set(ref.subpath, indices)
  }
  const subpaths = path.subpaths
    .map((subpath, index) => {
      const indices = removed.get(index)
      if (!indices) return subpath
      return trimOpenEnds({
        ...subpath,
        anchors: subpath.anchors.filter((_, anchor) => !indices.has(anchor)),
      })
    })
    .filter((subpath) => subpath.anchors.length > 0)
  return { subpaths }
}

function createdHandle(from: Vec2, toward: Vec2 | null): Vec2 | null {
  if (!toward) return null
  const chord = subtract(toward, from)
  if (isZeroVector(chord)) return null
  return point(from.x + chord.x / 3, from.y + chord.y / 3)
}

function neighbourPoint(subpath: EditableSubpath, index: number, offset: -1 | 1): Vec2 | null {
  const count = subpath.anchors.length
  const neighbour = index + offset
  if (neighbour >= 0 && neighbour < count) return subpath.anchors[neighbour].point
  if (!subpath.closed || count < 2) return null
  return subpath.anchors[(neighbour + count) % count].point
}

/**
 * Tangent shared by both handles: the direction from the previous neighbour to
 * the next one, or the direction of the only handle at an open end.
 */
function tangentDirection(
  anchorPoint: Vec2,
  previous: Vec2 | null,
  next: Vec2 | null,
  handleIn: Vec2 | null,
  handleOut: Vec2 | null,
): Vec2 | null {
  const forward =
    previous && next
      ? subtract(next, previous)
      : handleOut
        ? subtract(handleOut, anchorPoint)
        : handleIn
          ? subtract(anchorPoint, handleIn)
          : null
  if (!forward) return null
  const distance = length(forward)
  if (distance < ZERO_LENGTH) return null
  return point(forward.x / distance, forward.y / distance)
}

/**
 * Change the kind of anchors. `smooth` and `symmetric` create a missing handle
 * one third along the adjacent segment and then align both handles with the
 * anchor tangent — `smooth` keeps each length, `symmetric` gives both the mean
 * length. `corner` only makes the handles independent.
 */
export function setAnchorKind(
  path: EditablePath,
  refs: AnchorRef[],
  kind: AnchorKind,
): EditablePath {
  return uniqueRefs(refs).reduce(
    (current, ref) =>
      mapAnchor(current, ref, (anchor, subpath) => {
        if (kind === 'corner') return { ...anchor, kind }
        const previous = neighbourPoint(subpath, ref.index, -1)
        const next = neighbourPoint(subpath, ref.index, 1)
        const handleIn = anchor.handleIn ?? createdHandle(anchor.point, previous)
        const handleOut = anchor.handleOut ?? createdHandle(anchor.point, next)
        const direction = tangentDirection(anchor.point, previous, next, handleIn, handleOut)
        if (!direction || !handleIn || !handleOut) return { ...anchor, kind, handleIn, handleOut }

        const inLength = length(subtract(anchor.point, handleIn))
        const outLength = length(subtract(handleOut, anchor.point))
        const [alignedIn, alignedOut] =
          kind === 'symmetric'
            ? [(inLength + outLength) / 2, (inLength + outLength) / 2]
            : [inLength, outLength]
        return {
          ...anchor,
          kind,
          handleIn: point(
            anchor.point.x - direction.x * alignedIn,
            anchor.point.y - direction.y * alignedIn,
          ),
          handleOut: point(
            anchor.point.x + direction.x * alignedOut,
            anchor.point.y + direction.y * alignedOut,
          ),
        }
      }),
    path,
  )
}

/** Close a subpath, or open it by removing the closing segment and its handles. */
export function setSubpathClosed(
  path: EditablePath,
  subpathIndex: number,
  closed: boolean,
): EditablePath {
  const subpath = path.subpaths[subpathIndex]
  if (!subpath || subpath.closed === closed) return path
  const updated = trimOpenEnds({ anchors: subpath.anchors, closed })
  return {
    subpaths: path.subpaths.map((candidate, index) =>
      index === subpathIndex ? updated : candidate,
    ),
  }
}

function pointOnSegment(from: PathAnchor, to: PathAnchor, t: number): Vec2 {
  const p0 = from.point
  const p1 = from.handleOut ?? from.point
  const p2 = to.handleIn ?? to.point
  const p3 = to.point
  const inverse = 1 - t
  const a = inverse * inverse * inverse
  const b = 3 * inverse * inverse * t
  const c = 3 * inverse * t * t
  const d = t * t * t
  return point(a * p0.x + b * p1.x + c * p2.x + d * p3.x, a * p0.y + b * p1.y + c * p2.y + d * p3.y)
}

/** Closest point on the path: 32 samples per segment refined by 8 bisection steps. */
export function nearestPointOnPath(
  path: EditablePath,
  target: Vec2,
): { subpath: number; segment: number; t: number; point: Vec2; distance: number } | null {
  let best: { subpath: number; segment: number; t: number; point: Vec2; distance: number } | null =
    null

  path.subpaths.forEach((subpath, subpathIndex) => {
    const total = segmentCount(subpath)
    for (let segment = 0; segment < total; segment += 1) {
      const [from, to] = segmentEnds(subpath, segment)
      const distanceAt = (t: number) => length(subtract(pointOnSegment(from, to, t), target))
      let bestT = 0
      let bestDistance = Infinity
      for (let step = 0; step <= SAMPLE_STEPS; step += 1) {
        const t = step / SAMPLE_STEPS
        const distance = distanceAt(t)
        if (distance < bestDistance) {
          bestDistance = distance
          bestT = t
        }
      }
      let window = 1 / SAMPLE_STEPS
      for (let step = 0; step < REFINE_STEPS; step += 1) {
        window /= 2
        for (const candidate of [bestT - window, bestT + window]) {
          if (candidate < 0 || candidate > 1) continue
          const distance = distanceAt(candidate)
          if (distance < bestDistance) {
            bestDistance = distance
            bestT = candidate
          }
        }
      }
      if (!best || bestDistance < best.distance) {
        best = {
          subpath: subpathIndex,
          segment,
          t: bestT,
          point: pointOnSegment(from, to, bestT),
          distance: bestDistance,
        }
      }
    }
  })

  return best
}

/**
 * Structure of the path: `M`, one letter per segment (`L` when both adjacent
 * handles are missing, otherwise `C`) and `Z` for a closed subpath, with
 * subpaths joined by `|`. Equal signatures are structurally compatible.
 */
export function pathStructureSignature(path: EditablePath): string {
  return path.subpaths
    .filter((subpath) => subpath.anchors.length > 0)
    .map((subpath) => {
      const total = segmentCount(subpath)
      let signature = 'M'
      for (let index = 0; index < total; index += 1) {
        const [from, to] = segmentEnds(subpath, index)
        signature += isStraightSegment(from, to) ? 'L' : 'C'
      }
      return subpath.closed ? `${signature}Z` : signature
    })
    .join('|')
}
