// SPDX-License-Identifier: Apache-2.0
/**
 * Preservation helpers for the SVG importer: everything the editor cannot model
 * is kept as verbatim markup (spec §6.2) so an import/export cycle is lossless.
 *
 * Markup that ends up on the canvas — foreign nodes and `preserved.defs` — is sanitised here
 * first and drawn from its parsed elements (`drawnMarkup`), both with one allowlist
 * (docs/spec/svg-editor.md, Import safety; docs/spec/architecture.md, Outside content):
 * only known SVG elements, inert HTML inside a `<foreignObject>` and prefixed metadata
 * elements stay; no event handler, no link that runs or loads anything, no frame.
 * `preserved.head` is never rendered and keeps `<script>` untouched.
 */

import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { createForeign } from '../model/factories'
import { WEB_ADDRESS, type ForeignNode, type SvgRect } from '../model/types'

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
  // made here, as the CLI loads this module before it has a DOM
  const markup = new XMLSerializer().serializeToString(element)
  return element.namespaceURI === SVG_NAMESPACE
    ? markup.replace(` xmlns="${SVG_NAMESPACE}"`, '')
    : markup
}

const XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml'

/**
 * The SVG elements kept: drawing, structure, paint servers, filters, text, SMIL and
 * `<style>`. Anything else in the SVG namespace (`<script>`, `<cursor>`, an `<iframe>`
 * or `<img>` given the SVG namespace, which an HTML parser would turn into the real
 * HTML element) is dropped.
 */
const SVG_ELEMENTS = new Set([
  'a', 'animate', 'animateMotion', 'animateTransform', 'circle', 'clipPath', 'defs', 'desc',
  'discard', 'ellipse', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite',
  'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap', 'feDistantLight',
  'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur',
  'feImage', 'feMerge', 'feMergeNode', 'feMorphology', 'feOffset', 'fePointLight',
  'feSpecularLighting', 'feSpotLight', 'feTile', 'feTurbulence', 'filter', 'foreignObject',
  'g', 'hatch', 'hatchpath', 'image', 'line', 'linearGradient', 'marker', 'mask',
  'meshgradient', 'meshpatch', 'meshrow', 'metadata', 'mpath', 'path', 'pattern', 'polygon',
  'polyline', 'radialGradient', 'rect', 'set', 'solidcolor', 'stop', 'style', 'svg', 'switch',
  'symbol', 'text', 'textPath', 'title', 'tspan', 'use', 'view',
]) // prettier-ignore

/** Inert HTML a `<foreignObject>` may hold (text labels, as diagram tools write them). */
const XHTML_ELEMENTS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col',
  'colgroup', 'dd', 'del', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'font', 'h1',
  'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'label', 'li', 'mark', 'ol', 'p',
  'pre', 'q', 's', 'small', 'span', 'strong', 'style', 'sub', 'sup', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
]) // prettier-ignore

/** The attributes such HTML keeps (plus `data-*` and `aria-*`). */
const XHTML_ATTRIBUTES = new Set([
  'align', 'alt', 'class', 'color', 'colspan', 'dir', 'face', 'height', 'href', 'id', 'lang',
  'role', 'rowspan', 'size', 'span', 'src', 'style', 'title', 'valign', 'width', 'xmlns',
]) // prettier-ignore

/** Attributes whose value is an address. */
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'background', 'poster'])

/** Pictures a `data:` address may carry; `blob:` addresses are this page's own. */
const SAFE_IMAGE_URL = /^(data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]|blob:)/

/**
 * A CSS call that may load: `url()` or `src()` of anything but a fragment (`%23`: one inside an
 * embedded SVG) or an embedded picture or font. Every opening is judged by what follows it, never
 * by where a string, comment or rule seems to end, so nothing before it can hide it.
 */
const LOADING_CALL =
  /(?:url|src)\((?![ \t\r\n\f]*["']?[ \t\r\n\f]*(?:#|%23|blob:|data:(?:image\/(?:png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]|font\/|application\/(?:x-)?font-)))\s*(?:"[^"]*"?|'[^']*'?)?[^)]*\)?/gi

/** `image-set()` loads from a plain string too; one that does not close goes to the end of its value. */
const IMAGE_SET = /(?:-webkit-)?image(?:-set)?\((?:(?:[^()]|\([^()]*\))*\)|[^;}]*)/gi

/** A path relative to the file: no scheme, not `//host` or `/\host`, not the site root. */
const RELATIVE_PATH = /^(?![a-z][a-z\d+.-]*:)(?![/\\])/

/** Links a reader may follow by hand; they load nothing when the drawing opens. */
const LINK_URL = /^(https?:|mailto:)/

function compact(value: string): string {
  return value.replace(CONTROL_CHARACTERS, '').toLowerCase()
}

/**
 * A picture's address an `<image>` may show: a fragment, an embedded picture, this page's
 * own blob, or a path next to the file; never another site.
 */
export function isSafeImageHref(value: string): boolean {
  const url = compact(value)
  return url === '' || url.startsWith('#') || SAFE_IMAGE_URL.test(url) || RELATIVE_PATH.test(url)
}

/** The address of a picture on another site or on this computer, kept as `WEB_ADDRESS`. */
export const isWebAddress = (value: string): boolean =>
  /^(https?:|file:|[a-z]:|[/\\])/.test(compact(value)) && !isUnsafeAttribute(WEB_ADDRESS, value)

/** The address an attribute `name` of element `tag` may hold. */
function isSafeUrl(value: string, tag: string | undefined): boolean {
  const url = compact(value)
  if (url.startsWith('#')) return true
  if (tag === 'a') return LINK_URL.test(url)
  if (tag === 'image' || tag === 'feImage' || tag === 'img') return isSafeImageHref(url)
  return false
}

/** The CSS with the escapes of letters resolved, as `u\72l(` is `url(`; any other escape says it is none. */
const plainNames = (css: string): string =>
  css.replace(/\\(?:([0-9a-f]{1,6})(?:\r\n|\s)?|[^])/gi, (whole, hex?: string) => {
    const char = hex ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0xffff)) : whole[1]!
    return /[a-z-]/i.test(char) ? char : whole
  })

/** Whether a value loads from an address that is no fragment and not embedded. */
function hasRemoteUrl(value: string): boolean {
  const plain = plainNames(value)
  return plain.search(LOADING_CALL) >= 0 || /image-set\(/i.test(plain)
}

/**
 * A stylesheet or a `style` attribute without anything that loads or runs: no `@import`,
 * no `url(…)` but a fragment or an embedded picture or font, no `image-set()`, no
 * `expression()`, `behavior` or `-moz-binding`. `@keyframes`, `animation` and every other rule stay
 * as they are. Returns the text unchanged when there is nothing to drop.
 */
export function sanitizeCss(css: string): { css: string; stripped: boolean } {
  const plain = plainNames(css)
  // a space for what goes, or the text around it could join into a new name
  const result = plain
    .replace(/@import\b[^;]*;?/gi, ' ')
    .replace(LOADING_CALL, 'none')
    .replace(IMAGE_SET, 'none')
    .replace(/expression\s*\(/gi, 'none(')
    .replace(/(?:behavior|-moz-binding)\s*:[^;}]*;?/gi, ' ')
  return result === plain ? { css, stripped: false } : { css: result, stripped: true }
}

/**
 * Event handlers, `javascript:` and every other address that runs or loads anything never
 * survive an import: an address may be a fragment (`#id`), an embedded picture on
 * `<image>` (`data:image/…`, `blob:`, a relative path), or a web or mail link on `<a>`;
 * a `url(…)` only a fragment or an embedded picture. `tag` is the element's local name.
 */
export function isUnsafeAttribute(name: string, value: string, tag?: string): boolean {
  const lowerName = name.toLowerCase()
  const local = lowerName.slice(lowerName.lastIndexOf(':') + 1)
  if (local.startsWith('on')) return true
  if (lowerName === 'xml:base' || local === 'srcdoc' || local === 'srcset') return true
  if (compact(value).includes('javascript:')) return true
  if (URL_ATTRIBUTES.has(local) && !isSafeUrl(value, tag)) return true
  if (local === 'style') return sanitizeCss(value).stripped
  return hasRemoteUrl(value)
}

export type StrippedKey = 'io.svg.scriptStripped' | 'io.svg.outsideStripped'

/** The notice for an attribute that is not kept: what it held runs, or loads from outside. */
export function strippedKey(name: string, value: string): StrippedKey {
  const local = name.toLowerCase().replace(/^.*:/, '')
  const plain = compact(plainNames(value))
  const runs =
    local.startsWith('on') ||
    /(?:java|vb)script:|data:text|expression\(|behavior:|-moz-binding:/.test(plain)
  const loads = local === 'style' || URL_ATTRIBUTES.has(local) || hasRemoteUrl(value)
  return loads && !runs ? 'io.svg.outsideStripped' : 'io.svg.scriptStripped'
}

/**
 * SMIL drawn on the canvas does run, so an animation that rewrites a link, an event
 * handler or a style, or writes a `javascript:` value or a remote `url(…)`, is as dangerous
 * as an event handler. Every other animation stays.
 */
function isUnsafeAnimation(element: Element): boolean {
  if (!ANIMATION_ELEMENTS.has(element.localName)) return false
  const target = compact(element.getAttribute('attributeName') ?? '')
  const local = target.slice(target.lastIndexOf(':') + 1)
  if (URL_ATTRIBUTES.has(local) || local.startsWith('on') || local === 'style') return true
  return ANIMATION_VALUE_ATTRIBUTES.some((name) => {
    const value = element.getAttribute(name)
    return value !== null && (compact(value).includes('javascript:') || hasRemoteUrl(value))
  })
}

/**
 * Whether an element may stay at all: a known SVG element (not a dangerous animation),
 * inert HTML inside a `<foreignObject>`, or a prefixed element of a metadata vocabulary
 * (`sodipodi:namedview`, `rdf:RDF`), which no browser renders. An unprefixed element of
 * another namespace is dropped: written out without its prefix an HTML parser could read
 * it as an HTML element.
 */
function isAllowedElement(element: Element, inForeignObject: boolean): boolean {
  const namespace = element.namespaceURI
  if (namespace === SVG_NAMESPACE)
    return SVG_ELEMENTS.has(element.localName) && !isUnsafeAnimation(element)
  if (namespace === XHTML_NAMESPACE) {
    if (!inForeignObject || !XHTML_ELEMENTS.has(element.localName)) return false
    return element.localName !== 'img' || isSafeImageHref(element.getAttribute('src') ?? '')
  }
  return !!namespace && !!element.prefix && namespace !== 'http://www.w3.org/1998/Math/MathML'
}

/** An element that must never reach the canvas or an export, whatever its namespace. */
function isUnsafeElement(element: Element): boolean {
  return !isAllowedElement(element, hasForeignObjectAncestor(element))
}

function hasForeignObjectAncestor(element: Element): boolean {
  for (let parent = element.parentElement; parent; parent = parent.parentElement)
    if (isSvgElement(parent, 'foreignObject')) return true
  return false
}

const isPicture = (element: Element) =>
  isSvgElement(element, 'image') || isSvgElement(element, 'feImage')

export const addressOf = (element: Element): string | null =>
  element.getAttribute('href') ?? element.getAttribute('xlink:href')

/** A picture's address on another site goes under the name nothing loads (`WEB_ADDRESS`). */
function keepWebAddress(element: Element): void {
  const address = isPicture(element) ? addressOf(element) : null
  if (address === null || !isWebAddress(address)) return
  element.removeAttribute('href')
  element.removeAttribute('xlink:href')
  element.setAttribute(WEB_ADDRESS, address)
}

/** Whether `element` keeps attribute `attribute`. */
function keepsAttribute(element: Element, attribute: Attr): boolean {
  const tag = element.localName
  // a written file has it as the href: never a second one, nor another element's
  if (attribute.name.toLowerCase() === WEB_ADDRESS)
    return (
      attribute.name === WEB_ADDRESS &&
      isPicture(element) &&
      addressOf(element) === null &&
      isWebAddress(attribute.value)
    )
  if (element.namespaceURI === XHTML_NAMESPACE) {
    const name = attribute.name.toLowerCase()
    const allowed =
      XHTML_ATTRIBUTES.has(name) ||
      name.startsWith('data-') ||
      name.startsWith('aria-') ||
      name.startsWith('xmlns:')
    if (!allowed) return false
  }
  return !isUnsafeAttribute(attribute.name, attribute.value, tag)
}

/**
 * A page that holds a saved drawing inline parses it as HTML, which reads `<!-->` as a whole comment where XML
 * opened one: whatever followed would become elements the allowlist never saw. So kept
 * markup carries no comment or processing instruction, and a CDATA section becomes its text.
 */
function dropMarkupNodes(element: Element): void {
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === 4) node.replaceWith(node.nodeValue ?? '')
    else if (node.nodeType !== 1 && node.nodeType !== 3) node.remove()
  }
}

/**
 * Keeps only what the allowlist allows (see `isAllowedElement`, `isUnsafeAttribute` and
 * `sanitizeCss`) and adds to `stripped` the notices for what went. The document being imported is
 * a throwaway parse, so this mutates it. The caller has checked `element` itself.
 */
function sanitizeElementTree(
  element: Element,
  stripped: Set<StrippedKey>,
  inForeignObject = false,
): void {
  dropMarkupNodes(element)
  keepWebAddress(element)
  for (const attribute of Array.from(element.attributes)) {
    if (keepsAttribute(element, attribute)) continue
    element.removeAttributeNode(attribute)
    stripped.add(strippedKey(attribute.name, attribute.value))
  }
  if (element.localName === 'style') {
    const css = element.textContent ?? ''
    const result = sanitizeCss(css)
    if (result.stripped) {
      element.textContent = result.css
      stripped.add(strippedKey('style', css))
    }
  }
  const inside = inForeignObject || isSvgElement(element, 'foreignObject')
  for (const child of Array.from(element.children)) {
    if (!isAllowedElement(child, inside)) {
      child.remove()
      const picture = child.localName === 'img' && child.getAttribute('src')
      stripped.add(picture ? strippedKey('src', picture) : 'io.svg.scriptStripped')
    } else sanitizeElementTree(child, stripped, inside)
  }
}

/**
 * `source`, from an inert parse, built in the page one element at a time: only what the
 * allowlist allows, so no HTML parser reads a file's markup again. A `<style>` is left out, as it
 * would style the editor's own controls. The canvas also leaves out what only the app's own
 * stylesheet and scripts would read (`class`, `data-*`); a copy made for measuring leaves out
 * SMIL, and `copies` finds each source element's copy.
 */
export function drawnElement(
  source: Element,
  copies?: WeakMap<Element, Element>,
  inForeignObject = false,
): Element {
  const element = document.createElementNS(source.namespaceURI, source.localName)
  copies?.set(source, element)
  for (const attribute of Array.from(source.attributes)) {
    if (attribute.namespaceURI === XMLNS_NAMESPACE || !keepsAttribute(source, attribute)) continue
    if (!copies && /^(class$|data-)/i.test(attribute.name)) continue
    element.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value)
  }
  const inside = inForeignObject || isSvgElement(source, 'foreignObject')
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === 3 || child.nodeType === 4) element.append(child.nodeValue ?? '')
    else if (child.nodeType === 1 && isDrawn(child as Element, inside, !copies))
      element.append(drawnElement(child as Element, copies, inside))
  }
  return element
}

/** Whether the page gets the element: no `<style>`, `<metadata>` or other program's own element. */
const isDrawn = (element: Element, inForeignObject: boolean, animated: boolean) =>
  isAllowedElement(element, inForeignObject) &&
  (element.namespaceURI === XHTML_NAMESPACE || element.namespaceURI === SVG_NAMESPACE) &&
  element.localName !== 'style' &&
  element.localName !== 'metadata' &&
  (animated || !ANIMATION_ELEMENTS.has(element.localName))

/** The elements of kept markup, as `drawnElement` builds them. */
export function drawnMarkup(markup: string, copies?: WeakMap<Element, Element>): Node[] {
  const root = markup ? parseMarkup(markup) : null
  return root ? Array.from(drawnElement(root, copies).childNodes) : []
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

/** The markup in a wrapper `<svg>`, with the usual prefixes declared when it needs them. */
const parseMarkup = (markup: string): Element | null =>
  parseFragment(markup, '') ?? parseFragment(markup, ` ${COMMON_PREFIXES}`)

/** Each definition of a drawing's kept `<defs>`, as markup of its own. */
export function keptDefinitions(defs: string): string[] {
  const root = defs ? parseMarkup(defs) : null
  return root ? Array.from(root.children).map((child) => serializeElement(child, root)) : []
}

/** What the `url(#id)` or `<use>` of a written drawing shows, as a definition of its own. */
export function drawnDefinition(drawing: Element, id: string): string | null {
  const named = drawing.ownerDocument.getElementById(id)
  return named && serializeElement(named.closest('svg > defs > *') ?? named, drawing)
}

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
export function sanitizeMarkup(markup: string): { markup: string; stripped: StrippedKey[] } {
  const root = parseMarkup(markup)
  if (!root) return { markup: '', stripped: ['io.svg.scriptStripped'] }
  // the fragment's own root is the wrapper `<svg>`: its children are checked like any
  const gone = new Set<StrippedKey>()
  sanitizeElementTree(root, gone)
  const stripped = [...gone]
  // XML has no other way to write a comment, processing instruction or CDATA, which the
  // walk drops without calling it stripped; untouched markup keeps its prefixes undeclared
  const untouched = !/<!--|<\?|<!\[CDATA\[/i.test(markup) && !root.querySelector(`[${WEB_ADDRESS}]`)
  if (stripped.length === 0 && untouched) return { markup, stripped }
  return {
    markup: Array.from(root.children)
      .map((child) => serializeElement(child, root))
      .join(''),
    stripped,
  }
}

export interface PreservationContext {
  root: Element
  head: string[]
  defs: string[]
  /** the notices for what did not survive */
  stripped: Set<StrippedKey>
  /** A `<script>` kept verbatim in `preserved.head`; the editor never runs it. */
  scriptPreserved: boolean
  measureBBox?(markup: string, element?: Element): SvgRect | null
}

export function createPreservationContext(
  root: Element,
  measureBBox?: (markup: string, element?: Element) => SvgRect | null,
): PreservationContext {
  return { root, head: [], defs: [], stripped: new Set(), scriptPreserved: false, measureBBox }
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

/** A root width or height that needs no viewBox to draw the artboard at its size. */
const FIXED_LENGTH = /^\+?[\d.]+(px|in|cm|mm|pt|pc)?$/i

/**
 * The root's own `width` and `height`, and in `viewBox` the artboard they were written for,
 * which the export scales them from (docs/spec/svg-editor.md, Imported size). Two numbers in
 * place of four: the file has no viewBox and its size does not give one.
 */
export function rootSizeAttributes(
  root: Element,
  size: { width: number; height: number },
): Record<string, string> {
  const own = ['width', 'height'].flatMap((name) => {
    const value = root.getAttribute(name)?.trim() ?? ''
    return Number.parseFloat(value) > 0 ? [[name, value] as const] : []
  })
  const boxed =
    root.hasAttribute('viewBox') ||
    (own.length === 2 && own.every(([, value]) => FIXED_LENGTH.test(value)))
  return {
    ...Object.fromEntries(own),
    viewBox: `${boxed ? '0 0 ' : ''}${size.width} ${size.height}`,
  }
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
    context.stripped.add('io.svg.scriptStripped')
    return
  }
  sanitizeElementTree(element, context.stripped, hasForeignObjectAncestor(element))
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
      if (isUnsafeElement(child)) {
        context.stripped.add('io.svg.scriptStripped')
        return false
      }
      sanitizeElementTree(child, context.stripped)
      return true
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
    context.stripped.add('io.svg.scriptStripped')
    return null
  }
  sanitizeElementTree(element, context.stripped, hasForeignObjectAncestor(element))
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
