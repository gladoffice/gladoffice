// SPDX-License-Identifier: Apache-2.0
/**
 * Preservation helpers for the SVG importer: everything the editor cannot model
 * is kept as verbatim markup (spec §6.2) so an import/export cycle is lossless.
 *
 * Markup that ends up on the canvas — foreign nodes and `preserved.defs` — is
 * rendered through `dangerouslySetInnerHTML`, so it is sanitised here first.
 * `preserved.head` is never rendered and keeps `<script>` untouched.
 */

import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { createForeign } from '../model/factories'
import type { ForeignNode, SvgRect } from '../model/types'

export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/'

/** Elements that define reusable content and belong in `<defs>`. */
const DEFINITION_ELEMENTS = new Set([
  'defs',
  'clipPath',
  'mask',
  'filter',
  'linearGradient',
  'radialGradient',
  'pattern',
  'marker',
  'symbol',
])

/** Root children that carry no rendering and are kept verbatim. */
const HEAD_ELEMENTS = new Set(['title', 'desc', 'metadata', 'script'])

/** Children of a modelled element that are kept verbatim instead of imported. */
const NON_RENDERING_CHILDREN = new Set([
  'title',
  'desc',
  'metadata',
  'animate',
  'animateTransform',
  'animateMotion',
  'set',
  'mpath',
])

/** SMIL elements that can rewrite an attribute while the document is displayed. */
const ANIMATION_ELEMENTS = new Set(['animate', 'animateTransform', 'animateMotion', 'set'])

/** Attributes of an animation that carry the values it writes. */
const ANIMATION_VALUE_ATTRIBUTES = ['to', 'from', 'values', 'by']

// `transform` is baked into the root nodes by the importer and `data-name` becomes the
// project name; re-emitting either from `rootAttributes` would apply it twice.
const ROOT_ATTRIBUTES_MAPPED = new Set([
  'width',
  'height',
  'viewBox',
  'xmlns',
  'data-name',
  'transform',
])

// Control characters are exactly what this pattern looks for.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\s\x00-\x1f]+/g

const serializer = new XMLSerializer()

export function isSvgElement(element: Element, name: string): boolean {
  return element.namespaceURI === SVG_NAMESPACE && element.localName === name
}

export function isDefinitionElement(element: Element): boolean {
  return element.namespaceURI === SVG_NAMESPACE && DEFINITION_ELEMENTS.has(element.localName)
}

/** Root children kept in `preserved.head`: metadata and anything foreign to SVG. */
export function isPreservedHeadElement(element: Element): boolean {
  return element.namespaceURI !== SVG_NAMESPACE || HEAD_ELEMENTS.has(element.localName)
}

export function isNonRenderingChild(element: Element): boolean {
  return element.namespaceURI === SVG_NAMESPACE && NON_RENDERING_CHILDREN.has(element.localName)
}

function qualifiedTagName(element: Element): string {
  return element.prefix ? `${element.prefix}:${element.localName}` : element.localName
}

function collectPrefixes(element: Element, into: Set<string>): void {
  if (element.prefix) into.add(element.prefix)
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.prefix && attribute.prefix !== 'xmlns') into.add(attribute.prefix)
  }
  for (const child of Array.from(element.children)) collectPrefixes(child, into)
}

/**
 * Verbatim markup of one element. Namespace prefixes used inside the subtree are
 * declared on it so the serializer keeps them (instead of inventing `ns1:`), and
 * the redundant default SVG namespace is dropped because every consumer nests the
 * markup back inside an `<svg>` element.
 */
function serializeElement(element: Element, root: Element): string {
  const prefixes = new Set<string>()
  collectPrefixes(element, prefixes)
  for (const prefix of prefixes) {
    const declaration = `xmlns:${prefix}`
    if (element.hasAttribute(declaration)) continue
    const value = root.getAttribute(declaration)
    if (value) element.setAttributeNS(XMLNS_NAMESPACE, declaration, value)
  }
  const markup = serializer.serializeToString(element)
  return element.namespaceURI === SVG_NAMESPACE
    ? markup.replace(` xmlns="${SVG_NAMESPACE}"`, '')
    : markup
}

function compact(value: string): string {
  return value.replace(CONTROL_CHARACTERS, '').toLowerCase()
}

/** Event handlers and `javascript:` links never survive an import. */
export function isUnsafeAttribute(name: string, value: string): boolean {
  const lowerName = name.toLowerCase()
  if (lowerName.startsWith('on')) return true
  if (lowerName !== 'href' && !lowerName.endsWith(':href')) return false
  return compact(value).startsWith('javascript:')
}

/**
 * SMIL added through `innerHTML` does run, so an animation that rewrites a link
 * target or writes a `javascript:` value is as dangerous as an event handler.
 */
function isUnsafeAnimation(element: Element): boolean {
  if (!ANIMATION_ELEMENTS.has(element.localName)) return false
  const target = element.getAttribute('attributeName')?.trim().toLowerCase()
  if (target === 'href' || target === 'xlink:href') return true
  return ANIMATION_VALUE_ATTRIBUTES.some((name) => {
    const value = element.getAttribute(name)
    return value !== null && compact(value).includes('javascript:')
  })
}

/** An element that must never reach the canvas or an export, whatever its namespace. */
function isUnsafeElement(element: Element): boolean {
  return element.localName === 'script' || isUnsafeAnimation(element)
}

/**
 * Strips what must never reach `dangerouslySetInnerHTML`: `<script>` elements,
 * link-rewriting SMIL animations, event handler attributes and `javascript:` links.
 * Returns true when the tree changed. The document being imported is a throwaway
 * parse, so this mutates it.
 */
function sanitizeElementTree(element: Element): boolean {
  // Namespace-agnostic: an HTML <script> inside a <foreignObject> counts too.
  if (isUnsafeElement(element)) {
    element.remove()
    return true
  }
  let changed = false
  for (const attribute of Array.from(element.attributes)) {
    if (isUnsafeAttribute(attribute.name, attribute.value)) {
      element.removeAttributeNode(attribute)
      changed = true
    }
  }
  for (const child of Array.from(element.children)) {
    if (sanitizeElementTree(child)) changed = true
  }
  return changed
}

/** Prefixes a preserved fragment may use without declaring them itself. */
const COMMON_PREFIXES = [
  'xmlns:xlink="http://www.w3.org/1999/xlink"',
  'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"',
  'xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.0.dtd"',
  'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"',
  'xmlns:cc="http://creativecommons.org/ns#"',
  'xmlns:dc="http://purl.org/dc/elements/1.1/"',
].join(' ')

function parseFragment(markup: string, declarations: string): Element | null {
  const parsed = new DOMParser().parseFromString(
    trustedHtml(`<svg xmlns="${SVG_NAMESPACE}"${declarations}>${markup}</svg>`),
    'image/svg+xml',
  )
  const root = parsed.documentElement
  return parsed.querySelector('parsererror') || root.localName !== 'svg' ? null : root
}

/**
 * Sanitises a markup fragment on its own, for the foreign-node markup editor and for
 * markup read back from a project file. Markup that cannot be parsed at all — even
 * with the usual prefixes declared — is dropped rather than injected as it is.
 */
export function sanitizeMarkup(markup: string): { markup: string; stripped: boolean } {
  const root = parseFragment(markup, '') ?? parseFragment(markup, ` ${COMMON_PREFIXES}`)
  if (!root) return { markup: '', stripped: true }
  let stripped = false
  for (const child of Array.from(root.children)) {
    if (sanitizeElementTree(child)) stripped = true
  }
  if (!stripped) return { markup, stripped: false }
  return {
    markup: Array.from(root.children)
      .map((child) => serializeElement(child, root))
      .join(''),
    stripped: true,
  }
}

export interface PreservationContext {
  root: Element
  head: string[]
  defs: string[]
  scriptStripped: boolean
  /** A `<script>` kept verbatim in `preserved.head`; the editor never runs it. */
  scriptPreserved: boolean
  measureBBox?(markup: string, element?: Element): SvgRect | null
}

export function createPreservationContext(
  root: Element,
  measureBBox?: (markup: string, element?: Element) => SvgRect | null,
): PreservationContext {
  return { root, head: [], defs: [], scriptStripped: false, scriptPreserved: false, measureBBox }
}

/** All `<svg>` attributes the importer does not map, namespace declarations included. */
export function collectRootAttributes(root: Element): Record<string, string> {
  const attributes: Record<string, string> = {}
  for (const attribute of Array.from(root.attributes)) {
    if (ROOT_ATTRIBUTES_MAPPED.has(attribute.name)) continue
    attributes[attribute.name] = attribute.value
  }
  return attributes
}

function containsScript(element: Element): boolean {
  if (element.localName === 'script') return true
  return Array.from(element.getElementsByTagName('*')).some((child) => child.localName === 'script')
}

export function preserveHeadElement(context: PreservationContext, element: Element): void {
  if (containsScript(element)) context.scriptPreserved = true
  context.head.push(serializeElement(element, context.root))
}

export function preserveDefinition(context: PreservationContext, element: Element): void {
  if (isUnsafeElement(element)) {
    context.scriptStripped = true
    return
  }
  if (sanitizeElementTree(element)) context.scriptStripped = true
  context.defs.push(serializeElement(element, context.root))
}

/**
 * Non-rendering children are re-emitted on export, so an unsafe animation among them
 * is dropped here rather than written back out.
 */
export function preservedChildrenOf(
  context: PreservationContext,
  element: Element,
): string | undefined {
  const markup = Array.from(element.children)
    .filter(isNonRenderingChild)
    .filter((child) => {
      if (!isUnsafeElement(child)) return true
      context.scriptStripped = true
      return false
    })
    .map((child) => serializeElement(child, context.root))
    .join('')
  return markup === '' ? undefined : markup
}

/**
 * A rendering element the editor cannot model, kept as verbatim markup. Returns null
 * when the element itself may not be kept at all (a script, an unsafe animation).
 */
export function foreignNodeFromElement(
  context: PreservationContext,
  element: Element,
  id: string | undefined,
): ForeignNode | null {
  if (isUnsafeElement(element)) {
    context.scriptStripped = true
    return null
  }
  if (sanitizeElementTree(element)) context.scriptStripped = true
  const tag = qualifiedTagName(element)
  const markup = serializeElement(element, context.root)
  return createForeign({
    id,
    tag,
    markup,
    bbox: context.measureBBox?.(markup, element) ?? null,
    name: element.getAttribute('data-name')?.trim() || element.getAttribute('id')?.trim() || tag,
  })
}
