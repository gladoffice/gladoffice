// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a plain SVG: filters the model can hold become a layer's `blur` and `shadow`
 * (docs/spec/svg-effects.md, Filters). Anything else stays verbatim, as before.
 */
import { clampBlur, isBlendMode, normalizeShadow } from '../model/effects'
import { isMarkerKind, MARKER_ATTRIBUTE } from '../model/markers'
import { isMaskMode, MASK_REGION, type MaskMode } from '../model/clip'
import type { DropShadow, SceneNode } from '../model/types'
import { isSvgElement } from './svg-preserve'
import {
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

const ANY_URL = /url\(\s*["']?#([^\s"')]+)["']?\s*\)/gi

/** How many elements of the document point at `#id` (by `url(#id)` or `href="#id"`). */
function referenceCount(root: Element, id: string): number {
  let count = 0
  for (const element of Array.from(root.getElementsByTagName('*'))) {
    const refers = Array.from(element.attributes).some(
      (attribute) =>
        attribute.value === `#${id}` ||
        Array.from(attribute.value.matchAll(ANY_URL)).some((match) => match[1] === id),
    )
    if (refers) count += 1
  }
  return count
}

/**
 * Turns every layer's `filter="url(#id)"` that maps exactly into `blur` and `shadow`, and
 * drops a `<filter>` from the definitions to keep once every reference was taken over.
 * Runs before the definitions are preserved.
 */
export function mapImportedFilters(context: ImportContext): void {
  const filters = new Map<string, Element>()
  for (const definition of context.definitions) {
    const id = definition.getAttribute('id')
    if (id && isSvgElement(definition, 'filter')) filters.set(id, definition)
  }
  if (filters.size === 0) return
  const mapped = new Map<string, number>()
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    const id = node.attrs?.filter?.trim().match(URL_REFERENCE)?.[1]
    const filter = id ? filters.get(id) : undefined
    const effects = filter ? effectsOfFilter(filter) : null
    if (!id || !effects) continue
    const { filter: _kept, ...attrs } = node.attrs!
    const next = { ...node, ...effects } as SceneNode
    if (Object.keys(attrs).length > 0) next.attrs = attrs
    else delete next.attrs
    context.nodes[nodeId] = next
    mapped.set(id, (mapped.get(id) ?? 0) + 1)
  }
  const root = context.preservation.root
  context.definitions = context.definitions.filter((definition) => {
    const id = definition.getAttribute('id') ?? ''
    const count = mapped.get(id)
    return count === undefined || filters.get(id) !== definition || referenceCount(root, id) > count
  })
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
  const taken = new Set<Element>()
  for (const [id, nodeIds] of groups) {
    const clipPath = clips.get(id)!
    const shape = clipShapeElement(clipPath)
    // a clip shared with anything but such groups stays verbatim everywhere
    if (!shape || referenceCount(root, id) !== nodeIds.length) continue
    for (const [index, nodeId] of nodeIds.entries()) {
      const copy = shape.cloneNode(true) as Element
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
    taken.add(clipPath)
  }
  context.definitions = context.definitions.filter((definition) => !taken.has(definition))
}

const MASK_ATTRIBUTES = new Set(['id', 'mask-type', 'style', 'maskContentUnits'])
const REGION = Object.entries(MASK_REGION)

/** A `<mask>`'s mode when the model can hold it (the default region or ours), else null. */
function maskMode(mask: Element): MaskMode | null {
  if (!isSvgElement(mask, 'mask')) return null
  const ours = REGION.every(([name, value]) => mask.getAttribute(name) === String(value))
  if (
    !only(mask, ours ? new Set([...MASK_ATTRIBUTES, ...REGION.map(([n]) => n)]) : MASK_ATTRIBUTES)
  )
    return null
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
  for (let around = mask.parentElement; around; around = around.parentElement) {
    const declarations = elementDeclarations(around, context)
    for (const name of INHERITED) {
      const value = propertyValue(around, declarations, name)
      if (value !== null && !mask.hasAttribute(name)) mask.setAttribute(name, value)
    }
    if (around === context.preservation.root) return
  }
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
  const taken = new Set<Element>()
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    const id = node.attrs?.mask?.trim().match(URL_REFERENCE)?.[1]
    const mask = id ? masks.get(id) : undefined
    // a clipping group's top layer is its shape, so its mask stays an attribute
    if (node.type !== 'group' || node.clip || !id || !mask) continue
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
    taken.add(mask)
  }
  context.definitions = context.definitions.filter((definition) => !taken.has(definition))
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
 * `data-gladoffice-marker`) becomes the layer's marker (docs/spec/svg-effects.md, Markers);
 * the `<marker>` leaves the definitions once every reference was taken over. Markers from
 * other tools stay verbatim.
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
  const mapped = new Map<string, number>()
  for (const [nodeId, node] of Object.entries(context.nodes)) {
    if (node.type !== 'line' && node.type !== 'path' && node.type !== 'polygon') continue
    let next: SceneNode = node
    for (const [attribute, field] of [
      ['marker-start', 'markerStart'],
      ['marker-end', 'markerEnd'],
    ] as const) {
      const id = next.attrs?.[attribute]?.trim().match(URL_REFERENCE)?.[1]
      const marker = id ? markers.get(id) : undefined
      if (!id || !marker) continue
      const { [attribute]: _kept, ...attrs } = next.attrs!
      next = { ...next, [field]: marker.getAttribute(MARKER_ATTRIBUTE), attrs } as SceneNode
      if (Object.keys(attrs).length === 0) delete next.attrs
      mapped.set(id, (mapped.get(id) ?? 0) + 1)
    }
    context.nodes[nodeId] = next
  }
  const root = context.preservation.root
  context.definitions = context.definitions.filter((definition) => {
    const id = definition.getAttribute('id') ?? ''
    const count = mapped.get(id)
    return count === undefined || markers.get(id) !== definition || referenceCount(root, id) > count
  })
}
