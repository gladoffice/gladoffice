// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement, Page } from '../types'
import { findContainer } from '../utils/pages'

/** Add new light fields below the page and other elements above it, preserving each order. */
export function stackAdded(list: CanvasElement[], added: CanvasElement[]): CanvasElement[] {
  const bottom = added.filter((el) => el.type === 'lightfield')
  const top = added.filter((el) => el.type !== 'lightfield')
  list.unshift(...bottom)
  list.push(...top)
  return [...bottom, ...top]
}

/** Puts `copies` of `els` on the page: beside the original in a group or a laid-out page, else on top. */
export function stackCopies(page: Page, els: CanvasElement[], copies: CanvasElement[]): void {
  const loose = copies.filter((copy, i) => {
    const at = findContainer(page, els[i]!.id)
    if (!at || (at.list === page.elements && !page.autoLayout)) return true
    at.list.splice(at.index + 1, 0, copy)
    return false
  })
  stackAdded(page.elements, loose)
}
