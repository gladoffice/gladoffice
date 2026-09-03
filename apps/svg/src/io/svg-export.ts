import { nodeWithOverrides } from '../engine/apply'
import { sampleProject } from '../engine/sample'
import type { Paint, Project, SceneNode, Transform } from '../model/types'

function number(value: number): string {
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

function transformToSvg(transform: Transform): string {
  const { x, y, rotation, scaleX, scaleY, anchorX, anchorY } = transform
  return [
    `translate(${number(x)} ${number(y)})`,
    `rotate(${number(rotation)} ${number(anchorX)} ${number(anchorY)})`,
    `translate(${number(anchorX)} ${number(anchorY)})`,
    `scale(${number(scaleX)} ${number(scaleY)})`,
    `translate(${number(-anchorX)} ${number(-anchorY)})`,
  ].join(' ')
}

function attributes(values: Record<string, string | number | undefined>): string {
  return Object.entries(values)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([name, value]) => ` ${name}="${escapeAttribute(String(value))}"`)
    .join('')
}

interface ExportContext {
  project: Project
  gradientIds: Map<string, string>
}

function gradientKey(nodeId: string, target: 'fill' | 'stroke'): string {
  return `${nodeId}:${target}`
}

function paintValue(paint: Paint, nodeId: string, target: 'fill' | 'stroke', context: ExportContext): string {
  if (paint.kind === 'none') return 'none'
  if (paint.kind === 'solid') return paint.color
  return `url(#${context.gradientIds.get(gradientKey(nodeId, target)) ?? ''})`
}

function paintAttributes(node: SceneNode, context: ExportContext): Record<string, string | number | undefined> {
  const result: Record<string, string | number | undefined> = {
    fill: paintValue(node.fill, node.id, 'fill', context),
    opacity: number(node.opacity),
    stroke: node.stroke ? paintValue(node.stroke.paint, node.id, 'stroke', context) : 'none',
  }
  if (node.stroke) {
    result['stroke-width'] = number(node.stroke.width)
    result['stroke-linecap'] = node.stroke.cap
    result['stroke-linejoin'] = node.stroke.join
    result['stroke-dasharray'] = node.stroke.dash.length > 0
      ? node.stroke.dash.map(number).join(' ')
      : undefined
    result['stroke-dashoffset'] = number(node.stroke.dashOffset)
  }
  return result
}

function nodeAttributes(node: SceneNode, context: ExportContext) {
  return {
    'data-name': node.name,
    transform: transformToSvg(node.transform),
    ...paintAttributes(node, context),
  }
}

function renderNode(id: string, context: ExportContext, ancestors: ReadonlySet<string>): string {
  const node = context.project.nodes[id]
  if (!node || !node.visible || ancestors.has(id)) return ''
  const nextAncestors = new Set(ancestors).add(id)

  if (node.type === 'group') {
    return `<g${attributes(nodeAttributes(node, context))}>${node.children.map((childId) => renderNode(childId, context, nextAncestors)).join('')}</g>`
  }

  const common = nodeAttributes(node, context)
  switch (node.type) {
    case 'rect':
      return `<rect${attributes({ ...common, width: number(node.width), height: number(node.height), rx: number(node.rx) })}/>`
    case 'ellipse':
      return `<ellipse${attributes({ ...common, cx: '0', cy: '0', rx: number(node.rx), ry: number(node.ry) })}/>`
    case 'line':
      return `<line${attributes({ ...common, x1: '0', y1: '0', x2: number(node.x2), y2: number(node.y2) })}/>`
    case 'polygon': {
      const tag = node.closed ? 'polygon' : 'polyline'
      const points = node.points.map((point) => `${number(point.x)},${number(point.y)}`).join(' ')
      return `<${tag}${attributes({ ...common, points })}/>`
    }
    case 'path':
      return `<path${attributes({ ...common, d: node.d })}/>`
    case 'text':
      return `<text${attributes({
        ...common,
        x: '0',
        y: '0',
        'font-family': node.fontFamily,
        'font-size': number(node.fontSize),
        'font-weight': number(node.fontWeight),
        'text-anchor': node.textAnchor,
      })}>${escapeText(node.text)}</text>`
    case 'image':
      return `<image${attributes({ ...common, href: node.href, width: number(node.width), height: number(node.height) })}/>`
  }
}

function gradientDefinition(id: string, paint: Extract<Paint, { kind: 'linear-gradient' }>): string {
  const stops = paint.stops.map((stop) => (
    `<stop${attributes({
      offset: number(stop.offset),
      'stop-color': stop.color,
      'stop-opacity': number(stop.opacity),
    })}/>`
  )).join('')
  return `<linearGradient${attributes({
    id,
    gradientUnits: 'userSpaceOnUse',
    x1: number(paint.from.x),
    y1: number(paint.from.y),
    x2: number(paint.to.x),
    y2: number(paint.to.y),
  })}>${stops}</linearGradient>`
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

export function exportStaticSvg(project: Project, timeMs?: number): string {
  const sampledProject = timeMs === undefined
    ? project
    : (() => {
        const overrides = sampleProject(project, timeMs)
        return {
          ...project,
          nodes: Object.fromEntries(Object.entries(project.nodes).map(([id, node]) => (
            [id, nodeWithOverrides(node, overrides.get(id))]
          ))),
        }
      })()
  const reachable = collectReachableNodes(sampledProject)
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

  const context: ExportContext = { project: sampledProject, gradientIds }
  const definitions: string[] = []
  for (const node of reachable) {
    if (node.fill.kind === 'linear-gradient') {
      definitions.push(gradientDefinition(gradientIds.get(gradientKey(node.id, 'fill'))!, node.fill))
    }
    if (node.stroke?.paint.kind === 'linear-gradient') {
      definitions.push(gradientDefinition(gradientIds.get(gradientKey(node.id, 'stroke'))!, node.stroke.paint))
    }
  }

  const defs = definitions.length > 0 ? `<defs>${definitions.join('')}</defs>` : ''
  const content = sampledProject.rootIds.map((id) => renderNode(id, context, new Set())).join('')
  return `<svg${attributes({
    xmlns: 'http://www.w3.org/2000/svg',
    width: number(project.width),
    height: number(project.height),
    viewBox: `0 0 ${number(project.width)} ${number(project.height)}`,
    'data-name': sampledProject.name,
  })}>${defs}${content}</svg>`
}
