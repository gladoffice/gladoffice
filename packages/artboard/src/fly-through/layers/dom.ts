// SPDX-License-Identifier: Apache-2.0
// The background layers in a live fly-through layer (docs/spec/fly-through.md, 12.3), DOM: the
// groups `svg.ts` wrote, each moved by its matrix on every draw, nothing laid out again. Each
// group remembers how its matrix follows t, so an exported website can put it on the scroll
// timeline (`fly-through/site/scroll-css.ts`).
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { IDENTITY, type Mat, type PlacedLayer } from './place'
import { layersMarkup, matrixAttr, StripIds } from './svg'

const SVG = 'http://www.w3.org/2000/svg'
let filled = 0

/** an SVG box filling its host, for some of a fly-through's layers */
export function layerBox(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg')
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice')
  svg.setAttribute('aria-hidden', 'true')
  svg.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;overflow:hidden;pointer-events:none'
  return svg
}

/** write each group of layers into its box (the pictures' symbols into the first) */
export function fillLayerBoxes(
  boxes: readonly SVGSVGElement[],
  groups: readonly (readonly PlacedLayer[])[],
  frame: { width: number; height: number },
): void {
  const ids = new StripIds(`gl${++filled}-`)
  boxes.forEach((svg, i) => {
    svg.setAttribute('viewBox', `0 0 ${frame.width} ${frame.height}`)
    const list = groups[i] ?? []
    const ident = list.map(() => IDENTITY)
    svg.innerHTML = trustedHtml(
      layersMarkup(list, ident, ids, frame.height, false) +
        layersMarkup(list, ident, ids, frame.height, true),
    )
  })
  boxes[0]?.insertAdjacentHTML('afterbegin', trustedHtml(`<defs>${ids.defs()}</defs>`))
}

/** the space engine's three groups: the backdrop, the other back layers, the front ones */
export const spaceGroups = (placed: readonly PlacedLayer[]) => [
  placed.filter((p) => p.depth === 0),
  placed.filter((p) => p.depth > 0 && !p.front),
  placed.filter((p) => p.front),
]

/** a matrix function computed once per t for every layer */
export function perT(
  placed: readonly PlacedLayer[],
  all: (t: number) => Mat[],
): (layer: PlacedLayer, t: number) => Mat {
  let memo: { t: number; mats: Mat[] } | null = null
  return (layer, t) => {
    if (memo?.t !== t) memo = { t, mats: all(t) }
    return memo.mats[placed.indexOf(layer)] ?? IDENTITY
  }
}

/** how a layer group's matrix follows t, by group (read by the scroll timeline) */
const followers = new WeakMap<Element, (t: number) => Mat>()
export const layerFollower = (group: Element) => followers.get(group)

/**
 * The layer groups under `root` bound to their placed layers: `draw(t)` writes each one's
 * matrix (`at`, the kind's, 12.2)
 */
export function bindLayers(
  root: ParentNode,
  placed: readonly PlacedLayer[],
  at: (layer: PlacedLayer, t: number) => Mat,
): { draw(t: number): void } {
  const byIndex = new Map(placed.map((p) => [p.index, p]))
  const groups = [...root.querySelectorAll<SVGGElement>('[data-back-layer]')].flatMap((el) => {
    const layer = byIndex.get(Number(el.dataset.backLayer))
    if (!layer) return []
    followers.set(el, (t) => at(layer, t))
    return [{ el, layer }]
  })
  return {
    draw(t) {
      for (const { el, layer } of groups) el.setAttribute('transform', matrixAttr(at(layer, t)))
    },
  }
}
