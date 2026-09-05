/**
 * Preservation helpers for the SVG importer: everything the editor cannot model
 * is kept as verbatim markup (spec §6.2) so an import/export cycle is lossless.
 *
 * Markup that ends up on the canvas — foreign nodes and `preserved.defs` — is
 * rendered through `dangerouslySetInnerHTML`, so it is sanitised here first.
 * `preserved.head` is never rendered and keeps `<script>` untouched.
 */

import { createForeign } from '../model/factories'
import type { ForeignNode, SvgRect } from '../model/types'

export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const XMLNS_NAMESPACE = 'http://www.w3.org/2000/xmlns/'

/** Elements that define reusable content and belong in `<defs>`. */
const DEFINITION_ELEMENTS = new Set([
  'defs', 'clipPath', 'mask', 'filter', 'linearGradient', 'radialGradient',
  'pattern', 'marker', 'symbol',
])

/** Root children that carry no rendering and are kept verbatim. */
const HEAD_ELEMENTS = new Set(['title', 'desc', 'metadata', 'script'])

/** Children of a modelled element that are kept verbatim instead of imported. */
const NON_RENDERING_CHILDREN = new Set([
  'title', 'desc', 'metadata', 'animate', 'animateTransform', 'animateMotion', 'set', 'mpath',
])

const ROOT_ATTRIBUTES_MAPPED = new Set(['width', 'height', 'viewBox', 'xmlns', 'data-name'])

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

export function qualifiedTagName(element: Element): string {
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
export function serializeElement(element: Element, root: Element): string {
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

/** Event handlers and `javascript:` links never survive an import. */
export function isUnsafeAttribute(name: string, value: string): boolean {
  const lowerName = name.toLowerCase()
  if (lowerName.startsWith('on')) return true
  if (lowerName !== 'href' && !lowerName.endsWith(':href')) return false
  return value.replace(CONTROL_CHARACTERS, '').toLowerCase().startsWith('javascript:')
}

/**
 * Strips what must never reach `dangerouslySetInnerHTML`: `<script>` elements,
 * event handler attributes and `javascript:` links. Returns true when the tree
 * changed. The document being imported is a throwaway parse, so this mutates it.
 */
export function sanitizeElementTree(element: Element): boolean {
  if (isSvgElement(element, 'script')) {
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

export interface PreservationContext {
  root: Element
  head: string[]
  defs: string[]
  scriptStripped: boolean
  measureBBox?(markup: string): SvgRect | null
}

export function createPreservationContext(
  root: Element,
  measureBBox?: (markup: string) => SvgRect | null,
): PreservationContext {
  return { root, head: [], defs: [], scriptStripped: false, measureBBox }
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

export function preserveHeadElement(context: PreservationContext, element: Element): void {
  context.head.push(serializeElement(element, context.root))
}

export function preserveDefinition(context: PreservationContext, element: Element): void {
  if (isSvgElement(element, 'script')) {
    context.scriptStripped = true
    return
  }
  if (sanitizeElementTree(element)) context.scriptStripped = true
  context.defs.push(serializeElement(element, context.root))
}

export function preservedChildrenOf(context: PreservationContext, element: Element): string | undefined {
  const markup = Array.from(element.children)
    .filter(isNonRenderingChild)
    .map((child) => serializeElement(child, context.root))
    .join('')
  return markup === '' ? undefined : markup
}

/** A rendering element the editor cannot model, kept as verbatim markup. */
export function foreignNodeFromElement(
  context: PreservationContext,
  element: Element,
  id: string | undefined,
): ForeignNode {
  if (sanitizeElementTree(element)) context.scriptStripped = true
  const tag = qualifiedTagName(element)
  const markup = serializeElement(element, context.root)
  return createForeign({
    id,
    tag,
    markup,
    bbox: context.measureBBox?.(markup) ?? null,
    name: element.getAttribute('data-name')?.trim() || element.getAttribute('id')?.trim() || tag,
  })
}
