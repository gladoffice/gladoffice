// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from packages/ui/src/shape-gallery.tsx so React-free code
// (packages/docs-core) can import it without the JSX gallery module.
import { isPillPreset, presetPath, presetPolygon } from '@gladoffice/pptx-render/preset-geometry'

const R = (v: number) => Math.round(v * 100) / 100

/**
 * CSS clip for rendering a filled prstGeom shape as a plain DOM box (docs
 * pages): polygon presets clip with size-independent percentages; path-channel
 * presets need the box size for an absolute path() clip. roundRect/ellipse
 * stay border-radius so CSS borders keep working. Returns undefined when the
 * geometry channels don't cover the preset (callers fall back to a plain box).
 */
export function shapeClipCss(
  prst: string,
  wPx?: number,
  hPx?: number,
): { clipPath?: string; borderRadius?: string } | undefined {
  if (prst === 'rect') return undefined
  if (prst === 'roundRect') return { borderRadius: '12%' }
  if (prst === 'ellipse') return { borderRadius: '50%' }
  if (isPillPreset(prst)) return { borderRadius: '9999px' }
  const poly = presetPolygon(prst, 100, 100)
  if (poly) {
    const pts: string[] = []
    for (let i = 0; i < poly.length; i += 2) pts.push(`${R(poly[i]!)}% ${R(poly[i + 1]!)}%`)
    return { clipPath: `polygon(${pts.join(', ')})` }
  }
  const w = wPx ?? 100
  const h = hPx ?? 100
  const path = presetPath(prst, w, h)
  if (path) {
    const d = path.fillPath ?? path.path
    if (d) return { clipPath: `path('${d}')` }
  }
  return undefined
}
