// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: whether the user changed an element (save.ts).
import type { CanvasElement } from '@gladoffice/artboard/model'
import { altOf } from './alt-text'

/** a text box as high as its text: the canvas measures the height */
export const fitsText = (el: Partial<CanvasElement>) =>
  el.type === 'text' && el.autoHeight !== false

/** what the canvas measures or draws, and stores in the element, when the element is shown, and
 * the list of what was styled by hand and other tools' data, which a .pptx does not hold */
const unsaved = (el: object, key: string) =>
  ['naturalAspect', 'custom', 'fontScale', 'lnSpcReduction', 'extensions'].includes(key) ||
  (key === 'height' && fitsText(el)) ||
  ((key === 'poster' || key === 'posterOf') && 'posterOf' in el)

/** JSON with sorted keys, no undefined values and nothing `unsaved`: equal data gives equal
 * strings, and showing an element is no edit. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([k, x]) => x !== undefined && !unsaved(v, k))
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  )
}

export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** the one of `known` that `id` was copied from, over copies of copies; a page pasted after a cut
 * is its own origin */
export function originIn(
  known: { has(id: string): boolean },
  id: string,
  copied: ReadonlyMap<string, string>,
): string | undefined {
  let at = copied.get(id)
  while (at && !known.has(at)) {
    const from = copied.get(at)
    at = from === at ? undefined : from
  }
  return at
}

/** An element as drawn: without its ids or what a .pptx does not hold (an unlocked master graphic is
 * the same graphic), and a slide number or date without the number or date it shows (each slide
 * shows its own). */
export function graphic(el: CanvasElement): unknown {
  const { id: _id, locked: _locked, role: _role, section: _section, ...rest } = el
  if (el.type === 'group') return { ...rest, children: el.children.map(graphic) }
  if (el.type === 'text' && el.field) return { ...rest, text: '', paragraphs: undefined }
  return rest
}

/** An element apart from its frame and its animations, which are the slide's timing: written
 * again for them, a chart would lose its workbook. */
export const unframed = (el: CanvasElement) => ({
  ...{ ...el, x: 0, y: 0, width: 0, height: 0, rotation: 0 },
  ...{ animation: undefined, animations: undefined },
})

/** A turned diagram is written as shapes: its frame cannot turn (docs/spec/smartart.md). */
export const turnedDiagram = (el: CanvasElement, was: CanvasElement) =>
  el.type === 'group' && !!el.diagram && el.rotation !== was.rotation

/** An element apart from its name, alternative text and link too, which its shape's label has. */
export const unlabelled = (el: CanvasElement) => ({
  ...unframed(el),
  ...{ name: undefined, link: undefined },
  ...(altOf(el) === undefined ? {} : { alt: undefined }),
})
