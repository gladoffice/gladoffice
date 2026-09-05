import type { SvgRect } from '../model/types'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/**
 * Measures preserved markup in an off-screen `<svg>`. `src/io` stays pure, so the
 * importer and the foreign-node inspector inject this. Returns null wherever
 * layout is unavailable (jsdom has no `getBBox`).
 */
export function measureMarkupBBox(markup: string): SvgRect | null {
  if (typeof document === 'undefined') return null
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg')
  try {
    svg.setAttribute('xmlns', SVG_NAMESPACE)
    svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden')
    const group = document.createElementNS(SVG_NAMESPACE, 'g')
    svg.appendChild(group)
    document.body.appendChild(svg)
    group.innerHTML = markup
    if (typeof group.getBBox !== 'function') return null
    const box = group.getBBox()
    return { x: box.x, y: box.y, width: box.width, height: box.height }
  } catch {
    return null
  } finally {
    svg.remove()
  }
}
