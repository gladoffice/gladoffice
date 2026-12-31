// SPDX-License-Identifier: Apache-2.0
import { isPartialEllipse, rectRadii } from '../model/arc'
import { drawnChildren, maskLayerOf } from '../model/clip'
import { shapeToPathData } from '../engine/to-path'
import { hasEffects } from '../model/effects'
import { drawnMarkers } from '../model/markers'
import { boneAnimation, boneStretch, unbindMatrix } from '../bones/bake'
import { orderedBoneIds } from '../bones/pose'
import { withBakedBends } from '../bones/skin-bake'
import { pathDataToCubicPaths, type CubicPath } from '../engine/path'
import type { Matrix } from '../model/geometry'
import type { TranslationMessage } from '../i18n'
import '../i18n/en-late'
import {
  isGradient,
  type AnimatableProperty,
  type AnimTrack,
  type BoneId,
  type Easing,
  type EllipseNode,
  type GroupNode,
  type Keyframe,
  type Paint,
  type Project,
  type RectNode,
  type SceneNode,
  type Stroke,
  type Vec2,
} from '../model/types'
import {
  type JsonObject,
  type ExportContext,
  type Rgba,
  type TimedValue,
  warn,
  parseColor,
  lottieColor,
  backgroundLayer,
  sortedTrack,
  trackFor,
  animatedProperty,
  scalarProperty,
  scalarFromTrack,
  gradientProperties,
  vectorFromTracks,
  opacityProperty,
  transformProperty,
  cleanNumber,
} from './lottie-export-props'
export { BACKGROUND_LAYER_MATCH } from './lottie-export-props'

function shapeFromCubic(path: CubicPath, sourcePath?: string): JsonObject {
  return {
    i: path.inTangents.map((value) => [value.x, value.y]),
    o: path.outTangents.map((value) => [value.x, value.y]),
    v: path.vertices.map((value) => [value.x, value.y]),
    c: path.closed,
    ...(sourcePath === undefined ? {} : { smD: sourcePath }),
  }
}

function emptyShape(sourcePath?: string): JsonObject {
  return { i: [], o: [], v: [], c: false, ...(sourcePath === undefined ? {} : { smD: sourcePath }) }
}

function shapeForPath(path: string, node: SceneNode, context: ExportContext): JsonObject {
  const paths = pathDataToCubicPaths(path)
  if (!paths || paths.length === 0) {
    if (path.trim())
      warn(
        context,
        `Path data on node “${node.name}” is malformed and was exported as an empty path.`,
        'io.lottie.malformedPath',
        { node: node.name },
      )
    return emptyShape(path)
  }
  if (paths.length > 1) {
    warn(
      context,
      `Path node “${node.name}” contains multiple subpaths; only the first subpath was exported.`,
      'io.lottie.multipleSubpaths',
      { node: node.name },
    )
  }
  return shapeFromCubic(paths[0], path)
}

function sameShapeTopology(left: JsonObject, right: JsonObject): boolean {
  const leftVertices = left.v
  const rightVertices = right.v
  return (
    Array.isArray(leftVertices) &&
    Array.isArray(rightVertices) &&
    leftVertices.length === rightVertices.length &&
    left.c === right.c
  )
}

function pathProperty(
  node: Extract<SceneNode, { type: 'path' }>,
  context: ExportContext,
): JsonObject {
  const track = trackFor(node, 'pathD', context)
  if (!track) return { a: 0, k: shapeForPath(node.d, node, context) }
  const points: TimedValue<JsonObject>[] = []
  for (const keyframe of track.keyframes) {
    if (typeof keyframe.value !== 'string') {
      warn(
        context,
        `Animation “pathD” on node “${node.name}” contains a non-path value and was skipped.`,
        'io.lottie.nonPathAnimation',
        { node: node.name },
      )
      return { a: 0, k: shapeForPath(node.d, node, context) }
    }
    points.push({
      time: keyframe.time,
      value: shapeForPath(keyframe.value, node, context),
      easing: keyframe.easing,
    })
  }
  points.sort((left, right) => left.time - right.time)
  if (
    points.some((point, index) => index > 0 && !sameShapeTopology(points[0].value, point.value))
  ) {
    warn(
      context,
      `Path animation on node “${node.name}” has incompatible vertex topology and was exported as hold keyframes.`,
      'io.lottie.incompatibleTopology',
      { node: node.name },
    )
    points.forEach((point) => {
      point.easing = { kind: 'hold' }
    })
  }
  return animatedProperty(points, context, (value) => value, true)
}

function pointShape(points: Vec2[], closed: boolean): JsonObject {
  return shapeFromCubic({
    vertices: points,
    inTangents: points.map(() => ({ x: 0, y: 0 })),
    outTangents: points.map(() => ({ x: 0, y: 0 })),
    closed,
  })
}

/**
 * A gallery shape's contours as SVG splits them: a drawing command after Z starts a new one
 * at the closed one's start (SVG 2, 9.3.4), so an imported frame keeps its hole. Only for
 * gallery shapes; the shared parser (engine/path.ts) keeps its own reading for everything
 * else (docs/spec/svg-editor.md, Basic shapes).
 */
function galleryContours(d: string): CubicPath[] | null {
  // after Z the pen is at the closed contour's start, so a relative move by nothing starts the
  // next contour there; one pass over the text, then one parse
  return pathDataToCubicPaths(d.replace(/[Zz](?=[\s,]*[ACHLQSTVachlqstv])/g, '$&m0 0'))
}

function shapeItem(node: SceneNode, context: ExportContext): JsonObject | JsonObject[] | null {
  // Lottie's rectangle has one corner radius and its ellipse no arc: those go as outlines
  const radii = node.type === 'rect' ? rectRadii(node) : null
  if (isPartialEllipse(node) || (radii && radii.rx !== radii.ry)) {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:path',
      smId: node.id,
      ks: { a: 0, k: shapeForPath(shapeToPathData(node as RectNode | EllipseNode), node, context) },
    }
  }
  if (node.type === 'rect') {
    return {
      ty: 'rc',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:rect',
      smId: node.id,
      p: { a: 0, k: [node.width / 2, node.height / 2] },
      s: { a: 0, k: [node.width, node.height] },
      r: { a: 0, k: radii!.rx },
    }
  }
  if (node.type === 'ellipse') {
    return {
      ty: 'el',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:ellipse',
      smId: node.id,
      p: { a: 0, k: [0, 0] },
      s: { a: 0, k: [node.rx * 2, node.ry * 2] },
    }
  }
  if (node.type === 'line') {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:line',
      smId: node.id,
      ks: {
        a: 0,
        k: pointShape(
          [
            { x: 0, y: 0 },
            { x: node.x2, y: node.y2 },
          ],
          false,
        ),
      },
    }
  }
  if (node.type === 'polygon') {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:polygon',
      smId: node.id,
      ks: { a: 0, k: pointShape(node.points, node.closed) },
    }
  }
  if (node.type === 'path') {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:path',
      smId: node.id,
      ks: pathProperty(node, context),
    }
  }
  // a gallery shape is its outline (docs/spec/svg-editor.md, Basic shapes); a ring's hole is
  // its second subpath, one `sh` each, which the layer's fill paints together
  const subpaths = node.type === 'shape' ? (galleryContours(node.d) ?? []) : []
  if (node.type === 'shape' && subpaths.length > 1) {
    return subpaths.map((subpath, index) => ({
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:path',
      ...(index === 0 ? { smId: node.id } : {}),
      ks: { a: 0, k: shapeFromCubic(subpath) },
    }))
  }
  if (node.type === 'shape') {
    return {
      ty: 'sh',
      d: 1,
      nm: node.name,
      mn: 'gladoffice:path',
      smId: node.id,
      // parsed once: one contour is the path itself, keeping its data for a re-import
      ks: {
        a: 0,
        k:
          subpaths.length === 1
            ? shapeFromCubic(subpaths[0]!, node.d)
            : shapeForPath(node.d, node, context),
      },
    }
  }
  return null
}

function solidPaint(
  paint: Paint,
  target: 'fill' | 'stroke',
  node: SceneNode,
  context: ExportContext,
): Rgba | null {
  if (paint.kind !== 'solid') return null
  const color = parseColor(paint.color)
  if (!color)
    warn(
      context,
      `The ${target} color “${paint.color}” on node “${node.name}” is invalid and was skipped.`,
      'io.lottie.invalidPaint',
      { target, color: paint.color, node: node.name },
    )
  return color
}

function colorProperty(
  node: SceneNode,
  property: 'fillColor' | 'strokeColor',
  base: Rgba,
  context: ExportContext,
): JsonObject {
  const track = trackFor(node, property, context)
  if (!track) return { a: 0, k: lottieColor(base) }
  const points: TimedValue<Rgba>[] = []
  for (const keyframe of track.keyframes) {
    if (typeof keyframe.value !== 'string') {
      warn(
        context,
        `Animation “${property}” on node “${node.name}” contains a non-color value and was skipped.`,
        'io.lottie.nonColorAnimation',
        { property, node: node.name },
      )
      return { a: 0, k: lottieColor(base) }
    }
    const color = parseColor(keyframe.value)
    if (!color) {
      warn(
        context,
        `Animation “${property}” on node “${node.name}” contains an invalid color and was skipped.`,
        'io.lottie.invalidColorAnimation',
        { property, node: node.name },
      )
      return { a: 0, k: lottieColor(base) }
    }
    if (Math.abs(color.a - base.a) > 1e-6) {
      warn(
        context,
        `Animated color alpha on node “${node.name}” was approximated with a fixed paint opacity.`,
        'io.lottie.fixedColorAlpha',
        { node: node.name },
      )
    }
    points.push({ time: keyframe.time, value: color, easing: keyframe.easing })
  }
  points.sort((left, right) => left.time - right.time)
  return animatedProperty(points, context, lottieColor)
}

/** A gradient fill's or stroke's Lottie properties, its opacity in its stops. */
function gradientItem(
  paint: Paint,
  target: 'fill' | 'stroke',
  node: SceneNode,
  context: ExportContext,
): JsonObject | null {
  if (!isGradient(paint)) return null
  const properties = gradientProperties(paint, () =>
    warn(
      context,
      `A ${target} gradient stop on node “${node.name}” has an invalid color and was left out.`,
      'io.lottie.invalidGradientStop',
      { target, node: node.name },
    ),
  )
  return properties && { o: { a: 0, k: 100 }, ...properties }
}

function fillItem(node: SceneNode, context: ExportContext, contours: number): JsonObject | null {
  const gradient = gradientItem(node.fill, 'fill', node, context)
  // Lottie's fill rule: 1 non-zero, 2 even-odd; only for a gallery shape of several contours
  // (a ring's), everything else exports as it always has (docs/spec/svg-editor.md, Basic shapes)
  const r = node.type === 'shape' && contours > 1 && node.attrs?.['fill-rule'] === 'evenodd' ? 2 : 1
  if (gradient) return { ty: 'gf', nm: `${node.name} Fill`, r, ...gradient }
  const color = solidPaint(node.fill, 'fill', node, context)
  if (!color) return null
  return {
    ty: 'fl',
    nm: `${node.name} Fill`,
    c: colorProperty(node, 'fillColor', color, context),
    o: { a: 0, k: color.a * 100 },
    r,
  }
}

function dashItems(
  node: SceneNode,
  stroke: Stroke,
  context: ExportContext,
): JsonObject[] | undefined {
  // Named as After Effects names them: lottie-web's expression builds draw nothing for
  // unnamed dash entries.
  const values: JsonObject[] = stroke.dash.map((value, index) => {
    const pair = Math.floor(index / 2)
    const suffix = pair === 0 ? '' : String(pair + 1)
    return index % 2 === 0
      ? { n: 'd', nm: `dash${suffix}`, v: { a: 0, k: value } }
      : { n: 'g', nm: `gap${suffix}`, v: { a: 0, k: value } }
  })
  const dashOffset = trackFor(node, 'dashOffset', context)
  if (stroke.dashOffset !== 0 || dashOffset) {
    values.push({
      n: 'o',
      nm: 'offset',
      v: scalarProperty(node, 'dashOffset', stroke.dashOffset, context),
    })
  }
  return values.length > 0 ? values : undefined
}

function strokeItem(node: SceneNode, context: ExportContext): JsonObject | null {
  if (!node.stroke) return null
  const gradient = gradientItem(node.stroke.paint, 'stroke', node, context)
  const color = gradient ? null : solidPaint(node.stroke.paint, 'stroke', node, context)
  const paint = gradient
    ? { ty: 'gs', ...gradient }
    : color && {
        ty: 'st',
        c: colorProperty(node, 'strokeColor', color, context),
        o: { a: 0, k: color.a * 100 },
      }
  if (!paint) return null
  const lineCaps: Record<Stroke['cap'], number> = { butt: 1, round: 2, square: 3 }
  const lineJoins: Record<Stroke['join'], number> = { miter: 1, round: 2, bevel: 3 }
  const dashes = dashItems(node, node.stroke, context)
  return {
    ...paint,
    nm: `${node.name} Stroke`,
    w: scalarProperty(node, 'strokeWidth', node.stroke.width, context),
    lc: lineCaps[node.stroke.cap],
    lj: lineJoins[node.stroke.join],
    ml: 4,
    ...(dashes ? { d: dashes } : {}),
  }
}

function shapeContents(node: SceneNode, context: ExportContext): JsonObject[] {
  const geometry = shapeItem(node, context)
  if (!geometry) return []
  // The first item is on top in Lottie: the stroke goes before the fill so it covers it.
  const result = Array.isArray(geometry) ? geometry : [geometry]
  // a gallery shape of several contours is one `sh` per contour, as the parser split them
  const fill = fillItem(node, context, Array.isArray(geometry) ? geometry.length : 1)
  const stroke = strokeItem(node, context)
  if (stroke) result.push(stroke)
  if (fill) result.push(fill)
  return result
}

/** `attrs` have no Lottie equivalent; clipping and effects are worth one warning. */
const VISUAL_ATTRIBUTES = ['clip-path', 'mask', 'filter']

function noteIgnoredAttributes(node: SceneNode, context: ExportContext): void {
  if (hasEffects(node))
    warn(
      context,
      'Blur and drop shadow are not supported by the Lottie subset and were left out.',
      'io.lottie.effectsIgnored',
    )
  if (drawnMarkers(node).start || drawnMarkers(node).end)
    warn(
      context,
      'Line end markers are not supported by the Lottie subset and were left out.',
      'io.lottie.markersIgnored',
    )
  if (node.blend)
    warn(
      context,
      'Blend modes are not supported by the Lottie subset and were left out.',
      'io.lottie.blendIgnored',
    )
  if (!VISUAL_ATTRIBUTES.some((name) => node.attrs?.[name] !== undefined)) return
  warn(
    context,
    'Clipping, masking and filter attributes are unsupported by the Lottie subset and were ignored.',
    'io.lottie.attrsIgnored',
  )
}

function transformShapeItem(node: SceneNode, context: ExportContext): JsonObject {
  return { ty: 'tr', nm: `${node.name} Transform`, ...transformProperty(node, context) }
}

/** A group's drawn children; a clipping or masked group is written unclipped, with a warning. */
function lottieChildren(node: GroupNode, context: ExportContext): string[] {
  const drawn = drawnChildren(context.project, node)
  if (drawn.length !== node.children.length && maskLayerOf(context.project, node))
    warn(
      context,
      'Opacity masks are not supported by the Lottie subset; their layers were written unmasked.',
      'io.lottie.maskIgnored',
    )
  else if (drawn.length !== node.children.length)
    warn(
      context,
      'Clipping groups are not supported by the Lottie subset; their layers were written unclipped.',
      'io.lottie.clipIgnored',
    )
  return drawn
}

/** A group's children as shape items, top first (the reverse of SVG order). */
function groupItems(
  node: GroupNode,
  context: ExportContext,
  ancestors: ReadonlySet<string>,
): JsonObject[] {
  return lottieChildren(node, context)
    .flatMap((childId) => {
      const child = nestedNode(childId, context, ancestors)
      return child ? [child] : []
    })
    .reverse()
}

function skipUnsupportedNode(node: SceneNode, context: ExportContext): boolean {
  if (node.type === 'foreign') {
    warn(
      context,
      `Foreign element “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.foreignSkipped',
      { node: node.name },
    )
    return true
  }
  if (node.type === 'text' || node.type === 'image') {
    const type = node.type === 'text' ? 'Text' : 'Image'
    warn(
      context,
      `${type} node “${node.name}” is unsupported by the Lottie subset and was skipped.`,
      'io.lottie.unsupportedNode',
      { type, node: node.name },
    )
    return true
  }
  return false
}

function nestedNode(
  id: string,
  context: ExportContext,
  ancestors: ReadonlySet<string>,
): JsonObject | null {
  const node = context.project.nodes[id]
  if (!node || ancestors.has(id)) return null
  if (skipUnsupportedNode(node, context)) return null
  noteIgnoredAttributes(node, context)
  const nextAncestors = new Set(ancestors).add(id)
  const items =
    node.type === 'group' ? groupItems(node, context, nextAncestors) : shapeContents(node, context)
  items.push(transformShapeItem(node, context))
  return {
    ty: 'gr',
    nm: node.name,
    mn: `gladoffice:${node.type}`,
    smId: node.id,
    hd: !node.visible,
    it: items,
  }
}

function rootLayer(
  node: SceneNode,
  index: number,
  context: ExportContext,
  groups: SceneNode[] = [],
): JsonObject | null {
  if (skipUnsupportedNode(node, context)) return null
  noteIgnoredAttributes(node, context)
  const shapes =
    node.type === 'group'
      ? groupItems(node, context, new Set([node.id]))
      : shapeContents(node, context)
  return {
    ddd: 0,
    ind: index,
    ty: 4,
    nm: node.name,
    mn: `gladoffice:${node.type}`,
    smId: node.id,
    hd: !node.visible,
    sr: 1,
    ks: transformProperty(node, context, opacityProperty([...groups, node], context)),
    ao: 0,
    shapes,
    ip: 0,
    op: (context.project.duration * context.project.fps) / 1000,
    st: 0,
    bm: 0,
  }
}

// Bones (docs/spec/svg-bones.md, Save and export → Lottie): a null layer per bone, parented
// to its parent bone's layer. An attached part's layer hangs below a null holding
// `W(setup)⁻¹` (then one null per group around the part, replaying `P`), so the part's own
// transform and tracks are written unchanged. A group holding attached parts becomes a null
// layer and its children become layers, to keep the draw order; players do not pass a null
// layer's opacity down, so each child layer carries the groups' opacity.

function attachedBone(node: SceneNode, context: ExportContext): BoneId | null {
  const boneId = node.boneId
  return boneId && context.project.bones?.[boneId] ? boneId : null
}

function carriesPart(node: SceneNode, context: ExportContext, seen = new Set<string>()): boolean {
  if (attachedBone(node, context)) return true
  if (node.type !== 'group' || seen.has(node.id)) return false
  seen.add(node.id)
  return node.children.some((id) => {
    const child = context.project.nodes[id]
    return child ? carriesPart(child, context, seen) : false
  })
}

function nullLayer(
  name: string,
  match: string,
  ks: JsonObject,
  parent: number | undefined,
  context: ExportContext,
  ind = ++context.layerIndex,
): JsonObject {
  return {
    ddd: 0,
    ind,
    ty: 3,
    nm: name,
    mn: match,
    sr: 1,
    ks,
    ao: 0,
    ip: 0,
    op: (context.project.duration * context.project.fps) / 1000,
    st: 0,
    bm: 0,
    ...(parent === undefined ? {} : { parent }),
  }
}

/** A matrix as a Lottie transform: `translate · rotate · skew · scale`, anchor at the origin. */
function matrixTransform(matrix: Matrix): JsonObject {
  const scaleX = Math.hypot(matrix.a, matrix.b)
  const radians = scaleX > 1e-12 ? Math.atan2(matrix.b, matrix.a) : 0
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const scaleY = scaleX > 1e-12 ? (matrix.a * matrix.d - matrix.b * matrix.c) / scaleX : 0
  const shear = cos * matrix.c + sin * matrix.d
  // Lottie players skew by `x' = x - tan(sk)·y` (with `sa` 0).
  const skew = Math.abs(scaleY) > 1e-12 ? (-Math.atan(shear / scaleY) * 180) / Math.PI : 0
  return {
    a: { a: 0, k: [0, 0, 0] },
    p: { a: 0, k: [cleanNumber(matrix.e), cleanNumber(matrix.f), 0] },
    s: { a: 0, k: [cleanNumber(scaleX * 100), cleanNumber(scaleY * 100), 100] },
    r: { a: 0, k: cleanNumber((radians * 180) / Math.PI) },
    o: { a: 0, k: 100 },
    sk: { a: 0, k: cleanNumber(skew) },
    sa: { a: 0, k: 0 },
  }
}

function keyTrack(
  property: AnimatableProperty,
  keyframes: Keyframe[] | undefined,
): AnimTrack | undefined {
  if (!keyframes || keyframes.length === 0) return undefined
  return sortedTrack({ id: '', nodeId: '', property, keyframes })
}

function boneTransform(boneId: BoneId, context: ExportContext): JsonObject {
  const { project } = context
  const name = project.bones![boneId].name
  const animation = boneAnimation(project, boneId, {
    fps: project.fps,
    durationMs: project.duration,
  })
  const fixed = { a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } }
  const rest = { o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 } }
  if (animation.kind === 'static') {
    return {
      ...fixed,
      p: { a: 0, k: [animation.x, animation.y, 0] },
      r: { a: 0, k: animation.rotation },
      ...rest,
    }
  }
  if (animation.kind === 'keyframes') {
    const { base } = animation
    return {
      a: fixed.a,
      p: vectorFromTracks(
        keyTrack('x', animation.x),
        keyTrack('y', animation.y),
        'x',
        'y',
        name,
        base.x,
        base.y,
        context,
        1,
        0,
      ),
      s: fixed.s,
      r: scalarFromTrack(keyTrack('rotation', animation.rotation), base.rotation, context),
      ...rest,
    }
  }
  const linear: Easing = { kind: 'linear' }
  const samples = animation.samples
  return {
    a: fixed.a,
    p: animatedProperty(
      samples.map((sample) => ({
        time: sample.timeMs,
        value: [sample.x, sample.y, 0],
        easing: linear,
      })),
      context,
      (value) => value,
    ),
    s: fixed.s,
    r: animatedProperty(
      samples.map((sample) => ({ time: sample.timeMs, value: sample.rotation, easing: linear })),
      context,
      (value) => [value],
    ),
    ...rest,
  }
}

/** A bone's own stretch, on a layer of its own below the bone's: its children do not take it. */
function stretchTransform(keyframes: Keyframe[], name: string, context: ExportContext): JsonObject {
  const track = keyTrack('scaleX', keyframes)
  return {
    a: { a: 0, k: [0, 0, 0] },
    p: { a: 0, k: [0, 0, 0] },
    s: vectorFromTracks(track, undefined, 'scaleX', 'scaleY', name, 1, 1, context, 100, 100),
    r: { a: 0, k: 0 },
    o: { a: 0, k: 100 },
    sk: { a: 0, k: 0 },
    sa: { a: 0, k: 0 },
  }
}

/** One null layer per bone, first in the list; empty without bones. */
function boneLayers(context: ExportContext): JsonObject[] {
  const bones = context.project.bones ?? {}
  const ids = orderedBoneIds(context.project)
  for (const id of ids) context.boneLayerIndex.set(id, ++context.layerIndex)
  // As `boneWorldMatrices`: a bone whose parent is missing or closes a cycle is a root.
  const parents = new Map<BoneId, BoneId | null>()
  const visiting = new Set<BoneId>()
  const visit = (id: BoneId): void => {
    if (parents.has(id)) return
    visiting.add(id)
    const parentId = bones[id].parentId
    const linked = parentId && bones[parentId] && !visiting.has(parentId) ? parentId : null
    if (linked) visit(linked)
    visiting.delete(id)
    parents.set(id, linked)
  }
  ids.forEach(visit)
  return ids.map((id) => {
    const bone = bones[id]
    const parentId = parents.get(id)
    const parent = parentId ? context.boneLayerIndex.get(parentId) : undefined
    return nullLayer(
      bone.name,
      'gladoffice:bone',
      boneTransform(id, context),
      parent,
      context,
      context.boneLayerIndex.get(id),
    )
  })
}

/**
 * Writes the node's layers in draw order (top first). `parent` is the layer the node hangs
 * from, `groups` the split groups around it (outermost first).
 */
function emitNode(
  id: string,
  parent: number | undefined,
  groups: SceneNode[],
  hidden: boolean,
  context: ExportContext,
  out: JsonObject[],
): void {
  const node = context.project.nodes[id]
  if (!node || groups.some((group) => group.id === id)) return
  const boneId = attachedBone(node, context)
  if (boneId) {
    let bone = context.boneLayerIndex.get(boneId)
    const stretch = boneStretch(context.project, boneId)
    if (stretch) {
      const { name } = context.project.bones![boneId]
      const layer = nullLayer(
        `${name} Stretch`,
        'gladoffice:bone',
        stretchTransform(stretch, name, context),
        bone,
        context,
      )
      out.push(layer)
      bone = layer.ind as number
    }
    let chain = nullLayer(
      `${node.name} Bind`,
      'gladoffice:bind',
      matrixTransform(unbindMatrix(context.project, boneId)),
      bone,
      context,
    )
    out.push(chain)
    for (const group of groups) {
      chain = nullLayer(
        group.name,
        'gladoffice:group',
        transformProperty(group, context, { a: 0, k: 100 }),
        chain.ind as number,
        context,
      )
      out.push(chain)
    }
    parent = chain.ind as number
  } else if (node.type === 'group' && carriesPart(node, context)) {
    const layer = nullLayer(
      node.name,
      'gladoffice:group',
      // Its opacity is multiplied into the child layers.
      transformProperty(node, context, { a: 0, k: 100 }),
      parent,
      context,
    )
    out.push(layer)
    const inside = [...groups, node]
    for (const child of [...lottieChildren(node, context)].reverse()) {
      emitNode(child, layer.ind as number, inside, hidden || !node.visible, context, out)
    }
    return
  }
  const layer = rootLayer(node, ++context.layerIndex, context, groups)
  if (!layer) return
  if (hidden) layer.hd = true
  out.push(parent === undefined ? layer : { ...layer, parent })
}

/** Export the editor scene graph to the supported Lottie/bodymovin 5.7 subset. */
export function exportLottie(source: Project): {
  lottie: Record<string, unknown>
  warnings: string[]
  warningMessages: TranslationMessage[]
} {
  const warnings: string[] = []
  const warningMessages: TranslationMessage[] = []
  const project = withBakedBends(source)
  const tracks = new Map<string, Map<AnimatableProperty, AnimTrack>>()
  for (const sourceTrack of project.tracks) {
    // Bone tracks (`nodeId` '') are written on the bone layers.
    if (sourceTrack.keyframes.length === 0 || sourceTrack.boneId !== undefined) continue
    const nodeTracks = tracks.get(sourceTrack.nodeId) ?? new Map<AnimatableProperty, AnimTrack>()
    nodeTracks.set(sourceTrack.property, sortedTrack(sourceTrack))
    tracks.set(sourceTrack.nodeId, nodeTracks)
  }
  const context: ExportContext = {
    project,
    warnings,
    warningMessages,
    warningSet: new Set(),
    tracks,
    layerIndex: 0,
    boneLayerIndex: new Map(),
  }
  const layers = boneLayers(context)
  for (const id of [...project.rootIds].reverse())
    emitNode(id, undefined, [], false, context, layers)
  // the first layer is drawn on top: the background goes last
  const background = backgroundLayer(context)
  if (background) layers.push(background)
  const lottie: JsonObject = {
    v: '5.7.0',
    fr: project.fps,
    ip: 0,
    op: (project.duration * project.fps) / 1000,
    w: project.width,
    h: project.height,
    nm: project.name,
    ddd: 0,
    assets: [],
    layers,
  }
  return { lottie, warnings, warningMessages }
}
