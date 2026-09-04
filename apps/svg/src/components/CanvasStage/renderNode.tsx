import type { ReactElement } from 'react'
import { nodeWithOverrides } from '../../engine/apply'
import type { Overrides } from '../../engine/sample'
import type { Paint, Project, SceneNode, Stroke, Transform } from '../../model/types'

function number(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)))
}

export function transformToSvg(transform: Transform): string {
  const { x, y, rotation, scaleX, scaleY, anchorX, anchorY } = transform
  const skewX = transform.skewX ?? 0
  return [
    `translate(${number(x)} ${number(y)})`,
    `rotate(${number(rotation)} ${number(anchorX)} ${number(anchorY)})`,
    `translate(${number(anchorX)} ${number(anchorY)})`,
    `scale(${number(scaleX)} ${number(scaleY)})`,
    ...(skewX === 0 ? [] : [`skewX(${number(skewX)})`]),
    `translate(${number(-anchorX)} ${number(-anchorY)})`,
  ].join(' ')
}

function gradientId(nodeId: string, target: 'fill' | 'stroke'): string {
  return `paint-${target}-${nodeId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

function paintValue(paint: Paint, nodeId: string, target: 'fill' | 'stroke'): string {
  if (paint.kind === 'none') return 'none'
  if (paint.kind === 'solid') return paint.color
  return `url(#${gradientId(nodeId, target)})`
}

function strokeProps(stroke: Stroke | null, nodeId: string) {
  if (!stroke) return { stroke: 'none' }
  return {
    stroke: paintValue(stroke.paint, nodeId, 'stroke'),
    strokeWidth: stroke.width,
    strokeLinecap: stroke.cap,
    strokeLinejoin: stroke.join,
    strokeDasharray: stroke.dash.length > 0 ? stroke.dash.join(' ') : undefined,
    strokeDashoffset: stroke.dashOffset,
  }
}

function nodeProps(node: SceneNode) {
  return {
    fill: paintValue(node.fill, node.id, 'fill'),
    opacity: node.opacity,
    ...strokeProps(node.stroke, node.id),
  }
}

function renderGeometry(node: Exclude<SceneNode, { type: 'group' | 'foreign' }>): ReactElement {
  const common = nodeProps(node)
  switch (node.type) {
    case 'rect':
      return <rect width={node.width} height={node.height} rx={node.rx} {...common} />
    case 'ellipse':
      return <ellipse cx={0} cy={0} rx={node.rx} ry={node.ry} {...common} />
    case 'line':
      return <line x1={0} y1={0} x2={node.x2} y2={node.y2} {...common} />
    case 'polygon': {
      const Element = node.closed ? 'polygon' : 'polyline'
      return (
        <Element
          points={node.points.map((point) => `${number(point.x)},${number(point.y)}`).join(' ')}
          {...common}
        />
      )
    }
    case 'path':
      return <path d={node.d} {...common} />
    case 'text':
      return (
        <text
          x={0}
          y={0}
          fontFamily={node.fontFamily}
          fontSize={node.fontSize}
          fontWeight={node.fontWeight}
          textAnchor={node.textAnchor}
          {...common}
        >
          {node.text}
        </text>
      )
    case 'image':
      return <image href={node.href} width={node.width} height={node.height} {...common} />
  }
}

export function renderNode(
  project: Project,
  id: string,
  overrides: ReadonlyMap<string, Overrides> = new Map(),
  ancestors: ReadonlySet<string> = new Set(),
): ReactElement | null {
  const baseNode = project.nodes[id]
  if (!baseNode || !baseNode.visible || ancestors.has(id)) return null
  const node = nodeWithOverrides(baseNode, overrides.get(id))
  const nextAncestors = new Set(ancestors).add(id)
  const shared = {
    'data-node-id': node.id,
    'data-node-type': node.type,
    transform: transformToSvg(node.transform),
    style: { pointerEvents: node.locked ? 'none' : undefined },
  } as const

  if (node.type === 'group') {
    return (
      <g key={node.id} {...shared} opacity={node.opacity}>
        {node.children.map((childId) => renderNode(project, childId, overrides, nextAncestors))}
      </g>
    )
  }

  if (node.type === 'foreign') {
    return (
      <g
        key={node.id}
        {...shared}
        opacity={node.opacity}
        dangerouslySetInnerHTML={{ __html: node.markup }}
      />
    )
  }

  return (
    <g key={node.id} {...shared}>
      {renderGeometry(node)}
    </g>
  )
}

function Gradient({ paint, id }: { paint: Extract<Paint, { kind: 'linear-gradient' }>; id: string }) {
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={paint.from.x}
      y1={paint.from.y}
      x2={paint.to.x}
      y2={paint.to.y}
    >
      {paint.stops.map((stop, index) => (
        <stop
          key={`${stop.offset}-${index}`}
          offset={stop.offset}
          stopColor={stop.color}
          stopOpacity={stop.opacity}
        />
      ))}
    </linearGradient>
  )
}

export function SceneDefs({ project }: { project: Project }) {
  return (
    <defs>
      {Object.values(project.nodes).flatMap((node) => {
        const gradients: ReactElement[] = []
        if (node.fill.kind === 'linear-gradient') {
          gradients.push(
            <Gradient
              key={gradientId(node.id, 'fill')}
              id={gradientId(node.id, 'fill')}
              paint={node.fill}
            />,
          )
        }
        if (node.stroke?.paint.kind === 'linear-gradient') {
          gradients.push(
            <Gradient
              key={gradientId(node.id, 'stroke')}
              id={gradientId(node.id, 'stroke')}
              paint={node.stroke.paint}
            />,
          )
        }
        return gradients
      })}
    </defs>
  )
}
