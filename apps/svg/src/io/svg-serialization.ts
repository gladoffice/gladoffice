import { isIdentityTransform } from '../model/geometry'
import type { Paint, Project, SceneNode, Transform } from '../model/types'

export function formatSvgNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)))
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function escapeText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function serializeAttributes(values: Record<string, string | number | undefined>): string {
  return Object.entries(values)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([name, value]) => ` ${name}="${escapeAttribute(String(value))}"`)
    .join('')
}

export function transformToSvg(transform: Transform): string {
  const { x, y, rotation, scaleX, scaleY, anchorX, anchorY } = transform
  const skewX = transform.skewX ?? 0
  return [
    `translate(${formatSvgNumber(x)} ${formatSvgNumber(y)})`,
    `rotate(${formatSvgNumber(rotation)} ${formatSvgNumber(anchorX)} ${formatSvgNumber(anchorY)})`,
    `translate(${formatSvgNumber(anchorX)} ${formatSvgNumber(anchorY)})`,
    `scale(${formatSvgNumber(scaleX)} ${formatSvgNumber(scaleY)})`,
    ...(skewX === 0 ? [] : [`skewX(${formatSvgNumber(skewX)})`]),
    `translate(${formatSvgNumber(-anchorX)} ${formatSvgNumber(-anchorY)})`,
  ].join(' ')
}

export interface SvgSerializationContext {
  project: Project
  gradientIds: Map<string, string>
  reachable: SceneNode[]
  /** Preserved `attrs.id` values, de-duplicated across the document. */
  elementIds: Map<string, string>
}

export interface ReachableOptions {
  /** The static export keeps hidden nodes and marks them `display="none"`. */
  includeHidden?: boolean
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
 * unmappable `fill="url(#radial)"` survives the round-trip. Editing the paint drops
 * the preserved value (see `SetNodePropsCommand`), and the canvas follows the same
 * rule so what is rendered and what is exported agree.
 */
export function keepsPreservedPaint(node: SceneNode, target: 'fill' | 'stroke'): boolean {
  const paint = target === 'fill' ? node.fill : node.stroke?.paint ?? { kind: 'none' as const }
  return paint.kind === 'none' && node.attrs?.[target] !== undefined
}

function paintAttributes(
  node: SceneNode,
  context: SvgSerializationContext,
): Record<string, string | number | undefined> {
  const result: Record<string, string | number | undefined> = {
    fill: keepsPreservedPaint(node, 'fill') ? undefined : paintValue(node.fill, node.id, 'fill', context),
    opacity: formatSvgNumber(node.opacity),
    stroke: keepsPreservedPaint(node, 'stroke')
      ? undefined
      : node.stroke ? paintValue(node.stroke.paint, node.id, 'stroke', context) : 'none',
  }
  if (node.stroke) {
    result['stroke-width'] = formatSvgNumber(node.stroke.width)
    result['stroke-linecap'] = node.stroke.cap
    result['stroke-linejoin'] = node.stroke.join
    result['stroke-dasharray'] = node.stroke.dash.length > 0
      ? node.stroke.dash.map(formatSvgNumber).join(' ')
      : undefined
    result['stroke-dashoffset'] = formatSvgNumber(node.stroke.dashOffset)
  }
  return result
}

/** Nodes reachable from the roots, in document order. */
export function collectReachableNodes(project: Project, options: ReachableOptions = {}): SceneNode[] {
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

export function createSvgSerializationContext(
  project: Project,
  options: ReachableOptions = {},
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

  const gradientIds = new Map<string, string>()
  let gradientIndex = 0
  const nextGradientId = () => {
    let candidate = ''
    do {
      gradientIndex += 1
      candidate = `gradient-${gradientIndex}`
    } while (usedIds.has(candidate))
    usedIds.add(candidate)
    return candidate
  }
  for (const node of reachable) {
    if (node.fill.kind === 'linear-gradient') {
      gradientIds.set(gradientKey(node.id, 'fill'), nextGradientId())
    }
    if (node.stroke?.paint.kind === 'linear-gradient') {
      gradientIds.set(gradientKey(node.id, 'stroke'), nextGradientId())
    }
  }
  return { project, gradientIds, reachable, elementIds }
}

function gradientDefinition(id: string, paint: Extract<Paint, { kind: 'linear-gradient' }>): string {
  const stops = paint.stops.map((stop) => (
    `<stop${serializeAttributes({
      offset: formatSvgNumber(stop.offset),
      'stop-color': stop.color,
      'stop-opacity': formatSvgNumber(stop.opacity),
    })}/>`
  )).join('')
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
    if (node.fill.kind === 'linear-gradient') {
      definitions.push(gradientDefinition(
        context.gradientIds.get(gradientKey(node.id, 'fill'))!,
        node.fill,
      ))
    }
    if (node.stroke?.paint.kind === 'linear-gradient') {
      definitions.push(gradientDefinition(
        context.gradientIds.get(gradientKey(node.id, 'stroke'))!,
        node.stroke.paint,
      ))
    }
  }
  return definitions.join('')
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
    merged[name] = value
  }
  const id = context.elementIds.get(node.id)
  if (id !== undefined) merged.id = id
  if (options.hidden) merged.display = 'none'
  return serializeAttributes(merged)
}

function element(tag: string, attributes: string, inner: string): string {
  return inner === '' ? `<${tag}${attributes}/>` : `<${tag}${attributes}>${inner}</${tag}>`
}

export function serializeNodeElement(
  node: SceneNode,
  context: SvgSerializationContext,
  options: SerializeNodeOptions = {},
): string {
  const transform = options.includeTransform === false ? undefined : transformToSvg(node.transform)
  if (node.type === 'foreign') {
    const className = classAttribute(node, options)
    if (isIdentityTransform(node.transform) && node.opacity === 1 && !className && !options.hidden) {
      return node.markup
    }
    return `<g${serializeAttributes({
      class: className,
      transform,
      opacity: formatSvgNumber(node.opacity),
      display: options.hidden ? 'none' : undefined,
    })}>${node.markup}</g>`
  }

  const common: Attributes = {
    class: classAttribute(node, options),
    'data-name': node.name,
    transform,
    ...paintAttributes(node, context),
  }
  const preserved = node.preservedChildren ?? ''

  switch (node.type) {
    case 'group':
      return element('g', mergeAttributes(node, context, common, options), `${preserved}${options.children ?? ''}`)
    case 'rect':
      return element('rect', mergeAttributes(node, context, {
        ...common,
        width: formatSvgNumber(node.width),
        height: formatSvgNumber(node.height),
        rx: formatSvgNumber(node.rx),
      }, options), preserved)
    case 'ellipse':
      return element('ellipse', mergeAttributes(node, context, {
        ...common,
        cx: '0',
        cy: '0',
        rx: formatSvgNumber(node.rx),
        ry: formatSvgNumber(node.ry),
      }, options), preserved)
    case 'line':
      return element('line', mergeAttributes(node, context, {
        ...common,
        x1: '0',
        y1: '0',
        x2: formatSvgNumber(node.x2),
        y2: formatSvgNumber(node.y2),
      }, options), preserved)
    case 'polygon': {
      const tag = node.closed ? 'polygon' : 'polyline'
      const points = node.points.map((point) => (
        `${formatSvgNumber(point.x)},${formatSvgNumber(point.y)}`
      )).join(' ')
      return element(tag, mergeAttributes(node, context, { ...common, points }, options), preserved)
    }
    case 'path':
      return element(
        'path',
        mergeAttributes(node, context, { ...common, d: node.d }, options),
        `${preserved}${options.embeddedContent ?? ''}`,
      )
    case 'text':
      return element('text', mergeAttributes(node, context, {
        ...common,
        x: '0',
        y: '0',
        'font-family': node.fontFamily,
        'font-size': formatSvgNumber(node.fontSize),
        'font-weight': formatSvgNumber(node.fontWeight),
        'text-anchor': node.textAnchor,
      }, options), `${preserved}${escapeText(node.text)}`)
    case 'image':
      return element('image', mergeAttributes(node, context, {
        ...common,
        href: node.href,
        width: formatSvgNumber(node.width),
        height: formatSvgNumber(node.height),
      }, options), preserved)
  }
}

export function serializeSvgRoot(project: Project, definitions: string, content: string): string {
  const preserved = project.preserved
  const attributes: Attributes = {
    xmlns: 'http://www.w3.org/2000/svg',
    width: formatSvgNumber(project.width),
    height: formatSvgNumber(project.height),
    viewBox: `0 0 ${formatSvgNumber(project.width)} ${formatSvgNumber(project.height)}`,
    'data-name': project.name,
  }
  for (const [name, value] of Object.entries(preserved?.rootAttributes ?? {})) {
    if (attributes[name] !== undefined) continue
    attributes[name] = value
  }
  const head = preserved?.head.join('') ?? ''
  const definitionMarkup = `${preserved?.defs ?? ''}${definitions}`
  const defs = definitionMarkup ? `<defs>${definitionMarkup}</defs>` : ''
  return `<svg${serializeAttributes(attributes)}>${head}${defs}${content}</svg>`
}
