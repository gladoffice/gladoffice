// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a plain SVG: filters the model can hold become a layer's `blur` and `shadow`
 * (docs/spec/svg-effects.md, Filters). Anything else stays verbatim, as before.
 */
import { clampBlur, normalizeShadow } from '../model/effects'
import type { DropShadow, SceneNode } from '../model/types'
import { isSvgElement } from './svg-preserve'
import { parseColor, URL_REFERENCE, type ImportContext } from './svg-import-style'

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
