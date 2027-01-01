// SPDX-License-Identifier: Apache-2.0
import { hasBackground } from '../model/background'
import { drawnPath } from '../engine/path-edit'
import { clipShapeOf, maskLayerOf, maskRegion } from '../model/clip'
import { idsIn, renameMarkupIds } from './render-ids'
import { shapeMarkupAttributes } from './shape-file'
import { blendStyle, filterMarkup, filterRegion, hasEffects } from '../model/effects'
import { drawnMarkers, markerColor, markerMarkup } from '../model/markers'
import { drawnPaint, isIdentityTransform, transformAtOrigin } from '../model/geometry'
import {
  SWATCH_ATTR,
  WEB_ADDRESS,
  isGradient,
  type GradientPaint,
  type Paint,
  type Project,
  type SceneNode,
  type Transform,
} from '../model/types'
import { escapeMarkup } from '@gladoffice/platform/escape'
import { dublinCoreMarkup } from '@gladoffice/gladformat/metadata-dc'
import { isPartialEllipse } from '../model/arc'
import { arcAttributes, rectRadiusAttributes } from './svg-arc'

export function formatSvgNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)))
}

export function serializeAttributes(values: Record<string, string | number | undefined>): string {
  return Object.entries(values)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([name, value]) => ` ${name}="${escapeMarkup(String(value))}"`)
    .join('')
}

/** True when the transform only moves the node, so it can live in plain coordinates. */
function isTranslationOnly(transform: Transform): boolean {
  return (
    transform.rotation === 0 &&
    transform.scaleX === 1 &&
    transform.scaleY === 1 &&
    (transform.skewX ?? 0) === 0
  )
}

/**
 * The shortest SVG transform for the model's transform, or `undefined` for none.
 * `translate(x y) rotate(r ax ay) translate(ax ay) scale(sx sy) skewX(k) translate(-ax -ay)`
 * equals `translate(x+ax y+ay) rotate(r) scale(sx sy) skewX(k) translate(-ax -ay)`;
 * identity parts are left out. The importer reads this shape back with its anchor.
 */
function transformToSvg(transform: Transform): string | undefined {
  const { x, y, rotation, scaleX, scaleY, anchorX, anchorY } = transform
  const pair = (first: number, second: number) =>
    `${formatSvgNumber(first)} ${formatSvgNumber(second)}`
  // Parts are judged as written, so a decomposed 0.9999999999 scale is no `scale(1 1)`.
  const linearParts = [
    formatSvgNumber(rotation) === '0' ? '' : `rotate(${formatSvgNumber(rotation)})`,
    pair(scaleX, scaleY) === '1 1' ? '' : `scale(${pair(scaleX, scaleY)})`,
    formatSvgNumber(transform.skewX ?? 0) === '0'
      ? ''
      : `skewX(${formatSvgNumber(transform.skewX ?? 0)})`,
  ].filter(Boolean)
  const linear = linearParts.length > 0
  const parts: string[] = []
  const lead = linear ? pair(x + anchorX, y + anchorY) : pair(x, y)
  if (lead !== '0 0') parts.push(`translate(${lead})`)
  if (linear) {
    parts.push(...linearParts)
    const anchor = pair(-anchorX, -anchorY)
    if (anchor !== '0 0') parts.push(`translate(${anchor})`)
  }
  return parts.length > 0 ? parts.join(' ') : undefined
}

/** The layer name the importer gives an element without `data-name` or `id`. */
export function fallbackLayerName(tag: string): string {
  if (tag === 'g') return 'Group'
  if (tag === 'circle') return 'Ellipse'
  return tag[0].toUpperCase() + tag.slice(1)
}

export interface SvgSerializationContext {
  project: Project
  gradientIds: Map<string, string>
  /** The `<filter>` id of each layer with a blur or shadow (docs/spec/svg-effects.md). */
  filterIds: Map<string, string>
  /** The `<clipPath>` id of each clipping group (docs/spec/svg-effects.md, Clipping). */
  clipIds: Map<string, string>
  /** The `<mask>` ids of masked groups (docs/spec/svg-effects.md, Opacity masks). */
  maskIds: Map<string, string>
  /** The `<marker>` ids by `nodeId:start` and `nodeId:end` (docs/spec/svg-effects.md, Markers). */
  markerIds: Map<string, string>
  reachable: SceneNode[]
  /** Preserved `attrs.id` values, de-duplicated across the document. */
  elementIds: Map<string, string>
  /**
   * Nodes below an ancestor that may set `stroke` or one of its parts, so their own
   * `stroke="none"` and default stroke parts matter.
   */
  strokeInherited: Set<string>
  /** An ellipse with equal radii stays an `<ellipse>`, which the kept stylesheet's rules name. */
  ellipseRules: boolean
  /** Text layers written as one `<path>` of their glyphs, by node id (Convert to outlines). */
  outlines?: ReadonlyMap<string, string>
}

/**
 * How an SVG export writes its text (docs/spec/svg-editor.md, Text in exported SVGs):
 * `fontCss` holds `@font-face` rules with data URLs (Embed fonts), `outlines` the glyph
 * paths of text layers by node id (Convert to outlines). Neither: font names only.
 */
export interface SvgText {
  fontCss?: string
  outlines?: ReadonlyMap<string, string>
}

/** The embedded fonts as a `<style>` for `<defs>`; nothing without any. */
export function fontStyle(text: SvgText | undefined): string {
  const css = text?.fontCss
  return css ? `<style>${css.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</style>` : ''
}

interface ReachableOptions {
  /** The static export keeps hidden nodes and marks them `display="none"`. */
  includeHidden?: boolean
}

interface ContextOptions extends ReachableOptions {
  outlines?: ReadonlyMap<string, string>
}

function gradientKey(nodeId: string, target: 'fill' | 'stroke'): string {
  return `${nodeId}:${target}`
}

function paintValue(
  paint: Paint,
  nodeId: string,
  target: 'fill' | 'stroke',
  context: SvgSerializationContext,
): string {
  if (paint.kind === 'none') return 'none'
  if (paint.kind === 'solid') return paint.color
  return `url(#${context.gradientIds.get(gradientKey(nodeId, target)) ?? ''})`
}

/**
 * A `none` paint yields to the original value the importer could not map, so an
 * unmappable `fill="url(#turned)"` (a gradientTransform) survives the round-trip. Editing the paint drops
 * the preserved value (see `SetNodePropsCommand`), and the canvas follows the same
 * rule so what is rendered and what is exported agree.
 */
export function keepsPreservedPaint(node: SceneNode, target: 'fill' | 'stroke'): boolean {
  const paint = target === 'fill' ? node.fill : (node.stroke?.paint ?? { kind: 'none' as const })
  const kept = node.attrs?.[target]
  return paint.kind === 'none' && kept !== undefined && !isInitialPaint(kept)
}

/**
 * What a layer keeps for a paint or a font nothing sets, which the file then leaves out: a
 * clone fills in its own paint. The model has the initial one, for a font a browser's default.
 */
export const UNSET = 'inherit'
export const INITIAL_FILL = '#000000'
export const INITIAL_FONT = 'serif'

/** What a cloned layer says of a paint it has not got; for its own picture it is the initial one. */
export const isInitialPaint = (kept: string): boolean => kept === UNSET || kept === 'none'

/** Whether a layer's paint is written as its kept attribute says, or not at all (Clones, Kept paints). */
export function leavesPaint(node: SceneNode, target: 'fill' | 'stroke'): boolean {
  if (keepsPreservedPaint(node, target)) return true
  if (!isInitialPaint(node.attrs?.[target] ?? '')) return false
  return target === 'stroke'
    ? node.stroke === null
    : node.fill.kind === 'solid' && node.fill.color === INITIAL_FILL
}

/**
 * A layer's kept attributes without its kept stroke: the paint and every `stroke-*` part
 * kept with it (an opacity of 0, a width, a dash), for a stroke the panel replaces whole.
 */
export function withoutKeptStroke(attrs: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(attrs).filter(([name]) => name !== 'stroke' && !name.startsWith('stroke-')),
  )
}

function paintAttributes(
  node: SceneNode,
  context: SvgSerializationContext,
): Record<string, string | number | undefined> {
  const result: Record<string, string | number | undefined> = {
    fill: leavesPaint(node, 'fill') ? undefined : paintValue(node.fill, node.id, 'fill', context),
    opacity: node.opacity === 1 ? undefined : formatSvgNumber(node.opacity),
    filter: context.filterIds.has(node.id) ? `url(#${context.filterIds.get(node.id)})` : undefined,
    'clip-path': context.clipIds.has(node.id) ? `url(#${context.clipIds.get(node.id)})` : undefined,
    mask: context.maskIds.has(node.id) ? `url(#${context.maskIds.get(node.id)})` : undefined,
    'marker-start': context.markerIds.has(`${node.id}:start`)
      ? `url(#${context.markerIds.get(`${node.id}:start`)})`
      : undefined,
    'marker-end': context.markerIds.has(`${node.id}:end`)
      ? `url(#${context.markerIds.get(`${node.id}:end`)})`
      : undefined,
    // the blend mode joins the kept style (docs/spec/svg-effects.md, Blend modes)
    style: node.blend ? blendStyle(node) : undefined,
    // `none` is the initial stroke: it is written only where an ancestor may set one.
    stroke: leavesPaint(node, 'stroke')
      ? undefined
      : node.stroke
        ? paintValue(node.stroke.paint, node.id, 'stroke', context)
        : context.strokeInherited.has(node.id)
          ? 'none'
          : undefined,
  }
  if (node.stroke) {
    // A part at its initial value is left out unless an ancestor may set another.
    const part = (value: string, initial: string) =>
      value === initial && !context.strokeInherited.has(node.id) ? undefined : value
    result['stroke-width'] = part(formatSvgNumber(node.stroke.width), '1')
    result['stroke-linecap'] = part(node.stroke.cap, 'butt')
    result['stroke-linejoin'] = part(node.stroke.join, 'miter')
    result['stroke-dasharray'] = part(
      node.stroke.dash.length > 0 ? node.stroke.dash.map(formatSvgNumber).join(' ') : 'none',
      'none',
    )
    result['stroke-dashoffset'] = part(formatSvgNumber(node.stroke.dashOffset), '0')
  }
  return result
}

/** Nodes reachable from the roots, in document order. */
function collectReachableNodes(project: Project, options: ReachableOptions = {}): SceneNode[] {
  const result: SceneNode[] = []
  const visited = new Set<string>()
  const visit = (id: string) => {
    if (visited.has(id)) return
    visited.add(id)
    const node = project.nodes[id]
    if (!node || (!node.visible && !options.includeHidden)) return
    result.push(node)
    if (node.type === 'group') node.children.forEach(visit)
  }
  project.rootIds.forEach(visit)
  return result
}

/**
 * Whether a selector of the kept stylesheet names `tag` (docs/spec/svg-editor.md, Import
 * safety). A word in a value (a keyframes name) also counts, so such a name can keep or drop
 * the `<ellipse>`; either way the drawing is the same.
 */
function keptSheetNames(project: Project, tag: string): boolean {
  // `[` after a CDATA opening, `|` after a namespace prefix, `;` after an escaped `>`
  const pattern = new RegExp(`[\\s,>+~({}[|;]${tag}(?![\\w(-])`)
  return (project.preserved?.head ?? []).some((part) =>
    [...part.matchAll(/<(?:\w+:)?style[^>]*>([\s\S]*?)<\/(?:\w+:)?style>/g)].some(([, css]) =>
      pattern.test(` ${css}`),
    ),
  )
}

export function createSvgSerializationContext(
  project: Project,
  options: ContextOptions = {},
): SvgSerializationContext {
  const reachable = collectReachableNodes(project, options)
  // Only ids the editor emits itself take part in this pool: `url(#…)` references
  // inside markup and attributes are never rewritten, and ids living in
  // `preserved.defs` are outside it — a renamed node id can therefore break a
  // reference that pointed at a duplicate id in the source document.
  const usedIds = new Set<string>()
  const elementIds = new Map<string, string>()
  for (const node of reachable) {
    const preferred = node.attrs?.id
    if (!preferred) continue
    let candidate = preferred
    let suffix = 2
    while (usedIds.has(candidate)) {
      candidate = `${preferred}-${suffix}`
      suffix += 1
    }
    usedIds.add(candidate)
    elementIds.set(node.id, candidate)
  }
  // a new definition never takes an id a kept definition has
  const kept = idsIn((rename) => renameMarkupIds(project.preserved?.defs ?? '', rename))
  for (const id of kept.own) usedIds.add(id)

  const gradientIds = new Map<string, string>()
  let gradientIndex = 0
  const nextGradientId = () => {
    let candidate: string
    do {
      gradientIndex += 1
      candidate = `gradient-${gradientIndex}`
    } while (usedIds.has(candidate))
    usedIds.add(candidate)
    return candidate
  }
  for (const node of reachable) {
    if (isGradient(node.fill)) {
      gradientIds.set(gradientKey(node.id, 'fill'), nextGradientId())
    }
    if (node.stroke && isGradient(node.stroke.paint)) {
      gradientIds.set(gradientKey(node.id, 'stroke'), nextGradientId())
    }
  }
  const definitionIds = (prefix: string, wanted: (node: SceneNode) => boolean) => {
    const ids = new Map<string, string>()
    let index = 0
    for (const node of reachable) {
      if (!wanted(node)) continue
      let candidate: string
      do {
        index += 1
        candidate = `${prefix}-${index}`
      } while (usedIds.has(candidate))
      usedIds.add(candidate)
      ids.set(node.id, candidate)
    }
    return ids
  }
  return {
    project,
    gradientIds,
    filterIds: definitionIds('filter', hasEffects),
    clipIds: definitionIds('clip', (node) => clipShapeOf(project, node) !== null),
    maskIds: definitionIds('mask', (node) => maskLayerOf(project, node) !== null),
    markerIds: new Map(
      (['start', 'end'] as const).flatMap((end) =>
        [...definitionIds(`marker-${end}`, (node) => drawnMarkers(node)[end] !== undefined)].map(
          ([nodeId, id]) => [`${nodeId}:${end}`, id] as const,
        ),
      ),
    ),
    reachable,
    elementIds,
    strokeInherited: strokeInheritedNodes(project),
    ellipseRules: keptSheetNames(project, 'ellipse') && !keptSheetNames(project, 'circle'),
    ...(options.outlines ? { outlines: options.outlines } : {}),
  }
}

function setsStroke(attributes: Record<string, string> | undefined): boolean {
  return (
    Object.entries(attributes ?? {}).some(
      ([name, value]) => name.startsWith('stroke') && !isInitialPaint(value),
    ) || /stroke/i.test(attributes?.style ?? '')
  )
}

/**
 * Nodes that could inherit a stroke: below a stroked group, a root `stroke`, or a
 * kept stylesheet (whose rules the editor does not evaluate).
 */
function strokeInheritedNodes(project: Project): Set<string> {
  const result = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string, inherited: boolean) => {
    if (visited.has(id)) return
    visited.add(id)
    const node = project.nodes[id]
    if (!node) return
    if (inherited) result.add(id)
    if (node.type !== 'group') return
    const passes = inherited || node.stroke !== null || setsStroke(node.attrs)
    node.children.forEach((child) => visit(child, passes))
  }
  const preserved = project.preserved
  const rootStroke =
    setsStroke(preserved?.rootAttributes) ||
    (preserved?.head.some((entry) => /<style[\s>]/i.test(entry)) ?? false)
  project.rootIds.forEach((id) => visit(id, rootStroke))
  return result
}

function gradientDefinition(id: string, paint: GradientPaint): string {
  const stops = paint.stops
    .map(
      (stop) =>
        `<stop${serializeAttributes({
          offset: formatSvgNumber(stop.offset),
          'stop-color': stop.color,
          'stop-opacity': formatSvgNumber(stop.opacity),
          [SWATCH_ATTR]: stop.swatch,
        })}/>`,
    )
    .join('')
  if (paint.kind === 'radial-gradient') {
    const { center, focal } = paint
    const offCentre = focal !== undefined && (focal.x !== center.x || focal.y !== center.y)
    return `<radialGradient${serializeAttributes({
      id,
      gradientUnits: 'userSpaceOnUse',
      cx: formatSvgNumber(center.x),
      cy: formatSvgNumber(center.y),
      r: formatSvgNumber(paint.radius),
      fx: offCentre ? formatSvgNumber(focal.x) : undefined,
      fy: offCentre ? formatSvgNumber(focal.y) : undefined,
    })}>${stops}</radialGradient>`
  }
  return `<linearGradient${serializeAttributes({
    id,
    gradientUnits: 'userSpaceOnUse',
    x1: formatSvgNumber(paint.from.x),
    y1: formatSvgNumber(paint.from.y),
    x2: formatSvgNumber(paint.to.x),
    y2: formatSvgNumber(paint.to.y),
  })}>${stops}</linearGradient>`
}

export function serializeGradientDefinitions(context: SvgSerializationContext): string {
  const definitions: string[] = []
  for (const node of context.reachable) {
    if (isGradient(node.fill)) {
      definitions.push(
        gradientDefinition(
          context.gradientIds.get(gradientKey(node.id, 'fill'))!,
          drawnPaint(node, node.fill),
        ),
      )
    }
    if (node.stroke && isGradient(node.stroke.paint)) {
      definitions.push(
        gradientDefinition(
          context.gradientIds.get(gradientKey(node.id, 'stroke'))!,
          drawnPaint(node, node.stroke.paint),
        ),
      )
    }
  }
  return definitions.join('')
}

/** The `<filter>` of every layer with a blur or shadow (docs/spec/svg-effects.md). */
export function serializeFilterDefinitions(context: SvgSerializationContext): string {
  return context.reachable
    .map((node) => {
      const id = context.filterIds.get(node.id)
      return id ? filterMarkup(id, node, filterRegion(context.project, node.id)) : ''
    })
    .join('')
}

/**
 * A clipping shape as its `<clipPath>` writes it, and the canvas draws it: the geometry and
 * the transform (`transform` in the caller's form), no paint (docs/spec/svg-effects.md).
 */
export function clipShapeMarkup(node: SceneNode, transform: string | undefined): string {
  const common = { transform, 'clip-rule': node.attrs?.['clip-rule'] }
  const n = formatSvgNumber
  switch (node.type) {
    case 'rect':
      return `<rect${serializeAttributes({ ...common, width: n(node.width), height: n(node.height), ...rectRadiusAttributes(node) })}/>`
    case 'ellipse':
      if (isPartialEllipse(node))
        // with its arc data, so a released clip reopens as an editable ellipse
        return `<path${serializeAttributes({ ...common, ...arcAttributes(node, { x: 0, y: 0 }) })}/>`
      return `<ellipse${serializeAttributes({ ...common, rx: n(node.rx), ry: n(node.ry) })}/>`
    case 'polygon':
      return `<${node.closed ? 'polygon' : 'polyline'}${serializeAttributes({
        ...common,
        points: node.points.map((point) => `${n(point.x)},${n(point.y)}`).join(' '),
      })}/>`
    case 'path':
      return `<path${serializeAttributes({ ...common, d: node.d })}/>`
    case 'text':
      return `<text${serializeAttributes({
        ...common,
        'font-family': node.fontFamily,
        'font-size': n(node.fontSize),
        'font-weight': n(node.fontWeight),
        'text-anchor': node.textAnchor,
      })}>${escapeMarkup(node.text)}</text>`
    default:
      return ''
  }
}

/** The `<marker>`s of every line, path and polygon with markers (docs/spec/svg-effects.md). */
export function serializeMarkerDefinitions(context: SvgSerializationContext): string {
  return context.reachable
    .flatMap((node) => {
      const markers = drawnMarkers(node)
      return (['start', 'end'] as const).flatMap((end) => {
        const id = context.markerIds.get(`${node.id}:${end}`)
        const kind = markers[end]
        return id && kind ? [markerMarkup(id, kind, markerColor(node))] : []
      })
    })
    .join('')
}

/** The `<clipPath>` of every clipping group (docs/spec/svg-effects.md, Clipping). */
export function serializeClipDefinitions(context: SvgSerializationContext): string {
  return context.reachable
    .map((node) => {
      const id = context.clipIds.get(node.id)
      const shape = id ? clipShapeOf(context.project, node) : null
      return shape
        ? `<clipPath id="${escapeMarkup(id!)}">${clipShapeMarkup(shape, transformToSvg(shape.transform))}</clipPath>`
        : ''
    })
    .join('')
}

/**
 * The `<mask>` of every masked group (docs/spec/svg-effects.md, Opacity masks), its mask
 * layer written in full by `render`. Content units stay userSpaceOnUse, the group's own
 * coordinates; the region is `maskRegion`.
 */
export function serializeMaskDefinitions(
  context: SvgSerializationContext,
  render: (id: string) => string,
): string {
  return context.reachable
    .map((node) => {
      const id = context.maskIds.get(node.id)
      const layer = id ? maskLayerOf(context.project, node) : null
      if (!layer || node.type !== 'group') return ''
      const attributes = serializeAttributes({
        id,
        'mask-type': node.mask === 'alpha' ? 'alpha' : undefined,
        ...maskRegion(context.project, layer),
      })
      return `<mask${attributes}>${render(layer.id)}</mask>`
    })
    .join('')
}

interface SerializeNodeOptions {
  className?: string
  includeTransform?: boolean
  children?: string
  embeddedContent?: string
  /** Emits `display="none"`; the static export keeps hidden layers this way. */
  hidden?: boolean
}

type Attributes = Record<string, string | number | undefined>

function classAttribute(node: SceneNode, options: SerializeNodeOptions): string | undefined {
  const names = [options.className, node.attrs?.class].filter(Boolean)
  return names.length > 0 ? names.join(' ') : undefined
}

/** Mapped attributes first, then the preserved ones, then the de-duplicated id. */
function mergeAttributes(
  node: SceneNode,
  context: SvgSerializationContext,
  mapped: Attributes,
  options: SerializeNodeOptions,
): string {
  const merged: Attributes = { ...mapped }
  for (const [name, value] of Object.entries(node.attrs ?? {})) {
    if (name === 'id' || name === 'class' || merged[name] !== undefined) continue
    if (value === UNSET && /^(fill|stroke|font-family)$/.test(name)) continue
    // a picture put in the web picture's place
    if (name === WEB_ADDRESS && merged.href) continue
    merged[name] = value
  }
  const id = context.elementIds.get(node.id)
  if (id !== undefined) merged.id = id
  if (options.hidden) merged.display = 'none'
  return serializeAttributes(merged)
}

/**
 * SVG text to write to a file, with each web picture's address as its `href`. Everything else
 * (previews, frames) keeps the address under its inert name: what is drawn requests nothing.
 */
export const withWebAddresses = (svg: string): string =>
  svg.replaceAll(` ${WEB_ADDRESS}="`, ' href="')

/** How many pictures of kept markup have only a web address. */
export const linkedInMarkup = (markup: string): number =>
  markup.split(` ${WEB_ADDRESS}="`).length - 1

/** How many pictures of the drawing have only a web address, which nothing here loads. */
export function linkedPictures(project: Project): number {
  return Object.values(project.nodes).reduce(
    (count, node) =>
      count +
      (node.type === 'foreign' ? linkedInMarkup(node.markup) : 0) +
      (node.type === 'image' && !node.href && node.attrs?.[WEB_ADDRESS] ? 1 : 0),
    linkedInMarkup(project.preserved?.defs ?? ''),
  )
}

function element(tag: string, attributes: string, inner: string): string {
  return inner === '' ? `<${tag}${attributes}/>` : `<${tag}${attributes}>${inner}</${tag}>`
}

/**
 * A pure translation moves into the element's own coordinates (`cx`, `x`, `x1`…)
 * unless something else lives in its local user space: a gradient or a kept
 * `url(…)` reference (clip, mask, filter) measured there, or a kept `<animateTransform>`
 * that acts on the transform attribute. A kept `<animate>` of `cx` or `y` needs the fold:
 * its values are the coordinates of a source element that had no transform of its own.
 */
function foldsTranslation(node: SceneNode): boolean {
  if (
    !isTranslationOnly(node.transform) ||
    /<animateTransform\b/.test(node.preservedChildren ?? '')
  )
    return false
  if (isGradient(node.fill) || (node.stroke && isGradient(node.stroke.paint))) return false
  return !Object.values(node.attrs ?? {}).some((value) => value.includes('url('))
}

const FOLDABLE_TYPES = new Set<SceneNode['type']>(['rect', 'ellipse', 'line', 'text', 'image'])
const UNMOVED: Transform = {
  x: 0,
  y: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  anchorX: 0,
  anchorY: 0,
}

/** A coordinate, left out when it is the default 0. */
function coordinate(value: number): string | undefined {
  const formatted = formatSvgNumber(value)
  return formatted === '0' ? undefined : formatted
}

export function serializeNodeElement(
  node: SceneNode,
  context: SvgSerializationContext,
  options: SerializeNodeOptions = {},
): string {
  const placed = options.includeTransform !== false
  // an outlined text layer is a path in the text's own coordinates: its move stays a transform
  const outline = node.type === 'text' ? context.outlines?.get(node.id) : undefined
  const { origin } = node
  const fold =
    placed &&
    !origin &&
    outline === undefined &&
    FOLDABLE_TYPES.has(node.type) &&
    foldsTranslation(node)
  // an animated layer's own transform is on the group around it
  const own = placed && !fold ? node.transform : UNMOVED
  const transform = transformToSvg(origin ? transformAtOrigin(own, origin) : own)
  const { x: offsetX, y: offsetY } = origin ?? (fold ? node.transform : UNMOVED)
  if (node.type === 'foreign') {
    const className = classAttribute(node, options)
    const filterId = context.filterIds.get(node.id)
    if (
      isIdentityTransform(node.transform) &&
      node.opacity === 1 &&
      !className &&
      !options.hidden &&
      !filterId &&
      !node.blend
    ) {
      return node.markup
    }
    return `<g${serializeAttributes({
      class: className,
      transform,
      opacity: node.opacity === 1 ? undefined : formatSvgNumber(node.opacity),
      filter: filterId ? `url(#${filterId})` : undefined,
      style: node.blend ? blendStyle(node, undefined) : undefined,
      display: options.hidden ? 'none' : undefined,
    })}>${node.markup}</g>`
  }

  // Radii are judged as written: a circle drawn on fractional pointer positions can
  // carry radii one rounding step apart, and is still a circle.
  const circle =
    node.type === 'ellipse' &&
    !context.ellipseRules &&
    formatSvgNumber(node.rx) === formatSvgNumber(node.ry)
  // a partial ellipse is a plain path with its arc data (docs/spec/svg-editor.md, Shape handles)
  const arc = isPartialEllipse(node)
  const tag =
    node.type === 'group'
      ? 'g'
      : node.type === 'polygon'
        ? node.closed
          ? 'polygon'
          : 'polyline'
        : arc
          ? 'path'
          : circle
            ? 'circle'
            : node.type
  // A name the importer would derive anyway (from the id or the element) is not written.
  const derivedName = context.elementIds.get(node.id) ?? fallbackLayerName(arc ? 'ellipse' : tag)
  const common: Attributes = {
    class: classAttribute(node, options),
    'data-name': node.name === derivedName ? undefined : node.name,
    transform,
    ...paintAttributes(node, context),
  }
  const preserved = node.preservedChildren ?? ''

  switch (node.type) {
    case 'group':
      return element(
        tag,
        mergeAttributes(node, context, common, options),
        `${preserved}${options.children ?? ''}`,
      )
    case 'rect':
      return element(
        tag,
        mergeAttributes(
          node,
          context,
          {
            ...common,
            x: coordinate(offsetX),
            y: coordinate(offsetY),
            width: formatSvgNumber(node.width),
            height: formatSvgNumber(node.height),
            ...rectRadiusAttributes(node),
          },
          options,
        ),
        preserved,
      )
    case 'ellipse':
      if (isPartialEllipse(node))
        return element(
          tag,
          mergeAttributes(
            node,
            context,
            { ...common, ...arcAttributes(node, { x: offsetX, y: offsetY }) },
            options,
          ),
          preserved,
        )
      return element(
        tag,
        mergeAttributes(
          node,
          context,
          {
            ...common,
            cx: coordinate(offsetX),
            cy: coordinate(offsetY),
            ...(circle
              ? { r: formatSvgNumber(node.rx) }
              : { rx: formatSvgNumber(node.rx), ry: formatSvgNumber(node.ry) }),
          },
          options,
        ),
        preserved,
      )
    case 'line':
      return element(
        tag,
        mergeAttributes(
          node,
          context,
          {
            ...common,
            x1: coordinate(offsetX),
            y1: coordinate(offsetY),
            x2: formatSvgNumber(offsetX + node.x2),
            y2: formatSvgNumber(offsetY + node.y2),
          },
          options,
        ),
        preserved,
      )
    case 'polygon': {
      const points = node.points
        .map((point) => `${formatSvgNumber(point.x)},${formatSvgNumber(point.y)}`)
        .join(' ')
      return element(tag, mergeAttributes(node, context, { ...common, points }, options), preserved)
    }
    case 'path':
      return element(
        tag,
        mergeAttributes(node, context, { ...common, d: drawnPath(node, node.d) }, options),
        `${preserved}${options.embeddedContent ?? ''}`,
      )
    case 'shape':
      return element(
        'path',
        mergeAttributes(
          node,
          context,
          { ...common, d: node.d, ...shapeMarkupAttributes(node) },
          options,
        ),
        preserved,
      )
    case 'text':
      if (outline !== undefined)
        return element(
          'path',
          mergeAttributes(node, context, { ...common, d: drawnPath(node, outline) }, options),
          preserved,
        )
      return element(
        tag,
        mergeAttributes(
          node,
          context,
          {
            ...common,
            x: coordinate(offsetX),
            y: coordinate(offsetY),
            'font-family':
              node.attrs?.['font-family'] === UNSET && node.fontFamily === INITIAL_FONT
                ? undefined
                : node.fontFamily,
            'font-size': formatSvgNumber(node.fontSize),
            'font-weight': formatSvgNumber(node.fontWeight),
            'text-anchor': node.textAnchor,
          },
          options,
        ),
        `${preserved}${escapeMarkup(node.text)}`,
      )
    case 'image':
      return element(
        tag,
        mergeAttributes(
          node,
          context,
          {
            ...common,
            href: node.href || (node.attrs?.[WEB_ADDRESS] ? undefined : ''),
            x: coordinate(offsetX),
            y: coordinate(offsetY),
            width: formatSvgNumber(node.width),
            height: formatSvgNumber(node.height),
          },
          options,
        ),
        preserved,
      )
  }
}

/** Marks the artboard background `<rect>`, which the importer reads back as the background. */
export const BACKGROUND_ATTRIBUTE = 'data-artboard-background'

/**
 * The artboard background as the drawing's first, full-size `<rect>`; nothing for None
 * (docs/spec/svg-editor.md, Artboard settings).
 */
export function backgroundRect(project: Pick<Project, 'width' | 'height' | 'background'>): string {
  if (!hasBackground(project.background)) return ''
  return `<rect${serializeAttributes({
    [BACKGROUND_ATTRIBUTE]: '',
    width: formatSvgNumber(project.width),
    height: formatSvgNumber(project.height),
    fill: project.background,
  })}/>`
}

/**
 * The root's size: the opened file's own width and height, scaled with the artboard
 * (docs/spec/svg-editor.md, Imported size); else, and for a frame to draw, the artboard's.
 */
export function rootSize(project: Project, kept?: Record<string, string>) {
  const n = formatSvgNumber
  const { width, height } = project
  const artboard = {
    width: n(width),
    height: n(height),
    viewBox: `0 0 ${n(width)} ${n(height)}`,
  }
  const [h0 = 0, w0 = 0, ...origin] = (kept?.viewBox ?? '').split(' ').map(Number).reverse()
  if (!(w0 > 0 && h0 > 0)) return artboard
  const same = n(w0) === artboard.width && n(h0) === artboard.height
  if (!origin.length)
    return same && kept?.width && kept.height
      ? { width: kept.width, height: kept.height, viewBox: undefined }
      : artboard
  const scaled = (value: string | undefined, by: number) =>
    same || value?.endsWith('%')
      ? value
      : value?.replace(/^\+?[\d.]+(e[-+]?\d+)?/i, (length) => n(Number(length) * by))
  return {
    width: scaled(kept?.width, width / w0),
    height: scaled(kept?.height, height / h0),
    viewBox: artboard.viewBox,
  }
}

/**
 * `metadata` is trusted markup written first inside the root (the GladOffice project model),
 * the info's Dublin Core right after it (@gladoffice/gladformat/metadata-dc). The artboard background is drawn below
 * the content unless `background` is false (a frame to draw, which has the artboard's size).
 */
export function serializeSvgRoot(
  project: Project,
  definitions: string,
  content: string,
  metadata = '',
  background = true,
): string {
  const preserved = project.preserved
  const attributes: Attributes = {
    xmlns: 'http://www.w3.org/2000/svg',
    ...rootSize(project, background ? preserved?.rootAttributes : undefined),
    'data-name': project.name,
  }
  for (const [name, value] of Object.entries(preserved?.rootAttributes ?? {})) {
    if (name in attributes) continue
    attributes[name] = value
  }
  const head = preserved?.head.join('') ?? ''
  const definitionMarkup = `${preserved?.defs ?? ''}${definitions}`
  const defs = definitionMarkup ? `<defs>${definitionMarkup}</defs>` : ''
  const ground = background ? backgroundRect(project) : ''
  const info = dublinCoreMarkup(project.info)
  return `<svg${serializeAttributes(attributes)}>${metadata}${info}${head}${defs}${ground}${content}</svg>`
}
