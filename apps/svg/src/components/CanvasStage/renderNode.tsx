import type { ReactElement } from 'react'
import { nodeWithOverrides } from '../../engine/apply'
import type { Overrides } from '../../engine/sample'
import type { Paint, Project, SceneNode, Stroke, Transform } from '../../model/types'
import { keepsPreservedPaint } from '../../io/svg-serialization'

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
    // A paint the importer could not map stays in `attrs`; the canvas lets it show
    // through exactly like the exporter does.
    ...(keepsPreservedPaint(node, 'fill') ? {} : { fill: paintValue(node.fill, node.id, 'fill') }),
    opacity: node.opacity,
    ...(keepsPreservedPaint(node, 'stroke') ? {} : strokeProps(node.stroke, node.id)),
  }
}

/**
 * SVG and XML attributes React only accepts in its camelCase spelling; every
 * other name (`data-*`, `inkscape:*`, …) is passed through verbatim. The list
 * mirrors the hyphenated entries of React's `possibleStandardNames`.
 */
const CAMEL_CASE_ATTRIBUTES = new Set(`accent-height alignment-baseline arabic-form baseline-shift
cap-height clip-path clip-rule color-interpolation color-interpolation-filters color-profile
color-rendering dominant-baseline enable-background fill-opacity fill-rule flood-opacity flood-color
font-family font-size font-size-adjust font-stretch font-style font-variant font-weight glyph-name
glyph-orientation-horizontal glyph-orientation-vertical horiz-adv-x horiz-origin-x image-rendering
letter-spacing lighting-color marker-end marker-mid marker-start overline-position overline-thickness
paint-order panose-1 pointer-events rendering-intent shape-rendering stop-color stop-opacity
strikethrough-position strikethrough-thickness stroke-dasharray stroke-dashoffset stroke-linecap
stroke-linejoin stroke-miterlimit stroke-width stroke-opacity text-anchor text-decoration
text-rendering underline-position underline-thickness unicode-bidi unicode-range units-per-em
v-alphabetic vector-effect vert-adv-y vert-origin-x vert-origin-y v-hanging v-ideographic
v-mathematical word-spacing writing-mode x-height xlink:actuate xlink:arcrole xlink:href xlink:role
xlink:show xlink:title xlink:type xml:base xml:lang xml:space xmlns:xlink`.split(/\s+/))

function reactPropName(name: string): string {
  if (name === 'class') return 'className'
  if (!CAMEL_CASE_ATTRIBUTES.has(name)) return name
  return name.replace(/[-:](.)/g, (_, character: string) => character.toUpperCase())
}

/**
 * Preserved attributes render as written — `clip-path`, `filter`, `mask` and the
 * original `id` resolve against the injected `preserved.defs`. Every caller spreads
 * them first and the mapped props last, so the mapped value always wins, exactly as
 * in the exporter.
 */
function preservedProps(node: SceneNode): Record<string, string> {
  const props: Record<string, string> = {}
  for (const [name, value] of Object.entries(node.attrs ?? {})) {
    if (name === 'style') continue
    props[reactPropName(name)] = value
  }
  return props
}

function renderGeometry(node: Exclude<SceneNode, { type: 'group' | 'foreign' }>): ReactElement {
  const common = { ...preservedProps(node), ...nodeProps(node) }
  switch (node.type) {
    case 'rect':
      return <rect {...common} width={node.width} height={node.height} rx={node.rx} />
    case 'ellipse':
      return <ellipse {...common} cx={0} cy={0} rx={node.rx} ry={node.ry} />
    case 'line':
      return <line {...common} x1={0} y1={0} x2={node.x2} y2={node.y2} />
    case 'polygon': {
      const Element = node.closed ? 'polygon' : 'polyline'
      return (
        <Element
          {...common}
          points={node.points.map((point) => `${number(point.x)},${number(point.y)}`).join(' ')}
        />
      )
    }
    case 'path':
      return <path {...common} d={node.d} />
    case 'text':
      return (
        <text
          {...common}
          x={0}
          y={0}
          fontFamily={node.fontFamily}
          fontSize={node.fontSize}
          fontWeight={node.fontWeight}
          textAnchor={node.textAnchor}
        >
          {node.text}
        </text>
      )
    case 'image':
      return <image {...common} href={node.href} width={node.width} height={node.height} />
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
      <g key={node.id} {...preservedProps(node)} {...shared} opacity={node.opacity}>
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
  const preservedDefs = project.preserved?.defs
  return (
    <>
      {preservedDefs ? <defs dangerouslySetInnerHTML={{ __html: preservedDefs }} /> : null}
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
    </>
  )
}
