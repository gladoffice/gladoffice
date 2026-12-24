// SPDX-License-Identifier: Apache-2.0
// What the editor copied (docs/spec/editors/design-editing.md, Copied elements and the
// clipboard): kept in this frame and shared with the app's other editor frames and tabs (same
// origin only). Another program's clipboard never brings elements in.
import { sharedCopy } from '@gladoffice/platform/shared-copy'
import type { CanvasElement, Page } from '../types'
import { uid } from '../utils/id'
import { forEachElement } from '../utils/pages'

/** `id` is all the system clipboard says of the copied elements, beside their `text` */
export const copiedElements = sharedCopy<{ id: string; text: string; elements: CanvasElement[] }>(
  'gladoffice-elements',
)

let unmarked = false
/** the copy just made here, once: the system clipboard is still to be marked with it */
export function newCopy() {
  const copy = unmarked ? copiedElements.get() : null
  unmarked = false
  return copy
}

/** false with nothing to copy: the last copy stays */
export function copyElements(elements: CanvasElement[]): boolean {
  if (!elements.length) return false
  const text: string[] = []
  forEachElement({ elements } as Page, (e) => void (e.type === 'text' && text.push(e.text)))
  copiedElements.set({ id: uid(), text: text.join('\n'), elements })
  unmarked = true
  return true
}
