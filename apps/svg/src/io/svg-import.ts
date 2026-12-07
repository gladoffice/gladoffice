// SPDX-License-Identifier: Apache-2.0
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
  clamp,
  matrixForTransform,
  multiplyMatrices,
} from '../model/geometry'
import {
  SWATCH_ATTR,
  type Paint,
  type Project,
  type SceneNode,
  type Transform,
  type Vec2,
} from '../model/types'
import {
  mapImportedBlends,
  mapImportedClips,
  mapImportedFilters,
  mapImportedMarkers,
} from './svg-import-effects'
import { parseStyleSheet, resolveMatchedStyle, type CssRule } from './svg-css'
import { shapeFromPath } from './shape-file'
import { NO_BACKGROUND } from '../model/background'
import { BACKGROUND_ATTRIBUTE, fallbackLayerName } from './svg-serialization'
import { arcFromPath, PX } from './svg-arc'
import {
  SVG_NAMESPACE,
  collectRootAttributes,
  createPreservationContext,
  foreignNodeFromElement,
  isSafeImageHref,
  sanitizeCss,
  isDefinitionElement,
  isNonRenderingChild,
  isPreservedHeadElement,
  isSvgElement,
  isUnsafeAttribute,
  preserveDefinition,
  preserveHeadElement,
  preservedChildrenOf,
} from './svg-preserve'
import {
  SUPPORTED_ELEMENTS,
  MAPPED_PROPERTIES,
  ELEMENT_ATTRIBUTES,
  GEOMETRY_PROPERTIES,
  COMPLEX_TSPAN_ATTRIBUTES,
  GRADIENT_ATTRIBUTES,
  RADIAL_GRADIENT_ATTRIBUTES,
  STOP_ATTRIBUTES,
  NUMBER_PATTERN,
  URL_REFERENCE,
  XML_NAME,
  type SvgImportOptions,
  type WarningList,
  createWarningList,
  pushWarning,
  type StyleState,
  type GradientDefinition,
  type Bounds,
  type ImportContext,
  DEFAULT_STYLE,
  translation,
  parseTransform,
  exportedTransform,
  transformFromMatrix,
  lengthValue,
  numeric,
  parseColor,
  normalizeColor,
  inlineDeclarations,
  elementDeclarations,
  propertyValue,
  readStyle,
  parseOffset,
  hasOnlyAttributes,
  gradientPaint,
  STROKE_PARTS,
  strokeFromStyle,
  withKeptStroke,
} from './svg-import-style'

/**
 * Reads a `<linearGradient>` or `<radialGradient>` the model can represent. Anything
 * richer (gradientTransform, `xlink:href` chains, spreadMethod, `fr`) returns false and
 * stays in `preserved.defs` instead.
 */
function readGradient(element: Element, context: ImportContext): boolean {
  const radial = isSvgElement(element, 'radialGradient')
  if (!radial && !isSvgElement(element, 'linearGradient')) return false
  const id = element.getAttribute('id')?.trim()
  const allowed = radial ? RADIAL_GRADIENT_ATTRIBUTES : GRADIENT_ATTRIBUTES
  if (!id || !hasOnlyAttributes(element, allowed)) return false
  // a radius of 0 or less paints no circle the model can hold
  const r = element.getAttribute('r') ?? '50%'
  if (radial && !(Number.parseFloat(r) > 0)) return false
  const unitsValue = element.getAttribute('gradientUnits')
  if (unitsValue !== null && unitsValue !== 'userSpaceOnUse' && unitsValue !== 'objectBoundingBox')
    return false

  const stops: GradientDefinition['stops'] = []
  for (const child of Array.from(element.children)) {
    if (!isSvgElement(child, 'stop') || !hasOnlyAttributes(child, STOP_ATTRIBUTES)) return false
    const inline = new Map<string, string>()
    for (const [property, value] of Object.entries(
      inlineDeclarations(child, context.warnings).declarations,
    )) {
      if (property !== 'stop-color' && property !== 'stop-opacity') return false
      inline.set(property, value)
    }
    const colorValue = inline.get('stop-color') ?? child.getAttribute('stop-color') ?? '#000000'
    const opacityValue = inline.get('stop-opacity') ?? child.getAttribute('stop-opacity')
    stops.push({
      offset: parseOffset(child.getAttribute('offset')),
      color: normalizeColor(colorValue, context.warnings, `gradient #${id}`),
      opacity:
        opacityValue === null || opacityValue === undefined
          ? 1
          : clamp(numeric(opacityValue, 1, context.warnings, `gradient #${id} stop-opacity`)),
      ...(child.hasAttribute(SWATCH_ATTR) ? { swatch: child.getAttribute(SWATCH_ATTR)! } : {}),
    })
  }

  const cx = element.getAttribute('cx') ?? '50%'
  const cy = element.getAttribute('cy') ?? '50%'
  context.gradients.set(id, {
    units: unitsValue === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox',
    ...(radial
      ? {
          type: 'radial' as const,
          cx,
          cy,
          r,
          fx: element.getAttribute('fx') ?? cx,
          fy: element.getAttribute('fy') ?? cy,
        }
      : {
          type: 'linear' as const,
          x1: element.getAttribute('x1') ?? '0%',
          y1: element.getAttribute('y1') ?? '0%',
          x2: element.getAttribute('x2') ?? '100%',
          y2: element.getAttribute('y2') ?? '0%',
        }),
    stops:
      stops.length > 0
        ? stops.sort((a, b) => a.offset - b.offset)
        : [
            { offset: 0, color: '#000000', opacity: 1 },
            { offset: 1, color: '#000000', opacity: 1 },
          ],
  })
  return true
}

function readGradients(root: Element, context: ImportContext): void {
  for (const container of Array.from(root.getElementsByTagName('*'))) {
    if (!isSvgElement(container, 'defs')) continue
    for (const definition of Array.from(container.children)) {
      if (readGradient(definition, context)) context.mappedGradients.add(definition)
    }
  }
}

function paintFromValue(
  value: string,
  bounds: Bounds,
  context: ImportContext,
  label: string,
): Paint {
  if (value.trim().toLowerCase() === 'none') return { kind: 'none' }
  const reference = value.trim().match(URL_REFERENCE)
  if (reference) {
    const gradient = context.gradients.get(reference[1])
    if (gradient) context.usedGradients.add(reference[1])
    if (!gradient) {
      // Unmappable references stay in `attrs`; only dangling ones are worth a warning.
      if (!context.documentIds.has(reference[1])) {
        pushWarning(
          context.warnings,
          `Missing linear gradient #${reference[1]} referenced by ${label}; used none.`,
          'io.svg.missingGradient',
          { id: reference[1], label },
        )
      }
      return { kind: 'none' }
    }
    return gradientPaint(gradient, bounds, context.viewport)
  }
  // `currentColor`, `context-fill` and friends have no model equivalent: the paint
  // stays neutral and the original value is kept in `attrs` (see `preservedPaint`).
  const color = parseColor(value)
  return color === null ? { kind: 'none' } : { kind: 'solid', color }
}

function paintAndStroke(style: StyleState, bounds: Bounds, context: ImportContext, label: string) {
  const fill = paintFromValue(style.fill, bounds, context, `${label} fill`)
  const strokePaint = paintFromValue(style.stroke, bounds, context, `${label} stroke`)
  const stroke = strokePaint.kind === 'none' ? null : strokeFromStyle(strokePaint, style)
  return { fill, stroke }
}

/**
 * A paint the model cannot represent keeps its value in `attrs`: the resolved one, own or
 * inherited, so a layer never depends on its group for it (svg-editor.md, Kept paints).
 */
function preservedPaint(value: string, context: ImportContext): string | null {
  const lower = value.toLowerCase()
  if (lower === 'none' || lower === 'inherit') return null
  const reference = value.match(URL_REFERENCE)
  if (reference) return context.gradients.has(reference[1]) ? null : value
  return parseColor(value) === null ? value : null
}

/** Every attribute and declaration the importer could not map, kept verbatim. */
function collectAttrs(
  element: Element,
  declarations: Map<string, string>,
  geometry: Set<string>,
  context: ImportContext,
  resolved: StyleState,
): Record<string, string> | undefined {
  const attrs: Record<string, string> = {}
  // Declarations whose property is not a valid XML name (`-inkscape-…`) cannot become
  // attributes, so they are kept as a `style` remainder instead.
  const style: string[] = []
  // `attrs` is spread onto the canvas element, so it is sanitised like markup.
  const keep = (name: string, value: string) => {
    if (isUnsafeAttribute(name, value, element.localName))
      context.preservation.scriptStripped = true
    else attrs[name] = value
  }
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name
    if (name === 'style' || name === 'data-name') continue
    if (geometry.has(name) || GEOMETRY_PROPERTIES.has(name) || MAPPED_PROPERTIES.has(name)) continue
    keep(name, attribute.value)
  }
  for (const [property, value] of declarations) {
    if (
      geometry.has(property) ||
      GEOMETRY_PROPERTIES.has(property) ||
      MAPPED_PROPERTIES.has(property)
    )
      continue
    if (!XML_NAME.test(property)) style.push(`${property}:${value}`)
    else keep(property, value)
  }
  const display = propertyValue(element, declarations, 'display')
  if (display !== null && display.trim() !== 'none') keep('display', display)
  for (const name of ['fill', 'stroke'] as const) {
    const paint = preservedPaint(resolved[name], context)
    if (paint !== null) keep(name, paint)
  }
  const usesColor = [attrs.fill, attrs.stroke].some((paint) => /currentcolor/i.test(paint ?? ''))
  if (usesColor && attrs.color === undefined && resolved.color) keep('color', resolved.color)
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

/**
 * Definitions are serialised once the whole tree is known: a gradient the model
 * took over is dropped here, an unreferenced one is preserved like any other
 * definition.
 */
function finalizeDefinitions(context: ImportContext): void {
  for (const definition of context.definitions) {
    const id = definition.getAttribute('id') ?? ''
    if (context.mappedGradients.has(definition) && context.usedGradients.has(id)) continue
    preserveDefinition(context.preservation, definition)
  }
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
function importElements(element: Element, style: StyleState, context: ImportContext): string[] {
  if (isBoneWrapper(element) && !context.boneGroups) return importChildren(element, style, context)
  const id = importElement(element, style, context)
  if (id && isBoneWrapper(element)) attachBoneGroup(element, id, context)
  return id ? [id] : []
}

function importChildren(parent: Element, style: StyleState, context: ImportContext): string[] {
  const ids: string[] = []
  for (const child of Array.from(parent.children)) {
    if (isNonRenderingChild(child)) continue
    ids.push(...importElements(child, style, context))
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
 * same rule `attrs.style` follows.
 */
function bakeElementStyle(element: Element, context: ImportContext, quiet: WarningList): void {
  const geometry = bakedGeometryExceptions(element, context)
  const inline = inlineDeclarations(element, quiet).declarations
  const remainder: string[] = []
  const matched = resolveMatchedStyle(element, context.cssRules).declarations
  for (const [property, value] of Object.entries(matched)) {
    if (property in inline || NEVER_BAKED.has(property)) continue
    if (geometry && (geometry.has(property) || GEOMETRY_PROPERTIES.has(property))) continue
    if (isUnsafeAttribute(property, value)) context.preservation.scriptStripped = true
    else if (XML_NAME.test(property)) element.setAttribute(property, value)
    else remainder.push(`${property}:${value}`)
  }
  if (remainder.length > 0) {
    const existing = (element.getAttribute('style') ?? '').trim().replace(/;$/, '').trim()
    element.setAttribute('style', [existing, ...remainder].filter(Boolean).join(';'))
  }
}

function bakeElementTree(element: Element, context: ImportContext, quiet: WarningList): void {
  // A <style> is consumed by `collectStyleSheets` and a <script> never survives the
  // import, so neither is styled; the markup inside a <foreignObject> keeps its own
  // stylesheet (`collectStyleSheets` leaves it alone) and is not touched either.
  if (element.localName === 'script' || element.localName === 'style') return
  if (element.namespaceURI === SVG_NAMESPACE) bakeElementStyle(element, context, quiet)
  if (isSvgElement(element, 'foreignObject')) return
  for (const child of Array.from(element.children)) bakeElementTree(child, context, quiet)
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
function bakeStyleSheet(context: ImportContext): void {
  if (context.cssRules.length === 0) return
  // A malformed inline style is reported when the element is imported; parsing it
  // here as well must not report it twice.
  bakeElementTree(context.preservation.root, context, createWarningList())
}

function importElement(
  element: Element,
  inherited: StyleState,
  context: ImportContext,
): string | null {
  // Namespace-agnostic: an `<h:script>` in the content tree is dropped like an SVG one.
  if (element.localName === 'script') {
    context.preservation.scriptStripped = true
    return null
  }
  if (isDefinitionElement(element)) {
    hoistDefinition(element, context)
    return null
  }

  const tag = element.localName
  const modelled = isModelledElement(element)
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

  if (tag === 'g') {
    const children = importChildren(element, style, context)
    const paint = paintAndStroke(
      style,
      { x: 0, y: 0, width: context.viewport.width, height: context.viewport.height },
      context,
      '<g>',
    )
    // stroke parts without a paint hold for the kept markup inside (Kept paints, Inheritance)
    const setsParts = STROKE_PARTS.some((name) => propertyValue(element, declarations, name))
    const group = createGroup({
      ...common,
      children,
      transform: transformFor(element, { x: 0, y: 0 }, context),
      ...paint,
      ...(!paint.stroke && !attrs?.stroke && setsParts
        ? { stroke: strokeFromStyle({ kind: 'none' }, style) }
        : {}),
    })
    return register(withKeptStroke(group, style), context)
  }

  reportUnsupportedChildren(element, context)
  let node: SceneNode
  if (tag === 'rect') {
    const width = Math.max(
      0,
      numeric(element.getAttribute('width'), 0, context.warnings, '<rect> width'),
    )
    const height = Math.max(
      0,
      numeric(element.getAttribute('height'), 0, context.warnings, '<rect> height'),
    )
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<rect> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<rect> y')
    const bounds = { x: 0, y: 0, width, height }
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
      transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(style, bounds, context, '<rect>'),
    })
  } else if (tag === 'ellipse' || tag === 'circle') {
    const rx = Math.max(
      0,
      numeric(
        element.getAttribute(tag === 'circle' ? 'r' : 'rx'),
        0,
        context.warnings,
        `<${tag}> radius`,
      ),
    )
    const ry =
      tag === 'circle'
        ? rx
        : Math.max(0, numeric(element.getAttribute('ry'), 0, context.warnings, '<ellipse> ry'))
    const cx = numeric(element.getAttribute('cx'), 0, context.warnings, `<${tag}> cx`)
    const cy = numeric(element.getAttribute('cy'), 0, context.warnings, `<${tag}> cy`)
    const bounds = { x: -rx, y: -ry, width: rx * 2, height: ry * 2 }
    node = createEllipse({
      ...common,
      rx,
      ry,
      transform: transformFor(element, { x: cx, y: cy }, context),
      ...paintAndStroke(style, bounds, context, `<${tag}>`),
    })
  } else if (tag === 'line') {
    const x1 = numeric(element.getAttribute('x1'), 0, context.warnings, '<line> x1')
    const y1 = numeric(element.getAttribute('y1'), 0, context.warnings, '<line> y1')
    const x2 = numeric(element.getAttribute('x2'), 0, context.warnings, '<line> x2') - x1
    const y2 = numeric(element.getAttribute('y2'), 0, context.warnings, '<line> y2') - y1
    const bounds = boundsForPoints([
      { x: 0, y: 0 },
      { x: x2, y: y2 },
    ])
    node = createLine({
      ...common,
      x2,
      y2,
      transform: transformFor(element, { x: x1, y: y1 }, context),
      ...paintAndStroke(style, bounds, context, '<line>'),
    })
  } else if (tag === 'polyline' || tag === 'polygon') {
    const points = pointsFromAttribute(element.getAttribute('points'), context.warnings, `<${tag}>`)
    node = createPolygon({
      ...common,
      points,
      closed: tag === 'polygon',
      transform: transformFor(element, { x: 0, y: 0 }, context),
      ...paintAndStroke(style, boundsForPoints(points), context, `<${tag}>`),
    })
  } else if (tag === 'path' && arcFromPath(element)) {
    // a partial ellipse written by the editor (docs/spec/svg-editor.md, Shape handles)
    const { centre, ellipse, bounds } = arcFromPath(element)!
    node = createEllipse({
      ...common,
      name: elementName(element, fallbackLayerName('ellipse')),
      ...ellipse,
      transform: transformFor(element, centre, context),
      ...paintAndStroke(style, bounds, context, '<path>'),
    })
  } else if (tag === 'path') {
    const d = element.getAttribute('d') ?? ''
    const pathNumbers = (d.match(NUMBER_PATTERN) ?? []).map(Number)
    const approximatePoints: Vec2[] = []
    for (let index = 0; index + 1 < pathNumbers.length; index += 2) {
      approximatePoints.push({ x: pathNumbers[index], y: pathNumbers[index + 1] })
    }
    node = createPath({
      ...common,
      d,
      transform: transformFor(element, { x: 0, y: 0 }, context),
      ...paintAndStroke(style, boundsForPoints(approximatePoints), context, '<path>'),
    })
  } else if (tag === 'text') {
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<text> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<text> y')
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
      transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(
        style,
        { x: startX, y: -style.fontSize, width: estimatedWidth, height: style.fontSize },
        context,
        '<text>',
      ),
    })
  } else {
    const width = Math.max(
      0,
      numeric(element.getAttribute('width'), 0, context.warnings, '<image> width'),
    )
    const height = Math.max(
      0,
      numeric(element.getAttribute('height'), 0, context.warnings, '<image> height'),
    )
    const x = numeric(element.getAttribute('x'), 0, context.warnings, '<image> x')
    const y = numeric(element.getAttribute('y'), 0, context.warnings, '<image> y')
    // a picture from another site is not loaded (docs/spec/svg-editor.md, Import safety)
    const source = element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? ''
    const href = isSafeImageHref(source) ? source : ''
    if (href !== source) context.preservation.scriptStripped = true
    node = createImage({
      ...common,
      width,
      height,
      href,
      transform: transformFor(element, { x, y }, context),
      ...paintAndStroke(style, { x: 0, y: 0, width, height }, context, '<image>'),
    })
  }
  return register(shapeFromPath(withKeptStroke(node, style)), context)
}

/** CSS px per physical unit, 96 to the inch, as a browser draws them */
/** the root's width or height in CSS px: physical units converted, px and plain numbers as they are */
function rootLength(
  value: string | null,
  fallback: number,
  warnings: WarningList,
  label: string,
): number {
  const unit = /(in|cm|mm|pt|pc)$/i.exec(value?.trim() ?? '')?.[1]?.toLowerCase()
  const n = numeric(value, fallback, warnings, label)
  return unit && Number.isFinite(Number.parseFloat(value!)) ? n * PX[unit]! : n
}

function readSize(root: Element, warnings: WarningList) {
  const viewBoxValues = (root.getAttribute('viewBox')?.match(NUMBER_PATTERN) ?? []).map(Number)
  if (viewBoxValues.length === 4 && viewBoxValues[2] > 0 && viewBoxValues[3] > 0) {
    return {
      width: viewBoxValues[2],
      height: viewBoxValues[3],
      minX: viewBoxValues[0],
      minY: viewBoxValues[1],
    }
  }
  if (root.hasAttribute('viewBox'))
    pushWarning(
      warnings,
      'Invalid SVG viewBox; used width and height instead.',
      'io.svg.invalidViewBox',
    )
  const width = rootLength(root.getAttribute('width'), 800, warnings, '<svg> width')
  const height = rootLength(root.getAttribute('height'), 600, warnings, '<svg> height')
  return {
    width: width > 0 ? width : 800,
    height: height > 0 ? height : 600,
    minX: 0,
    minY: 0,
  }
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
function collectStyleSheets(root: Element): { rules: CssRule[]; unsupported: string[] } {
  const rules: CssRule[] = []
  const unsupported: string[] = []
  for (const style of Array.from(root.getElementsByTagName('style'))) {
    if (hasForeignObjectAncestor(style)) continue
    const sheet = parseStyleSheet(style.textContent ?? '')
    for (const rule of sheet.rules) rules.push({ ...rule, order: rules.length })
    unsupported.push(...sheet.unsupported)
    style.remove()
  }
  return { rules, unsupported }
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

/** Parse a static SVG document into the editor's scene graph. */
export function importSvg(
  svgText: string,
  options: SvgImportOptions = {},
): {
  project: Project
  warnings: string[]
  warningMessages: TranslationMessage[]
} {
  const document = new DOMParser().parseFromString(trustedHtml(svgText), 'image/svg+xml')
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
    definitions: [],
    documentIds: collectDocumentIds(root),
    nextLayerId: 0,
    cssRules: stylesheet.rules,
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
  bakeStyleSheet(context)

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
      rootIds.push(...importElements(child, rootStyle, context))
    }
  }

  mapImportedClips(context, (element) => importElement(element, DEFAULT_STYLE, context))
  mapImportedFilters(context)
  mapImportedBlends(context)
  mapImportedMarkers(context)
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

  if (stylesheet.unsupported.length > 0) {
    // `@keyframes` and the other rules stay; nothing in them may load (Import safety)
    const sheet = sanitizeCss(stylesheet.unsupported.join('\n'))
    if (sheet.stripped) preservation.scriptStripped = true
    const css = sheet.css
    preservation.head.push(`<style>${css.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</style>`)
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
  if (preservation.scriptStripped) {
    pushWarning(
      warnings,
      'Scripts and event handlers were removed from the imported markup.',
      'io.svg.scriptStripped',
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
        rootAttributes,
        head: preservation.head,
        defs: preservation.defs.join(''),
      },
    },
    warnings: warnings.legacy,
    warningMessages: warnings.messages,
  }
}
