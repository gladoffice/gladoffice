// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { canvasMarkup, neutralizeForMount } from '../io/svg-preserve'
import type { SvgRect } from '../model/types'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/**
 * The source documents mounted for measuring, each kept between calls so its import mounts
 * it once: two files opened together are imported in turns. Each import releases its own.
 */
const mounted = new Map<Document, { host: SVGSVGElement; root: Element }>()

function createHost(): SVGSVGElement {
  const host = document.createElementNS(SVG_NAMESPACE, 'svg')
  host.setAttribute('xmlns', SVG_NAMESPACE)
  host.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden')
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

/** Child indices from the document root down to `element`. */
function indexPath(element: Element): number[] {
  const path: number[] = []
  for (let current = element; current.parentElement; current = current.parentElement) {
    path.unshift(Array.prototype.indexOf.call(current.parentElement.children, current))
  }
  return path
}

function elementAtPath(root: Element, path: number[]): Element | null {
  let current: Element = root
  for (const index of path) {
    const next = current.children[index]
    if (!next) return null
    current = next
  }
  return current
}

/**
 * Mounts a sanitised copy of the source document once and returns the live copy of
 * its root element. The clone keeps the source document intact for the verbatim
 * serialisation the importer needs, and it carries only what the import allowlist
 * keeps (`neutralizeForMount`): no scripts, event handlers, frames or remote
 * references — mounting runs in the real page, where those would fire — and no
 * `<metadata>` or other namespace's element, which measuring does not need.
 */
function mountedRootFor(source: Document): Element | null {
  const kept = mounted.get(source)
  if (kept?.root.isConnected) return kept.root
  releaseMarkupMeasurements(source)
  const host = createHost()
  const clone = source.documentElement.cloneNode(true) as Element
  neutralizeForMount(clone)
  host.innerHTML = trustedHtml(clone.outerHTML)
  const root = host.firstElementChild
  if (!root) {
    host.remove()
    return null
  }
  // an import in slices measures over many frames, always the drawing at time 0; SMIL is left out
  // of the copy, as browsers ignore a pause before its clock starts (jsdom has no getAnimations)
  for (const animation of host.getAnimations?.({ subtree: true }) ?? []) animation.pause()
  mounted.set(source, { host, root })
  return root
}

/** Drops a mounted source document; call it once its import is finished or stopped. */
export function releaseMarkupMeasurements(source: Document): void {
  mounted.get(source)?.host.remove()
  mounted.delete(source)
}

function measureInDocument(element: Element): SvgRect | null {
  const root = mountedRootFor(element.ownerDocument)
  if (!root) return null
  const live = elementAtPath(root, indexPath(element))
  return live ? boxOf(live) : null
}

function measureStandalone(markup: string): SvgRect | null {
  // built detached and neutralised like the whole document, then attached
  const group = document.createElementNS(SVG_NAMESPACE, 'g')
  group.innerHTML = trustedHtml(canvasMarkup(markup))
  neutralizeForMount(group)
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
