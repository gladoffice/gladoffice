// SPDX-License-Identifier: Apache-2.0
import { atOnce } from '@gladoffice/platform/slices'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { TranslationMessage } from '../i18n'
import {
  createEllipse,
  createGroup,
  createImage,
  createLine,
  createPath,
  createPolygon,
  createRect,
  createText,
} from '../model/factories'
import {
  boundsFromPoints as boundsForPoints,
  matrixForTransform,
  multiplyMatrices,
  pathBounds,
  readsCoordinates,
} from '../model/geometry'
import {
  WEB_ADDRESS,
  type Project,
  type SceneNode,
  type Transform,
  type Vec2,
} from '../model/types'
import {
  finalizeDefinitions,
  mapImportedBlends,
  mapImportedClips,
  mapImportedFilters,
  mapImportedMarkers,
} from './svg-import-effects'
import {
  isAttributeProperty,
  matchRules,
  parseDeclarations,
  parseStyleSheet,
  resolveMatchedStyle,
  type CssRule,
} from './svg-css'
import { shapeFromPath } from './shape-file'
import { NO_BACKGROUND } from '../model/background'
import {
  BACKGROUND_ATTRIBUTE,
  fallbackLayerName,
  INITIAL_FILL,
  INITIAL_FONT,
  UNSET,
} from './svg-serialization'
import { arcFromPath } from './svg-arc'
import { readClones } from './svg-import-clones'
import { paintAndStroke, readGradients } from './svg-import-paint'
import {
  SVG_NAMESPACE,
  collectRootAttributes,
  rootSizeAttributes,
  createPreservationContext,
  foreignNodeFromElement,
  isSafeImageHref,
  isWebAddress,
  sanitizeCss,
  isDefinitionElement,
  isNonRenderingChild,
  isPreservedHeadElement,
  isSvgElement,
  isUnsafeAttribute,
  preserveHeadElement,
  preservedChildrenOf,
  strippedKey,
} from './svg-preserve'
import {
  SUPPORTED_ELEMENTS,
  MAPPED_PROPERTIES,
  ELEMENT_ATTRIBUTES,
  GEOMETRY_PROPERTIES,
  COMPLEX_TSPAN_ATTRIBUTES,
  NUMBER_PATTERN,
  XML_NAME,
  type SvgImportOptions,
  type WarningList,
  createWarningList,
  pushWarning,
  type StyleState,
  type Bounds,
  type ImportContext,
  DEFAULT_STYLE,
  translation,
  parseTransform,
  exportedTransform,
  transformFromMatrix,
  lengthValue,
  parseColor,
  preservedPaint,
  inlineDeclarations,
  elementDeclarations,
  propertyValue,
  readStyle,
  readSize,
  withKeptStroke,
} from './svg-import-style'

/** Every attribute and declaration the importer could not map, kept verbatim. */
function collectAttrs(
  element: Element,
  declarations: Map<string, string>,
  geometry: Set<string>,
  context: ImportContext,
  resolved: StyleState,
): Record<string, string> | undefined {
  const attrs: Record<string, string> = {}
  // Declarations that work only as CSS (`animation`, `-inkscape-…`) are kept as a `style`
  // remainder instead of attributes.
  const style: string[] = []
  // `attrs` is spread onto the canvas element, so it is sanitised like markup.
  const keep = (name: string, value: string) => {
    if (isUnsafeAttribute(name, value, element.localName))
      context.preservation.stripped.add(strippedKey(name, value))
    else attrs[name] = value
  }
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name
    if (name === 'style' || name === 'data-name') continue
    if (geometry.has(name) || GEOMETRY_PROPERTIES.has(name) || MAPPED_PROPERTIES.has(name)) continue
    keep(name, attribute.value)
    // a layer can leave the group that declared its prefix, never the root
    const { prefix, namespaceURI } = attribute
    if (!prefix || prefix === 'xml' || prefix === 'xmlns' || !namespaceURI) continue
    const declaration = `xmlns:${prefix}`
    if (context.preservation.root.getAttribute(declaration) !== namespaceURI)
      keep(declaration, namespaceURI)
  }
  // a kept rule may be !important too, so an inline !important must stay one to win
  const important = parseDeclarations(element.getAttribute('style') ?? '').important
  for (const [property, value] of declarations) {
    if (
      geometry.has(property) ||
      GEOMETRY_PROPERTIES.has(property) ||
      MAPPED_PROPERTIES.has(property)
    )
      continue
    if (isAttributeProperty(property)) keep(property, value)
    else style.push(`${property}:${value}${important.has(property) ? ' !important' : ''}`)
  }
  const display = propertyValue(element, declarations, 'display')
  if (display !== null && display.trim() !== 'none') keep('display', display)
  const setsCustom = [...declarations.keys()].some((property) => property.startsWith('--'))
  for (const name of ['fill', 'stroke'] as const) {
    // a var() computes where it is declared: an inherited one is not copied where it would
    // read this layer's own custom properties
    const inherited = propertyValue(element, declarations, name) === null
    if (inherited && setsCustom && resolved[name].includes('var(')) continue
    let paint = preservedPaint(resolved[name], context)
    if (context.cloned.has(element)) {
      // a clone's own paint shows where nothing sets one here, and not where a stroke is none
      const initial =
        name === 'fill'
          ? parseColor(resolved.fill) === INITIAL_FILL
          : resolved.stroke.toLowerCase() === 'none'
      if (initial && inherited) paint = UNSET
      else if (initial && name === 'stroke') paint = 'none'
    }
    if (paint !== null) keep(name, paint)
  }
  if (
    element.localName === 'text' &&
    resolved.fontFamily === INITIAL_FONT &&
    propertyValue(element, declarations, 'font-family') === null
  )
    keep('font-family', UNSET)
  if (style.length > 0) keep('style', style.join(';'))
  return Object.keys(attrs).length > 0 ? attrs : undefined
}

function pointsFromAttribute(value: string | null, warnings: WarningList, label: string): Vec2[] {
  const values = (value?.match(NUMBER_PATTERN) ?? []).map(Number)
  if (values.length % 2 !== 0)
    pushWarning(
      warnings,
      `Ignored an unmatched coordinate in ${label} points.`,
      'io.svg.unmatchedPoint',
      { label },
    )
  const points: Vec2[] = []
  for (let index = 0; index + 1 < values.length; index += 2) {
    points.push({ x: values[index], y: values[index + 1] })
  }
  return points
}

function elementName(element: Element, fallback: string): string {
  return element.getAttribute('data-name')?.trim() || element.getAttribute('id')?.trim() || fallback
}

function nodeId(element: Element, context: ImportContext): string {
  const sourceId = element.getAttribute('id')?.trim()
  if (sourceId && !context.usedIds.has(sourceId)) {
    context.usedIds.add(sourceId)
    return sourceId
  }
  if (sourceId)
    pushWarning(
      context.warnings,
      `Duplicate SVG id “${sourceId}” was replaced.`,
      'io.svg.duplicateId',
      { id: sourceId },
    )
  let id: string
  do id = `import-${++context.nextLayerId}`
  while (context.documentIds.has(id))
  return id
}

function register(node: SceneNode, context: ImportContext): string {
  context.usedIds.add(node.id)
  context.nodes[node.id] = node
  return node.id
}

function transformFor(element: Element, offset: Vec2, context: ImportContext): Transform {
  const label = `<${element.localName}${element.getAttribute('id') ? `#${element.getAttribute('id')}` : ''}>`
  const editorTransform =
    offset.x === 0 && offset.y === 0 ? exportedTransform(element.getAttribute('transform')) : null
  if (editorTransform) return editorTransform
  const matrix = multiplyMatrices(
    parseTransform(element.getAttribute('transform'), context.warnings, label),
    translation(offset.x, offset.y),
  )
  return transformFromMatrix(matrix, context.warnings, label)
}

/** An animation of a shape's place, which reads its coordinates also where they start at 0. */
const PLACE_ANIMATION = /\battributeName=["'](?:c?[xy]|[xy][12])["']/

/**
 * Gives each layer that kept something measured in its element's coordinates the `origin` it
 * needs (docs/spec/svg-editor.md, Source coordinates). Last, as what the model took over
 * (a filter, a clip) needs none.
 */
function keepOrigins(context: ImportContext): void {
  for (const [id, origin] of context.offsets) {
    const node = context.nodes[id]
    if (!node || !readsCoordinates(node)) continue
    if (origin.x || origin.y || PLACE_ANIMATION.test(node.preservedChildren ?? ''))
      context.nodes[id] = { ...node, origin }
  }
}

/** `<text>` is modelled only when its children carry no own positioning. */
function isSimpleText(element: Element): boolean {
  return Array.from(element.childNodes).every((child) => {
    if (child.nodeType !== 1) return true
    const candidate = child as Element
    if (isNonRenderingChild(candidate)) return true
    return (
      isSvgElement(candidate, 'tspan') &&
      !COMPLEX_TSPAN_ATTRIBUTES.some((name) => candidate.hasAttribute(name))
    )
  })
}

function simpleTextContent(element: Element): string {
  return Array.from(element.childNodes)
    .map((child) => {
      if (child.nodeType === 3) return child.nodeValue ?? ''
      if (child.nodeType === 1 && !isNonRenderingChild(child as Element))
        return child.textContent ?? ''
      return ''
    })
    .join('')
}

function collectDefsChildren(element: Element, context: ImportContext): void {
  context.definitions.push(...Array.from(element.children))
}

/** Definitions found outside the root `<defs>` are moved into it. */
function hoistDefinition(element: Element, context: ImportContext): void {
  context.hoistedCount += 1
  if (isSvgElement(element, 'defs')) {
    collectDefsChildren(element, context)
    return
  }
  context.definitions.push(element)
}

/**
 * A group this editor wraps a bone-attached part in (docs/spec/svg-bones.md, Save and
 * export). In the setup pose the wrappers of a part compose to the identity, so a file
 * imported without its metadata drops them and keeps their content where it is drawn.
 */
function isBoneWrapper(element: Element): boolean {
  return isSvgElement(element, 'g') && element.hasAttribute('data-gladoffice-bone')
}

/**
 * An asset's bone group: attached to its bone, named after it (a pixel asset's frame group
 * after its frame, svg-asset-library.md 15) unless it has its own name.
 */
function attachBoneGroup(element: Element, id: string, context: ImportContext): void {
  const node = context.nodes[id]
  const boneId = element.getAttribute('data-gladoffice-bone')!
  const { 'data-gladoffice-bone': _bone, ...attrs } = node.attrs ?? {}
  const named = element.hasAttribute('id') || element.hasAttribute('data-name')
  context.nodes[id] = {
    ...node,
    boneId,
    ...(named ? {} : { name: element.getAttribute('data-gladoffice-skin') || boneId }),
    attrs: Object.keys(attrs).length ? attrs : undefined,
  }
  if (!context.nodes[id].attrs) delete context.nodes[id].attrs
}

/** The element's node, or the nodes inside a bone wrapper group. */
function* importElements(
  element: Element,
  style: StyleState,
  context: ImportContext,
): Generator<void, string[]> {
  if (isBoneWrapper(element) && !context.boneGroups)
    return yield* importChildren(element, style, context)
  const id = yield* importElement(element, style, context)
  if (id && isBoneWrapper(element)) attachBoneGroup(element, id, context)
  return id ? [id] : []
}

function* importChildren(
  parent: Element,
  style: StyleState,
  context: ImportContext,
): Generator<void, string[]> {
  const ids: string[] = []
  for (const child of Array.from(parent.children)) {
    if (isNonRenderingChild(child)) continue
    ids.push(...(yield* importElements(child, style, context)))
    yield
  }
  return ids
}

/** Children of a modelled shape that are neither preserved nor renderable. */
function reportUnsupportedChildren(element: Element, context: ImportContext): void {
  for (const child of Array.from(element.children)) {
    if (isNonRenderingChild(child) || isSvgElement(child, 'tspan')) continue
    if (isDefinitionElement(child)) {
      hoistDefinition(child, context)
      continue
    }
    pushWarning(
      context.warnings,
      `Ignored unsupported <${child.localName}> element.`,
      'io.svg.unsupportedElement',
      { element: child.localName },
    )
  }
}

/** Attributes that identify an element; no CSS declaration may overwrite them. */
const NEVER_BAKED = new Set(['id', 'class'])

/** `<text>` is modelled only when its children carry no own positioning (see `isSimpleText`). */
function isModelledElement(element: Element): boolean {
  const tag = element.localName
  return (
    element.namespaceURI === SVG_NAMESPACE &&
    SUPPORTED_ELEMENTS.has(tag) &&
    (tag !== 'text' || isSimpleText(element))
  )
}

/**
 * Geometry the importer reads straight from the attributes of an element it maps —
 * a declaration for one of those is dropped from `attrs` as well, so baking it would
 * change the imported geometry. Returns null for an element kept as verbatim markup,
 * where every declaration is baked.
 */
function bakedGeometryExceptions(element: Element, context: ImportContext): Set<string> | null {
  // The root's width, height, viewBox and transform are read by `readSize` and the
  // root matrix, so it is treated like a mapped element here.
  if (element === context.preservation.root) return new Set()
  return isModelledElement(element) ? (ELEMENT_ATTRIBUTES[element.localName] ?? new Set()) : null
}

/**
 * Bakes the declarations the stylesheet resolves for one element onto it, as
 * presentation attributes. Cascade: presentation attribute < matched rule < inline
 * `style`; a property that is not a valid XML name joins the `style` attribute, the
 * same rule `attrs.style` follows. No rule brings an `animation` here (`parseStyleSheet`).
 */
function bakeElementStyle(element: Element, context: ImportContext, quiet: WarningList): void {
  const geometry = bakedGeometryExceptions(element, context)
  const inline = inlineDeclarations(element, quiet).declarations
  const remainder: string[] = []
  const matched = resolveMatchedStyle(context.matched.get(element)).declarations
  for (const [property, value] of Object.entries(matched)) {
    if (property in inline || NEVER_BAKED.has(property)) continue
    if (geometry && (geometry.has(property) || GEOMETRY_PROPERTIES.has(property))) continue
    if (isUnsafeAttribute(property, value))
      context.preservation.stripped.add(strippedKey(property, value))
    else if (XML_NAME.test(property)) element.setAttribute(property, value)
    else remainder.push(`${property}:${value}`)
  }
  if (remainder.length > 0) {
    const existing = (element.getAttribute('style') ?? '').trim().replace(/;$/, '').trim()
    element.setAttribute('style', [existing, ...remainder].filter(Boolean).join(';'))
  }
}

function* bakeElementTree(
  element: Element,
  context: ImportContext,
  quiet: WarningList,
): Generator<void, void> {
  // A <style> is consumed by `collectStyleSheets` and a <script> never survives the
  // import, so neither is styled; the markup inside a <foreignObject> keeps its own
  // stylesheet (`collectStyleSheets` leaves it alone) and is not touched either.
  if (element.localName === 'script' || element.localName === 'style') return
  if (element.namespaceURI === SVG_NAMESPACE) bakeElementStyle(element, context, quiet)
  yield
  if (isSvgElement(element, 'foreignObject')) return
  for (const child of Array.from(element.children)) yield* bakeElementTree(child, context, quiet)
}

/**
 * Stylesheet rules are consumed on import (spec §6.2.1), so before anything is read
 * from the tree the declarations they resolve to are baked onto the parsed source
 * document as presentation attributes. Everything downstream — the foreign markup the
 * exporter re-emits, the element the bbox measurer mounts, and the attribute mapping
 * of modelled elements — then sees the styling in place. Modelled elements keep the
 * values they had: their own cascade already resolved the same rules, and the geometry
 * the importer maps itself is left to the original attributes.
 */
function* bakeStyleSheet(context: ImportContext): Generator<void, void> {
  if (context.matched.size === 0) return
  // A malformed inline style is reported when the element is imported; parsing it
  // here as well must not report it twice.
  yield* bakeElementTree(context.preservation.root, context, createWarningList())
}

/**
 * The one animation that replaces the transform of an element without any adds to it instead:
 * the same there, and it follows the layer's own (docs/spec/svg-editor.md, Source coordinates).
 */
function addToTransform(element: Element): void {
  if (element.getAttribute('transform')?.trim()) return
  if (!Array.from(element.children).some((child) => isSvgElement(child, 'animateTransform'))) return
  const named = (turn: Element) => turn.getAttribute('href') ?? turn.getAttribute('xlink:href')
  // those that animate this element, from anywhere in the drawing
  const [turn, ...more] = Array.from(
    element.ownerDocument.getElementsByTagNameNS(SVG_NAMESPACE, 'animateTransform'),
  ).filter((other) => {
    const target = named(other)?.trim()
    return target === undefined ? other.parentElement === element : target === `#${element.id}`
  })
  if (!turn || more.length > 0 || named(turn) !== null) return
  // one with `to` alone starts from the transform there is
  if (turn.hasAttribute('from') || turn.hasAttribute('values')) turn.setAttribute('additive', 'sum')
}

function* importElement(
  element: Element,
  inherited: StyleState,
  context: ImportContext,
): Generator<void, string | null> {
  // Namespace-agnostic: an `<h:script>` in the content tree is dropped like an SVG one.
  if (element.localName === 'script') {
    context.preservation.stripped.add('io.svg.scriptStripped')
    return null
  }
  if (isDefinitionElement(element)) {
    hoistDefinition(element, context)
    return null
  }

  const tag = element.localName
  const modelled = isModelledElement(element) && !context.keptOriginals.has(element)
  const id = nodeId(element, context)
  if (!modelled) {
    const foreign = foreignNodeFromElement(context.preservation, element, id)
    if (!foreign) return null
    context.foreignCount += 1
    return register(foreign, context)
  }

  const declarations = elementDeclarations(element, context)
  const { style, opacity } = readStyle(
    element,
    declarations,
    inherited,
    context.warnings,
    context.viewport,
  )
  addToTransform(element)
  const preservedChildren = preservedChildrenOf(context.preservation, element)
  const attrs = collectAttrs(element, declarations, ELEMENT_ATTRIBUTES[tag], context, style)
  const visible = propertyValue(element, declarations, 'display')?.trim() !== 'none'
  const fallbackName = fallbackLayerName(tag)
  const common = {
    id,
    name: elementName(element, fallbackName),
    opacity,
    visible,
    ...(attrs ? { attrs } : {}),
    ...(preservedChildren ? { preservedChildren } : {}),
  }

  // the one place a shape's x and y leave its coordinates: its transform takes them on and
  // its paints follow (docs/spec/svg-editor.md, Source coordinates)
  const placed = (offset: Vec2, box: () => Bounds) => {
    context.offsets.set(id, offset)
    return {
      transform: transformFor(element, offset, context),
      ...paintAndStroke(style, { box, offset }, context, `<${tag}>`),
    }
  }

  if (tag === 'g') {
    const children = yield* importChildren(element, style, context)
    const { width, height } = context.viewport
    const group = createGroup({
      ...common,
      children,
      ...placed({ x: 0, y: 0 }, () => ({ x: 0, y: 0, width, height })),
    })
    return register(withKeptStroke(group, style), context)
  }

  reportUnsupportedChildren(element, context)
  // a percentage is of the viewport (a full-size background is `width="100%"`)
  const length = (name: string, axis: 'x' | 'y' | 'diagonal') =>
    lengthValue(
      element.getAttribute(name),
      0,
      context.viewport,
      axis,
      context.warnings,
      `<${tag}> ${name}`,
    )
  let node: SceneNode
  if (tag === 'rect') {
    const width = Math.max(0, length('width', 'x'))
    const height = Math.max(0, length('height', 'y'))
    // either radius alone rounds both axes (SVG's auto); the model leaves out an equal ry
    const radius = (name: 'rx' | 'ry') =>
      element.hasAttribute(name)
        ? Math.max(
            0,
            lengthValue(
              element.getAttribute(name),
              0,
              context.viewport,
              name === 'rx' ? 'x' : 'y',
              context.warnings,
              `<rect> ${name}`,
            ),
          )
        : null
    const rx = radius('rx') ?? radius('ry') ?? 0
    const ry = radius('ry') ?? rx
    node = createRect({
      ...common,
      width,
      height,
      rx,
      ...(ry !== rx ? { ry } : {}),
      ...placed({ x: length('x', 'x'), y: length('y', 'y') }, () => ({
        x: 0,
        y: 0,
        width,
        height,
      })),
    })
  } else if (tag === 'ellipse' || tag === 'circle') {
    const rx = Math.max(0, tag === 'circle' ? length('r', 'diagonal') : length('rx', 'x'))
    const ry = tag === 'circle' ? rx : Math.max(0, length('ry', 'y'))
    node = createEllipse({
      ...common,
      rx,
      ry,
      ...placed({ x: length('cx', 'x'), y: length('cy', 'y') }, () => ({
        x: -rx,
        y: -ry,
        width: rx * 2,
        height: ry * 2,
      })),
    })
  } else if (tag === 'line') {
    const x1 = length('x1', 'x')
    const y1 = length('y1', 'y')
    const x2 = length('x2', 'x') - x1
    const y2 = length('y2', 'y') - y1
    node = createLine({
      ...common,
      x2,
      y2,
      ...placed({ x: x1, y: y1 }, () =>
        boundsForPoints([
          { x: 0, y: 0 },
          { x: x2, y: y2 },
        ]),
      ),
    })
  } else if (tag === 'polyline' || tag === 'polygon') {
    const points = pointsFromAttribute(element.getAttribute('points'), context.warnings, `<${tag}>`)
    node = createPolygon({
      ...common,
      points,
      closed: tag === 'polygon',
      ...placed({ x: 0, y: 0 }, () => boundsForPoints(points)),
    })
  } else if (tag === 'path' && arcFromPath(element)) {
    // a partial ellipse written by the editor (docs/spec/svg-editor.md, Shape handles)
    const { centre, ellipse, bounds } = arcFromPath(element)!
    node = createEllipse({
      ...common,
      name: elementName(element, fallbackLayerName('ellipse')),
      ...ellipse,
      ...placed(centre, () => bounds),
    })
  } else if (tag === 'path') {
    const d = element.getAttribute('d') ?? ''
    node = createPath({ ...common, d, ...placed({ x: 0, y: 0 }, () => pathBounds(d)) })
  } else if (tag === 'text') {
    // x and y may list a place for each letter: the first is the text's
    const place = (name: 'x' | 'y') =>
      lengthValue(
        element
          .getAttribute(name)
          ?.trim()
          .split(/[\s,]+/)[0] ?? null,
        0,
        { ...context.viewport, fontSize: style.fontSize },
        name,
        context.warnings,
        `<text> ${name}`,
      )
    const x = place('x')
    const y = place('y')
    const text = simpleTextContent(element)
    const estimatedWidth = text.length * style.fontSize * 0.6
    const startX =
      style.textAnchor === 'middle'
        ? -estimatedWidth / 2
        : style.textAnchor === 'end'
          ? -estimatedWidth
          : 0
    node = createText({
      ...common,
      text,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      textAnchor: style.textAnchor,
      ...placed({ x, y }, () => ({
        x: startX,
        y: -style.fontSize,
        width: estimatedWidth,
        height: style.fontSize,
      })),
    })
  } else {
    const width = Math.max(0, length('width', 'x'))
    const height = Math.max(0, length('height', 'y'))
    // a picture from another site is not loaded (docs/spec/svg-editor.md, Import safety)
    const source = element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? ''
    const href = isSafeImageHref(source) ? source : ''
    const web = href !== source && isWebAddress(source)
    if (href !== source && !web) context.preservation.stripped.add('io.svg.scriptStripped')
    node = createImage({
      ...common,
      ...(web ? { attrs: { ...attrs, [WEB_ADDRESS]: source } } : {}),
      width,
      height,
      href,
      ...placed({ x: length('x', 'x'), y: length('y', 'y') }, () => ({
        x: 0,
        y: 0,
        width,
        height,
      })),
    })
  }
  return register(shapeFromPath(withKeptStroke(node, style)), context)
}

function hasForeignObjectAncestor(element: Element): boolean {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.localName === 'foreignObject') return true
  }
  return false
}

/**
 * Every `<style>` element, consumed and removed from the tree (spec §6.2.1). A
 * stylesheet inside a `<foreignObject>` belongs to that foreign markup and stays.
 */
function collectStyleSheets(root: Element) {
  const rules: CssRule[] = []
  const unsupported: string[] = []
  const kept: string[] = []
  const styles = Array.from(root.getElementsByTagName('style')).filter(
    (style) => !hasForeignObjectAncestor(style),
  )
  for (const style of styles) {
    const sheet = parseStyleSheet(style.textContent ?? '')
    for (const rule of sheet.rules) rules.push({ ...rule, order: rules.length })
    unsupported.push(...sheet.unsupported)
    kept.push(...sheet.kept)
  }
  const matched = matchRules(root.ownerDocument, rules)
  for (const style of styles) style.remove()
  return { matched, unsupported, kept }
}

function collectDocumentIds(root: Element): Set<string> {
  const ids = new Set<string>()
  for (const element of Array.from(root.getElementsByTagName('*'))) {
    const id = element.getAttribute('id')?.trim()
    if (id) ids.add(id)
  }
  return ids
}

function selectorList(unsupported: string[]): string {
  return unsupported.map((rule) => rule.split('{')[0].trim() || rule).join(', ')
}

interface ImportedSvg {
  project: Project
  warnings: string[]
  warningMessages: TranslationMessage[]
}

/** `importSvgSteps` at once. */
export const importSvg = (svg: string | Document, options?: SvgImportOptions): ImportedSvg =>
  atOnce(importSvgSteps(svg, options))

/**
 * A static SVG, as markup or parsed (the import uses it up), as the editor's scene graph;
 * it yields after each element (docs/spec/svg-editor.md, A large drawing opens in steps).
 */
export function* importSvgSteps(
  svg: string | Document,
  options: SvgImportOptions = {},
): Generator<void, ImportedSvg> {
  const document =
    typeof svg === 'string'
      ? new DOMParser().parseFromString(trustedHtml(svg), 'image/svg+xml')
      : svg
  const parseError = document.querySelector('parsererror')
  const root = document.documentElement
  if (parseError || root.localName.toLowerCase() !== 'svg') {
    throw new Error('Unable to import SVG: the file is not valid SVG markup.')
  }

  const warnings = createWarningList()
  const size = readSize(root, warnings)
  const stylesheet = collectStyleSheets(root)
  const preservation = createPreservationContext(root, options.measureBBox)
  const context: ImportContext = {
    warnings,
    nodes: Object.create(null) as Record<string, SceneNode>,
    usedIds: new Set(),
    gradients: new Map(),
    mappedGradients: new Set(),
    usedGradients: new Set(),
    offsets: new Map(),
    definitions: [],
    takenOver: new Set(),
    cloned: new Set(),
    keptOriginals: new Set(),
    documentIds: collectDocumentIds(root),
    nextLayerId: 0,
    matched: stylesheet.matched,
    keptCss: stylesheet.kept.join('\n'),
    preservation,
    viewport: { width: size.width, height: size.height },
    foreignCount: 0,
    hoistedCount: 0,
    boneGroups: options.boneGroups === true,
  }
  // Gradients are read from the untouched document (a baked declaration would make a
  // mappable gradient look like one the model cannot represent), then the stylesheet
  // is baked in — once, before anything walks, serialises or measures the tree.
  readGradients(root, context)
  yield
  yield* bakeStyleSheet(context)
  readClones(context, { x: size.minX, y: size.minY }, isModelledElement)

  const rootAttributes = collectRootAttributes(root)
  const rootStyle = readStyle(
    root,
    elementDeclarations(root, context),
    DEFAULT_STYLE,
    warnings,
    context.viewport,
  ).style
  const rootIds: string[] = []
  let background = NO_BACKGROUND
  let backgroundRead = false
  for (const child of Array.from(root.children)) {
    // the editor's own background rect, before any layer (docs/spec/svg-editor.md,
    // Artboard settings), is the artboard background, not a layer
    if (
      !backgroundRead &&
      rootIds.length === 0 &&
      isSvgElement(child, 'rect') &&
      child.hasAttribute(BACKGROUND_ATTRIBUTE)
    ) {
      backgroundRead = true
      background = child.getAttribute('fill') || NO_BACKGROUND
      continue
    }
    if (isSvgElement(child, 'defs')) {
      collectDefsChildren(child, context)
    } else if (isPreservedHeadElement(child)) {
      preserveHeadElement(preservation, child)
    } else {
      rootIds.push(...(yield* importElements(child, rootStyle, context)))
    }
    yield
  }

  mapImportedClips(context, (element) => atOnce(importElement(element, DEFAULT_STYLE, context)))
  mapImportedFilters(context)
  mapImportedBlends(context)
  mapImportedMarkers(context)
  keepOrigins(context)
  finalizeDefinitions(context)

  const rootMatrix = multiplyMatrices(
    translation(-size.minX, -size.minY),
    parseTransform(root.getAttribute('transform'), warnings, '<svg>'),
  )
  if (
    rootMatrix.a !== 1 ||
    rootMatrix.b !== 0 ||
    rootMatrix.c !== 0 ||
    rootMatrix.d !== 1 ||
    rootMatrix.e !== 0 ||
    rootMatrix.f !== 0
  ) {
    for (const id of rootIds) {
      const node = context.nodes[id]
      if (!node) continue
      context.nodes[id] = {
        ...node,
        transform: transformFromMatrix(
          multiplyMatrices(rootMatrix, matrixForTransform(node.transform)),
          warnings,
          `<${node.type}>`,
        ),
      }
    }
  }

  if (stylesheet.kept.length > 0) {
    // `@keyframes` and the other rules stay; nothing in them may load (Import safety)
    const sheet = sanitizeCss(context.keptCss)
    if (sheet.stripped)
      pushWarning(
        warnings,
        'Parts of the stylesheet that load from outside the file, such as a linked font, were removed.',
        'io.svg.cssStripped',
      )
    const css = sheet.css
    preservation.head.push(`<style>${css.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</style>`)
  }
  if (stylesheet.unsupported.length > 0) {
    const selectors = selectorList(stylesheet.unsupported)
    pushWarning(
      warnings,
      `Unsupported CSS rules were kept as a stylesheet: ${selectors}.`,
      'io.svg.cssUnsupported',
      { selectors },
    )
  }
  if (context.foreignCount > 0) {
    pushWarning(
      warnings,
      `${context.foreignCount} element(s) the editor cannot model were preserved as foreign layers.`,
      'io.svg.foreignPreserved',
      { count: context.foreignCount },
    )
  }
  if (context.hoistedCount > 0) {
    pushWarning(
      warnings,
      `${context.hoistedCount} definition(s) were moved into <defs>.`,
      'io.svg.definitionHoisted',
      { count: context.hoistedCount },
    )
  }
  if (preservation.stripped.has('io.svg.scriptStripped')) {
    pushWarning(
      warnings,
      'Scripts and event handlers were removed from the imported markup.',
      'io.svg.scriptStripped',
    )
  }
  if (preservation.stripped.has('io.svg.outsideStripped')) {
    pushWarning(
      warnings,
      'Parts of the drawing that load from outside the file, such as a picture named in a style, were removed.',
      'io.svg.outsideStripped',
    )
  }
  if (preservation.scriptPreserved) {
    pushWarning(
      warnings,
      'A root-level <script> element was kept in the document header; it is not run in the editor.',
      'io.svg.scriptPreserved',
    )
  }

  return {
    project: {
      schema: 1,
      id: crypto.randomUUID(),
      name:
        root.getAttribute('data-name')?.trim() || root.getAttribute('id')?.trim() || 'Imported SVG',
      width: size.width,
      height: size.height,
      background,
      fps: 30,
      duration: 3000,
      nodes: context.nodes,
      rootIds,
      tracks: [],
      preserved: {
        rootAttributes: { ...rootAttributes, ...rootSizeAttributes(root, size) },
        head: preservation.head,
        defs: preservation.defs.join(''),
      },
    },
    warnings: warnings.legacy,
    warningMessages: warnings.messages,
  }
}
