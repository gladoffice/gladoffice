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

/** the plain text of copied elements, for the system clipboard */
export function wordsOf(elements: CanvasElement[]): string {
  const text: string[] = []
  forEachElement({ elements } as Page, (e) => void (e.type === 'text' && text.push(e.text)))
  return text.join('\n')
}

/** false with nothing to copy: the last copy stays */
export function copyElements(elements: CanvasElement[]): boolean {
  if (!elements.length) return false
  copiedElements.set({ id: uid(), text: wordsOf(elements), elements })
  return true
}
