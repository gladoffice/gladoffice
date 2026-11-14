// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { isUnsafeAttribute } from '../io/svg-preserve'
import type { SvgRect } from '../model/types'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
/** References the mount may keep: same-document fragments and inline data. */
const LOCAL_REFERENCE = /^(#|data:)/i

/**
 * The source document mounted for measuring, kept between calls so one import
 * mounts it once. A single slot is enough (imports run one document at a time) and,
 * unlike a map keyed by document, it cannot leave hidden hosts in `document.body`.
 */
let mounted: { source: Document; host: SVGSVGElement; root: Element } | null = null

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
 * Makes a clone safe to mount in the live page: no scripts, no event handlers and no
 * remote references (a bounding box never depends on fetched bytes — `<image>` is
 * sized by its own attributes). Scripts are replaced by an empty `<g>` rather than
 * removed so that child indices keep matching the source document.
 */
function neutralizeForMount(element: Element): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.localName.toLowerCase()
    const remote =
      (name === 'href' || name === 'src') && !LOCAL_REFERENCE.test(attribute.value.trim())
    if (remote || isUnsafeAttribute(attribute.name, attribute.value)) {
      element.removeAttributeNode(attribute)
    }
  }
  for (const child of Array.from(element.children)) {
    if (child.localName === 'script') {
      child.replaceWith(child.ownerDocument.createElementNS(SVG_NAMESPACE, 'g'))
      continue
    }
    neutralizeForMount(child)
  }
}

/**
 * Mounts a sanitised copy of the source document once and returns the live copy of
 * its root element. The clone keeps the source document intact for the verbatim
 * serialisation the importer needs, and it carries no scripts, event handlers or
 * remote references — mounting runs in the real page, where those would fire.
 */
function mountedRootFor(source: Document): Element | null {
  if (mounted?.source === source && mounted.root.isConnected) return mounted.root
  releaseMarkupMeasurements()
  const host = createHost()
  const clone = source.documentElement.cloneNode(true) as Element
  neutralizeForMount(clone)
  host.innerHTML = trustedHtml(clone.outerHTML)
  const root = host.firstElementChild
  if (!root) {
    host.remove()
    return null
  }
  mounted = { source, host, root }
  return root
}

/** Drops the mounted source document; call it once an import is finished. */
export function releaseMarkupMeasurements(): void {
  mounted?.host.remove()
  mounted = null
}

function measureInDocument(element: Element): SvgRect | null {
  const root = mountedRootFor(element.ownerDocument)
  if (!root) return null
  const live = elementAtPath(root, indexPath(element))
  return live ? boxOf(live) : null
}

function measureStandalone(markup: string): SvgRect | null {
  const host = createHost()
  try {
    const group = document.createElementNS(SVG_NAMESPACE, 'g')
    host.appendChild(group)
    group.innerHTML = trustedHtml(markup)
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
