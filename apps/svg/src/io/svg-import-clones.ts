// SPDX-License-Identifier: Apache-2.0
/**
 * Opening a plain SVG: what its `<use>` elements show (docs/spec/svg-editor.md, Clones). A
 * `<use>` stays as written, so the drawn element it names has to give it the same picture.
 */
import {
  createWarningList,
  elementDeclarations,
  lengthValue,
  MAPPED_PROPERTIES,
  propertyValue,
  setValue,
  type ImportContext,
} from './svg-import-style'
import { addressOf, isSvgElement } from './svg-preserve'
import { formatSvgNumber } from './svg-serialization'

/** Each `<use>` of the drawing with the element it names. */
function clonesOf(root: Element): Array<{ use: Element; original: Element }> {
  const named = new Map<string, Element>()
  const uses: Element[] = []
  for (const element of Array.from(root.getElementsByTagName('*'))) {
    const id = element.getAttribute('id')?.trim()
    if (id && !named.has(id)) named.set(id, element)
    if (isSvgElement(element, 'use')) uses.push(element)
  }
  return uses.flatMap((use) => {
    const address = addressOf(use)?.trim()
    const original = address?.startsWith('#') ? named.get(address.slice(1)) : undefined
    return original ? [{ use, original }] : []
  })
}

/** Whether the clone's x or y is in font units, animated, or what its own clip is measured from. */
function readsPlace(use: Element, context: ImportContext): boolean {
  const declarations = elementDeclarations(use, context)
  return (
    ['x', 'y'].some((name) => /e[mx]\s*$/i.test(use.getAttribute(name) ?? '')) ||
    ['clip-path', 'mask', 'filter'].some((name) =>
      propertyValue(use, declarations, name)?.includes('url('),
    ) ||
    Array.from(use.children).some((child) =>
      /^[xy]$/.test(child.getAttribute('attributeName') ?? ''),
    )
  )
}

/**
 * Whether the clone stands in another style than its original does. The model writes what an
 * original inherits on the original itself, where it would win over the clone's; a paint that
 * nothing sets for the original stays unset there.
 */
function inheritsOtherwise(use: Element, original: Element, context: ImportContext): boolean {
  const own = elementDeclarations(original, { ...context, warnings: createWarningList() })
  return [...MAPPED_PROPERTIES].some((name) => {
    if (name === 'opacity' || name === 'display' || propertyValue(original, own, name) !== null)
      return false
    const around = setValue(original.parentElement!, name, context)
    if (around === null && (name === 'fill' || name === 'stroke')) return false
    return around !== setValue(use, name, context)
  })
}

/**
 * Makes the drawing's clones ready before its layers are read: what they show is noted, and
 * where they are is set right.
 *
 * A layer at the root takes the drawing's `origin` into its own transform, which every clone
 * of it then shows once more than the source: the clone's x and y take it back. Where they
 * cannot, the original is kept as written, as its transform is then on a group around it.
 */
export function readClones(
  context: ImportContext,
  origin: { x: number; y: number },
  isLayer: (element: Element) => boolean,
): void {
  const { root, measureBBox } = context.preservation
  const all = clonesOf(root)
  for (const { use, original } of all) {
    for (let at = use.parentElement; at; at = at.parentElement) context.cloned.add(at)
    if (inheritsOtherwise(use, original, context)) context.keptOriginals.add(original)
  }
  for (const original of new Set(all.map((clone) => clone.original))) {
    for (const element of Array.from(original.getElementsByTagName('*')))
      context.cloned.add(element)
    // the groups around it too: a paint one writes would be set for the original when reopened
    for (let at: Element | null = original; at; at = at.parentElement) context.cloned.add(at)
  }
  if (origin.x === 0 && origin.y === 0) return
  const clones = all.filter(({ original }) => original.parentElement === root && isLayer(original))
  const quiet = createWarningList()
  for (const { use, original } of clones)
    if (readsPlace(use, { ...context, warnings: quiet })) context.keptOriginals.add(original)
  const moved = clones.filter(({ original }) => !context.keptOriginals.has(original))
  if (moved.length === 0) return
  // the first measure copies the whole drawing, which has to be the source as it was
  measureBBox?.('', root)
  for (const { use } of moved)
    for (const axis of ['x', 'y'] as const) {
      const at = lengthValue(use.getAttribute(axis), 0, context.viewport, axis, quiet, '<use>')
      use.setAttribute(axis, formatSvgNumber(at + origin[axis]))
    }
}
