// SPDX-License-Identifier: Apache-2.0
// The native SVG asset an element belongs to (docs/spec/svg-asset-library.md, 11): what the
// context toolbar checks before it loads the swatch controls. Types only.
import type { CanvasElement, GroupElement } from '../types'

/** the nearest asset group holding `id` (or being it), or null */
export function assetGroupOf(elements: readonly CanvasElement[], id: string): GroupElement | null {
  for (const el of elements) {
    if (el.type !== 'group') continue
    const inner = el.id === id ? null : assetGroupOf(el.children, id)
    if (inner) return inner
    if (el.assetSwatches?.length && (el.id === id || contains(el, id))) return el
  }
  return null
}

const contains = (group: GroupElement, id: string): boolean =>
  group.children.some((c) => c.id === id || (c.type === 'group' && contains(c, id)))
