// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a plain SVG: filters the model can hold become a layer's `blur` and `shadow`
 * (docs/spec/svg-effects.md, Filters). Anything else stays verbatim, as before.
 */
import { clampBlur, isBlendMode, normalizeShadow } from '../model/effects'
import { isMarkerKind, MARKER_ATTRIBUTE } from '../model/markers'
import { isMaskMode, isMaskRegion, type MaskMode } from '../model/clip'
import type { DropShadow, SceneNode } from '../model/types'
import { elementIds, idsIn, renameCssIds, renameNodeIds } from './render-ids'
import { isSvgElement, preserveDefinition } from './svg-preserve'
import { keepsPreservedPaint } from './svg-serialization'
import { viewportLength } from './svg-arc'
import {
  DEFAULT_STYLE,
  elementDeclarations,
  parseColor,
  propertyValue,
  URL_REFERENCE,
  type ImportContext,
} from './svg-import-style'

type Effects = { blur?: number; shadow?: DropShadow }

const FILTER_ATTRIBUTES = new Set([
  'id',
  'x',
  'y',
  'width',
  'height',
  'filterUnits',
  'color-interpolation-filters',
])
const BLUR_ATTRIBUTES = new Set(['in', 'stdDeviation', 'result'])
const SHADOW_ATTRIBUTES = new Set([
  'in',
  'dx',
  'dy',
  'stdDeviation',
  'flood-color',
  'flood-opacity',
  'result',
])

const only = (element: Element, allowed: Set<string>) =>
  Array.from(element.attributes).every((attribute) => allowed.has(attribute.name))

/** One `stdDeviation` (or two equal ones), else null. */
function deviation(element: Element): number | null {
  const parts = (element.getAttribute('stdDeviation') ?? '0')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (parts.length > 2 || parts.some((part) => !Number.isFinite(part) || part < 0)) return null
  if (parts.length === 2 && parts[0] !== parts[1]) return null
  return parts[0]
}

const fromSource = (element: Element, input: string | null = null) => {
  const value = element.getAttribute('in')
  return value === null || value === 'SourceGraphic' || (input !== null && value === input)
}

function readBlur(element: Element): number | null {
  if (!isSvgElement(element, 'feGaussianBlur') || !only(element, BLUR_ATTRIBUTES)) return null
  if (!fromSource(element)) return null
  return deviation(element)
}

function readShadow(element: Element, input: string | null): DropShadow | null {
  if (!isSvgElement(element, 'feDropShadow') || !only(element, SHADOW_ATTRIBUTES)) return null
  if (!fromSource(element, input)) return null
  const blur = deviation(element)
  const color = parseColor(element.getAttribute('flood-color') ?? 'black')
  const dx = Number(element.getAttribute('dx') ?? 2)
  const dy = Number(element.getAttribute('dy') ?? 2)
  const opacity = Number(element.getAttribute('flood-opacity') ?? 1)
  if (blur === null || !color?.startsWith('#')) return null
  if (![dx, dy, opacity].every(Number.isFinite)) return null
  return normalizeShadow({ x: dx, y: dy, blur, color, opacity })
}

/** The blur and shadow a `<filter>` holds, or null when the model cannot hold it exactly. */
export function effectsOfFilter(filter: Element): Effects | null {
  if (!isSvgElement(filter, 'filter') || !only(filter, FILTER_ATTRIBUTES)) return null
  const interpolation = filter.getAttribute('color-interpolation-filters')
  if (interpolation !== null && interpolation !== 'linearRGB') return null
  const steps = Array.from(filter.children)
  if (steps.length === 1) {
    const blur = readBlur(steps[0])
    if (blur !== null) return blur > 0 ? { blur: clampBlur(blur) } : {}
    const shadow = readShadow(steps[0], null)
    return shadow ? { shadow } : null
  }
  if (steps.length !== 2) return null
  const blur = readBlur(steps[0])
  const shadow = readShadow(steps[1], steps[0].getAttribute('result'))
  if (blur === null || !shadow) return null
  return { ...(blur > 0 ? { blur: clampBlur(blur) } : {}), shadow }
}

/** How many elements of the document name `id`. */
function referenceCount(root: Element, id: string): number {
  let count = 0
  for (const element of Array.from(root.getElementsByTagName('*'))) {
    if (elementIds(element).used.has(id)) count += 1
  }
  return count
}

/**
 * Turns every layer's `filter="url(#id)"` that maps exactly into `blur` and `shadow`.
 * Runs before the definitions are preserved.
 */
export function mapImportedFilters(context: ImportContext): void {
  const filters = new Map<string, Element>()
  for (const definition of context.definitions) {
    const id = definition.getAttribute('id')
    if (id && isSvgElement(definition, 'filter')) filters.set(id, definition)
  }
  if (filters.size === 0) return
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    const id = node.attrs?.filter?.trim().match(URL_REFERENCE)?.[1]
    const filter = id ? filters.get(id) : undefined
    const effects = filter ? effectsOfFilter(filter) : null
    if (!filter || !effects) continue
    const { filter: _kept, ...attrs } = node.attrs!
    const next = { ...node, ...effects } as SceneNode
    if (Object.keys(attrs).length > 0) next.attrs = attrs
    else delete next.attrs
    context.nodes[nodeId] = next
    context.takenOver.add(filter)
  }
}

const CLIP_SHAPES = new Set(['rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path'])

/** The one shape of a `<clipPath>` a clipping group can hold, else null. */
function clipShapeElement(clipPath: Element): Element | null {
  if (!isSvgElement(clipPath, 'clipPath')) return null
  if (!only(clipPath, new Set(['id', 'clipPathUnits']))) return null
  const units = clipPath.getAttribute('clipPathUnits')
  if (units !== null && units !== 'userSpaceOnUse') return null
  const shapes = Array.from(clipPath.children)
  const shape = shapes[0]
  if (
    shapes.length !== 1 ||
    !CLIP_SHAPES.has(shape.localName) ||
    !isSvgElement(shape, shape.localName)
  )
    return null
  return shape.hasAttribute('clip-path') || /clip-path/.test(shape.getAttribute('style') ?? '')
    ? null
    : shape
}

/**
 * Turns every `<g clip-path="url(#id)">` whose `<clipPath>` holds one plain shape into a
 * clipping group with that shape on top (docs/spec/svg-effects.md, Clipping), when every
 * reference to that clip is such a group; the `<clipPath>` then leaves the definitions.
 * `importShape` imports an element as a layer and returns its id.
 */
export function mapImportedClips(
  context: ImportContext,
  importShape: (element: Element) => string | null,
): void {
  const clips = new Map<string, Element>()
  for (const definition of context.definitions) {
    const id = definition.getAttribute('id')
    if (id && isSvgElement(definition, 'clipPath')) clips.set(id, definition)
  }
  if (clips.size === 0) return
  const groups = new Map<string, string[]>()
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    const id = node.attrs?.['clip-path']?.trim().match(URL_REFERENCE)?.[1]
    if (node.type !== 'group' || !id || !clips.has(id)) continue
    groups.set(id, [...(groups.get(id) ?? []), nodeId])
  }
  const root = context.preservation.root
  for (const [id, nodeIds] of groups) {
    const clipPath = clips.get(id)!
    const shape = clipShapeElement(clipPath)
    // a clip shared with anything but such groups stays verbatim everywhere
    if (!shape || referenceCount(root, id) !== nodeIds.length) continue
    for (const [index, nodeId] of nodeIds.entries()) {
      const copy = shape.cloneNode(true) as Element
      context.matched.set(copy, context.matched.get(shape) ?? [])
      // one layer keeps the shape's id; the copies in other groups get their own
      if (index > 0) copy.removeAttribute('id')
      const shapeId = importShape(copy)
      const group = context.nodes[nodeId]
      if (!shapeId || group.type !== 'group') continue
      const { 'clip-path': _clip, ...attrs } = group.attrs ?? {}
      const next = { ...group, children: [...group.children, shapeId], clip: true as const }
      if (Object.keys(attrs).length > 0) next.attrs = attrs
      else delete next.attrs
      context.nodes[nodeId] = next
    }
    context.takenOver.add(clipPath)
  }
}

const MASK_ATTRIBUTES = new Set(['id', 'mask-type', 'style', 'maskContentUnits'])
const MASK_AND_REGION = new Set([...MASK_ATTRIBUTES, 'maskUnits', 'x', 'y', 'width', 'height'])

/** A `<mask>`'s mode when the model can hold it (the default region or ours), else null. */
function maskMode(mask: Element): MaskMode | null {
  if (!isSvgElement(mask, 'mask')) return null
  const ours = isMaskRegion((name) => mask.getAttribute(name))
  if (!only(mask, ours ? MASK_AND_REGION : MASK_ATTRIBUTES)) return null
  if ((mask.getAttribute('maskContentUnits') ?? 'userSpaceOnUse') !== 'userSpaceOnUse') return null
  const style = mask.getAttribute('style')
  const declared = style?.match(/^\s*mask-type\s*:\s*(alpha|luminance)\s*;?\s*$/)?.[1]
  if (style && !declared) return null
  const mode = declared ?? mask.getAttribute('mask-type') ?? 'luminance'
  return mask.children.length > 0 && isMaskMode(mode) ? mode : null
}

/** The presentation attributes a mask's content takes from the elements around the mask. */
const INHERITED = (
  'clip-rule color color-interpolation color-interpolation-filters direction fill fill-opacity ' +
  'fill-rule font-family font-size font-size-adjust font-stretch font-style font-variant ' +
  'font-weight image-rendering letter-spacing marker-end marker-mid marker-start paint-order ' +
  'shape-rendering stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin ' +
  'stroke-miterlimit stroke-opacity stroke-width text-anchor text-rendering visibility ' +
  'white-space word-spacing writing-mode'
).split(' ')

/**
 * Writes what a mask inherits onto the mask itself: it is drawn from `<defs>`, on the canvas
 * without the root's styles. A mask with styles of its own then stays verbatim, as a layer
 * holds only some of them.
 */
function takeInherited(mask: Element, context: ImportContext): void {
  const around: Element[] = []
  for (let at = mask.parentElement; at; at = at.parentElement) around.unshift(at)
  const says = (value: string | null) => value !== null && value.trim().toLowerCase() !== 'inherit'
  const inherited = new Map<string, string>()
  for (const element of around) {
    const declarations = elementDeclarations(element, context)
    for (const name of INHERITED) {
      const value = propertyValue(element, declarations, name)
      if (!says(value)) continue
      const relative = name === 'font-size'
      inherited.set(name, relative ? fontSizeIn(value!, inherited.get(name)) : value!)
    }
  }
  const own = elementDeclarations(mask, context)
  for (const [name, value] of inherited) {
    if (!says(mask.getAttribute(name))) mask.setAttribute(name, value)
    // a later declaration wins
    if (own.has(name) && !says(own.get(name)!))
      mask.setAttribute('style', `${mask.getAttribute('style') ?? ''};${name}:${value}`)
  }
}

/** A font size in px, as em and % would count again on the mask; a keyword as it is. */
function fontSizeIn(value: string, around: string | undefined): string {
  const fontSize = Number(around) || DEFAULT_STYLE.fontSize
  const size = viewportLength(value, { width: fontSize, height: fontSize, fontSize }, 'x')
  return Number.isFinite(size) ? String(size) : value
}

/**
 * Turns a `<g mask="url(#id)">` whose `<mask>` the model can hold into a masked
 * group with the mask's content on top, one layer or a group of them (docs/spec/svg-effects.md,
 * Opacity masks); the `<mask>` then leaves the definitions. The content is imported as any
 * layer. Only a mask with that one reference: a copy for each of many groups would let a small
 * file grow without a limit.
 */
export function* mapImportedMasks(
  context: ImportContext,
  importLayer: (element: Element) => Generator<void, string | null>,
): Generator<void, void> {
  const masks = new Map<string, Element>()
  for (const definition of context.definitions) {
    if (!isSvgElement(definition, 'mask')) continue
    takeInherited(definition, context)
    const id = definition.getAttribute('id')
    if (id && maskMode(definition)) masks.set(id, definition)
  }
  if (masks.size === 0) return
  const root = context.preservation.root
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    const id = node.attrs?.mask?.trim().match(URL_REFERENCE)?.[1]
    const mask = id ? masks.get(id) : undefined
    // a clipping group's top layer is its shape, so its mask stays an attribute
    if (node.type !== 'group' || node.clip || !id || !mask) continue
    // an empty group's mask would be its only layer, which is drawn (`maskLayerOf`)
    if (node.children.length === 0) continue
    if (referenceCount(root, id) !== 1) continue
    const content = mask.ownerDocument.createElementNS(mask.namespaceURI, 'g')
    for (const child of Array.from(mask.children)) content.append(child.cloneNode(true))
    const layerId = yield* importLayer(
      content.children.length === 1 ? content.firstElementChild! : content,
    )
    if (!layerId) continue
    const { mask: _mask, ...attrs } = node.attrs!
    const next = { ...node, children: [...node.children, layerId], mask: maskMode(mask)! }
    if (Object.keys(attrs).length > 0) next.attrs = attrs
    else delete next.attrs
    context.nodes[nodeId] = next
    context.takenOver.add(mask)
  }
}

/**
 * A layer's `mix-blend-mode` (attribute or style) becomes its blend mode
 * (docs/spec/svg-effects.md, Blend modes); `normal` is dropped, an unknown value stays kept.
 */
export function mapImportedBlends(context: ImportContext): void {
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    const value = node.attrs?.['mix-blend-mode']?.trim().toLowerCase()
    if (value === undefined || (value !== 'normal' && !isBlendMode(value))) continue
    const { 'mix-blend-mode': _blend, ...attrs } = node.attrs!
    const next = { ...node, ...(value === 'normal' ? {} : { blend: value }) } as SceneNode
    if (Object.keys(attrs).length > 0) next.attrs = attrs
    else delete next.attrs
    context.nodes[nodeId] = next
  }
}

/**
 * A `marker-start` or `marker-end` that names a marker this editor wrote (it carries
 * `data-gladoffice-marker`) becomes the layer's marker (docs/spec/svg-effects.md, Markers).
 * Markers from other tools stay verbatim, as does any beside a kept stroke paint, where the
 * model draws none (`drawnMarkers`).
 */
export function mapImportedMarkers(context: ImportContext): void {
  const markers = new Map<string, Element>()
  for (const definition of context.definitions) {
    const id = definition.getAttribute('id')
    if (
      id &&
      isSvgElement(definition, 'marker') &&
      isMarkerKind(definition.getAttribute(MARKER_ATTRIBUTE))
    )
      markers.set(id, definition)
  }
  if (markers.size === 0) return
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    if (node.type !== 'line' && node.type !== 'path' && node.type !== 'polygon') continue
    if (keepsPreservedPaint(node, 'stroke')) continue
    let next: SceneNode = node
    for (const [attribute, field] of [
      ['marker-start', 'markerStart'],
      ['marker-end', 'markerEnd'],
    ] as const) {
      const id = next.attrs?.[attribute]?.trim().match(URL_REFERENCE)?.[1]
      const marker = id ? markers.get(id) : undefined
      if (!marker) continue
      const { [attribute]: _kept, ...attrs } = next.attrs!
      next = { ...next, [field]: marker.getAttribute(MARKER_ATTRIBUTE), attrs } as SceneNode
      if (Object.keys(attrs).length === 0) delete next.attrs
      context.takenOver.add(marker)
    }
    context.nodes[nodeId] = next
  }
}

/**
 * Definitions are serialised once the whole tree is known: a gradient, filter, clip or
 * marker the model took over is dropped here unless something kept as it is still names it
 * (a mask, a pattern, kept markup, the kept stylesheet); an unreferenced one is preserved
 * like any other definition.
 */
export function finalizeDefinitions(context: ImportContext): void {
  const { definitions, takenOver } = context
  for (const definition of definitions)
    if (
      context.mappedGradients.has(definition) &&
      context.usedGradients.has(definition.getAttribute('id') ?? '')
    )
      takenOver.add(definition)
  let named = new Set<string>()
  if (takenOver.size > 0) {
    named = idsIn((rename) => {
      renameCssIds(context.keptCss, rename)
      for (const node of Object.values(context.nodes)) renameNodeIds(node, rename)
    }).used
    const elements = definitions
      .filter((definition) => !takenOver.has(definition))
      .flatMap((definition) => [definition, ...Array.from(definition.getElementsByTagName('*'))])
    for (const element of [context.preservation.root, ...elements])
      for (const id of elementIds(element).used) named.add(id)
  }
  for (const definition of definitions)
    if (!takenOver.has(definition) || named.has(definition.getAttribute('id') ?? ''))
      preserveDefinition(context.preservation, definition)
}
