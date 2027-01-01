// SPDX-License-Identifier: Apache-2.0
// The own colours of a new chart's series and slices (docs/spec/agent-editors.md, Chart colours).
import type { NewChart } from '../types'

const solid = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`

/** What stands between c:tx and c:cat of a series: its own colour, or each slice's. */
export function seriesFillXml(kind: NewChart['kind'], ser: NewChart['series'][number]): string {
  const points = (ser.pointColors ?? [])
    .map((hex, i) =>
      hex
        ? `<c:dPt><c:idx val="${i}"/><c:bubble3D val="0"/><c:spPr>${solid(hex)}</c:spPr></c:dPt>`
        : '',
    )
    .join('')
  if (!ser.color) return points
  if (kind !== 'line' && kind !== 'radar') return `<c:spPr>${solid(ser.color)}</c:spPr>${points}`
  // Word gives the points the theme's colour unless they say their own
  return (
    `<c:spPr><a:ln w="28575" cap="rnd">${solid(ser.color)}<a:round/></a:ln></c:spPr>` +
    `<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr>${solid(ser.color)}</c:spPr></c:marker>` +
    points
  )
}
