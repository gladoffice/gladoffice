// SPDX-License-Identifier: Apache-2.0
import { drawnElement, drawnMarkup, SVG_NAMESPACE } from '../io/svg-preserve'
import type { SvgRect } from '../model/types'

/**
 * The source documents mounted for measuring, each kept between calls so its import mounts
 * it once: two files opened together are imported in turns. Each import releases its own.
 */
const mounted = new Map<Document, { host: SVGSVGElement; copies: WeakMap<Element, Element> }>()

function createHost(): SVGSVGElement {
  const host = document.createElementNS(SVG_NAMESPACE, 'svg')
  host.setAttribute('xmlns', SVG_NAMESPACE)
  // without the interface's space between scripts, as on the canvas
  host.setAttribute(
    'style',
    'position:absolute;width:0;height:0;overflow:hidden;text-autospace:no-autospace',
  )
  document.body.appendChild(host)
  return host
}

function rectFrom(box: { x: number; y: number; width: number; height: number }): SvgRect {
  return { x: box.x, y: box.y, width: box.width, height: box.height }
}

function boxOf(element: Element): SvgRect | null {
  const graphics = element as SVGGraphicsElement
  if (typeof graphics.getBBox !== 'function') return null
  return rectFrom(graphics.getBBox())
}

/**
 * Mounts a copy of the source document once, which leaves the source as it is for the
 * verbatim serialisation the importer needs, and returns where each element's copy is. The
 * copy carries only what the import allowlist keeps (`drawnElement`), as it is in the real
 * page.
 */
function mountedCopiesOf(source: Document): WeakMap<Element, Element> {
  const kept = mounted.get(source)
  if (kept?.host.isConnected) return kept.copies
  releaseMarkupMeasurements(source)
  const host = createHost()
  const copies = new WeakMap<Element, Element>()
  host.append(drawnElement(source.documentElement, copies))
  // an import in slices measures over many frames, always the drawing at time 0; SMIL is left out
  // of the copy, as browsers ignore a pause before its clock starts (jsdom has no getAnimations)
  for (const animation of host.getAnimations?.({ subtree: true }) ?? []) animation.pause()
  mounted.set(source, { host, copies })
  return copies
}

/** Drops a mounted source document; call it once its import is finished or stopped. */
export function releaseMarkupMeasurements(source: Document): void {
  mounted.get(source)?.host.remove()
  mounted.delete(source)
}

function measureInDocument(element: Element): SvgRect | null {
  const live = mountedCopiesOf(element.ownerDocument).get(element)
  return live ? boxOf(live) : null
}

function measureStandalone(markup: string): SvgRect | null {
  const group = document.createElementNS(SVG_NAMESPACE, 'g')
  group.append(...drawnMarkup(markup, new WeakMap()))
  const host = createHost()
  try {
    host.appendChild(group)
    return boxOf(group)
  } finally {
    host.remove()
  }
}

/**
 * Measures preserved markup in an off-screen `<svg>`. `src/io` stays pure, so the
 * importer and the foreign-node inspector inject this. With the source `element` the
 * whole document is mounted, so `url(#…)` and `<use>` references resolve; without it
 * (the markup editor) the fragment is measured on its own and references to the rest
 * of the document cannot resolve. Returns null wherever layout is unavailable
 * (jsdom has no `getBBox`).
 */
export function measureMarkupBBox(markup: string, element?: Element): SvgRect | null {
  if (typeof document === 'undefined') return null
  try {
    const measured = element ? measureInDocument(element) : null
    return measured ?? measureStandalone(markup)
  } catch {
    return null
  }
}
