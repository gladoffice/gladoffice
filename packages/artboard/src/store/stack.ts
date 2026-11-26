// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement } from '../types'

/** Add new light fields below the page and other elements above it, preserving each order. */
export function stackAdded(list: CanvasElement[], added: CanvasElement[]): CanvasElement[] {
  const bottom = added.filter((el) => el.type === 'lightfield')
  const top = added.filter((el) => el.type !== 'lightfield')
  list.unshift(...bottom)
  list.push(...top)
  return [...bottom, ...top]
}
