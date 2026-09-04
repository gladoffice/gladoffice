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

function paintAttributes(
  node: SceneNode,
  context: SvgSerializationContext,
): Record<string, string | number | undefined> {
  const result: Record<string, string | number | undefined> = {
    fill: paintValue(node.fill, node.id, 'fill', context),
    opacity: formatSvgNumber(node.opacity),
    stroke: node.stroke ? paintValue(node.stroke.paint, node.id, 'stroke', context) : 'none',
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

function collectReachableNodes(project: Project): SceneNode[] {
  const result: SceneNode[] = []
  const visited = new Set<string>()
  const visit = (id: string) => {
    if (visited.has(id)) return
    visited.add(id)
    const node = project.nodes[id]
    if (!node || !node.visible) return
    result.push(node)
    if (node.type === 'group') node.children.forEach(visit)
  }
  project.rootIds.forEach(visit)
  return result
}

export function createSvgSerializationContext(project: Project): SvgSerializationContext {
  const reachable = collectReachableNodes(project)
  const gradientIds = new Map<string, string>()
  let gradientIndex = 0
  for (const node of reachable) {
    if (node.fill.kind === 'linear-gradient') {
      gradientIndex += 1
      gradientIds.set(gradientKey(node.id, 'fill'), `gradient-${gradientIndex}`)
    }
    if (node.stroke?.paint.kind === 'linear-gradient') {
      gradientIndex += 1
      gradientIds.set(gradientKey(node.id, 'stroke'), `gradient-${gradientIndex}`)
    }
  }
  return { project, gradientIds, reachable }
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
}

export function serializeNodeElement(
  node: SceneNode,
  context: SvgSerializationContext,
  options: SerializeNodeOptions = {},
): string {
  const common = {
    class: options.className,
    'data-name': node.name,
    transform: options.includeTransform === false ? undefined : transformToSvg(node.transform),
    ...paintAttributes(node, context),
  }

  if (node.type === 'group') {
    return `<g${serializeAttributes(common)}>${options.children ?? ''}</g>`
  }

  switch (node.type) {
    case 'rect':
      return `<rect${serializeAttributes({
        ...common,
        width: formatSvgNumber(node.width),
        height: formatSvgNumber(node.height),
        rx: formatSvgNumber(node.rx),
      })}/>`
    case 'ellipse':
      return `<ellipse${serializeAttributes({
        ...common,
        cx: '0',
        cy: '0',
        rx: formatSvgNumber(node.rx),
        ry: formatSvgNumber(node.ry),
      })}/>`
    case 'line':
      return `<line${serializeAttributes({
        ...common,
        x1: '0',
        y1: '0',
        x2: formatSvgNumber(node.x2),
        y2: formatSvgNumber(node.y2),
      })}/>`
    case 'polygon': {
      const tag = node.closed ? 'polygon' : 'polyline'
      const points = node.points.map((point) => (
        `${formatSvgNumber(point.x)},${formatSvgNumber(point.y)}`
      )).join(' ')
      return `<${tag}${serializeAttributes({ ...common, points })}/>`
    }
    case 'path': {
      const content = options.embeddedContent ?? ''
      const opening = `<path${serializeAttributes({ ...common, d: node.d })}`
      return content ? `${opening}>${content}</path>` : `${opening}/>`
    }
    case 'text':
      return `<text${serializeAttributes({
        ...common,
        x: '0',
        y: '0',
        'font-family': node.fontFamily,
        'font-size': formatSvgNumber(node.fontSize),
        'font-weight': formatSvgNumber(node.fontWeight),
        'text-anchor': node.textAnchor,
      })}>${escapeText(node.text)}</text>`
    case 'foreign': {
      if (isIdentityTransform(node.transform) && node.opacity === 1 && !options.className) {
        return node.markup
      }
      return `<g${serializeAttributes({
        class: options.className,
        transform: options.includeTransform === false ? undefined : transformToSvg(node.transform),
        opacity: formatSvgNumber(node.opacity),
      })}>${node.markup}</g>`
    }
    case 'image':
      return `<image${serializeAttributes({
        ...common,
        href: node.href,
        width: formatSvgNumber(node.width),
        height: formatSvgNumber(node.height),
      })}/>`
  }
}

export function serializeSvgRoot(project: Project, definitions: string, content: string): string {
  const defs = definitions ? `<defs>${definitions}</defs>` : ''
  return `<svg${serializeAttributes({
    xmlns: 'http://www.w3.org/2000/svg',
    width: formatSvgNumber(project.width),
    height: formatSvgNumber(project.height),
    viewBox: `0 0 ${formatSvgNumber(project.width)} ${formatSvgNumber(project.height)}`,
    'data-name': project.name,
  })}>${defs}${content}</svg>`
}
