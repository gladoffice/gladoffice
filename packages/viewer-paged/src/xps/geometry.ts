// SPDX-License-Identifier: Apache-2.0
/**
 * XPS geometry and transforms as SVG (docs/spec/viewers.md, Fixed-page documents): the
 * abbreviated geometry syntax is SVG's path syntax with a leading fill rule (`F0` even-odd,
 * `F1` non-zero); a `PathGeometry`'s figures become the same path data.
 */

export const numbers = (value: string | null | undefined): number[] =>
  (value ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter(Number.isFinite)

/** `m11,m12,m21,m22,offsetX,offsetY` as an SVG transform, or null for the identity or junk */
export function matrix(value: string | null | undefined): string | null {
  const m = numbers(value)
  if (m.length !== 6) return null
  if (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0) return null
  return `matrix(${m.join(' ')})`
}

export interface Geometry {
  d: string
  fillRule: 'evenodd' | 'nonzero'
  transform?: string
}

/** path data with only the characters SVG path data uses */
const SAFE = /[^MmLlHhVvCcQqSsAaZz0-9eE.,+\-\s]/g

/** the abbreviated syntax (`F1 M 0,0 L 10,0 …`) as path data and its fill rule */
export function abbreviated(value: string): Geometry {
  const rule = /^\s*F\s*([01])/.exec(value)
  const d = (rule ? value.slice(rule[0].length) : value).replace(SAFE, ' ').trim()
  return { d, fillRule: rule?.[1] === '1' ? 'nonzero' : 'evenodd' }
}

const point = (value: string | null) => numbers(value).slice(0, 2).join(',')

/** a `PathGeometry` element (its `Figures` attribute or its `PathFigure` children) */
export function pathGeometry(element: Element, transform: string | null): Geometry {
  const rule = element.getAttribute('FillRule') === 'NonZero' ? 'nonzero' : 'evenodd'
  let d = ''
  const figures = element.getAttribute('Figures')
  if (figures) d = abbreviated(figures).d
  for (const figure of Array.from(element.children)) {
    if (figure.localName !== 'PathFigure') continue
    d += ` M ${point(figure.getAttribute('StartPoint'))}`
    for (const segment of Array.from(figure.children)) {
      const pts = numbers(segment.getAttribute('Points'))
      const pairs = (n: number) =>
        Array.from(
          { length: Math.floor(pts.length / 2) },
          (_, i) => `${pts[2 * i]},${pts[2 * i + 1]}`,
        )
          .reduce<string[][]>((out, p, i) => {
            if (i % n === 0) out.push([])
            out[out.length - 1]!.push(p)
            return out
          }, [])
          .filter((group) => group.length === n)
          .map((group) => group.join(' '))
      switch (segment.localName) {
        case 'PolyLineSegment':
          d += pairs(1)
            .map((p) => ` L ${p}`)
            .join('')
          break
        case 'PolyBezierSegment':
          d += pairs(3)
            .map((p) => ` C ${p}`)
            .join('')
          break
        case 'PolyQuadraticBezierSegment':
          d += pairs(2)
            .map((p) => ` Q ${p}`)
            .join('')
          break
        case 'ArcSegment': {
          const [rx = 0, ry = 0] = numbers(segment.getAttribute('Size'))
          const angle = Number(segment.getAttribute('RotationAngle')) || 0
          const large = segment.getAttribute('IsLargeArc') === 'true' ? 1 : 0
          const sweep = segment.getAttribute('SweepDirection') === 'Clockwise' ? 1 : 0
          d += ` A ${rx},${ry} ${angle} ${large} ${sweep} ${point(segment.getAttribute('Point'))}`
          break
        }
      }
    }
    if (figure.getAttribute('IsClosed') === 'true') d += ' Z'
  }
  return { d: d.trim(), fillRule: rule, ...(transform ? { transform } : {}) }
}
