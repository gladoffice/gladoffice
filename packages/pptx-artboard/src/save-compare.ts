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

/** NaN, an infinity and a hole in a list as JSON has them */
const asJson = (v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? null : (v ?? null))

/** Whether both have one `canonical` text, without making it: a deck's pictures are strings of many
 * MB, and the text of them all can be longer than a string may be. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === undefined || b === undefined) return false
  const [x, y] = [asJson(a), asJson(b)]
  if (x === y) return true
  if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false
  if (Array.isArray(x) || Array.isArray(y)) {
    if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false
    // by index: `every` would pass over a hole, which a resized chart's colours have
    for (let i = 0; i < x.length; i++) if (!same(asJson(x[i]), asJson(y[i]))) return false
    return true
  }
  const [p, q] = [x as Record<string, unknown>, y as Record<string, unknown>]
  const keys = (o: Record<string, unknown>) =>
    Object.keys(o).filter((key) => o[key] !== undefined && !unsaved(o, key))
  const others = new Set(keys(q))
  const own = keys(p)
  return own.length === others.size && own.every((key) => others.has(key) && same(p[key], q[key]))
}

/** the one of `known` that `id` was copied from, over copies of copies */
export function originIn(
  known: { has(id: string): boolean },
  id: string,
  copied: ReadonlyMap<string, string>,
): string | undefined {
  let at = copied.get(id)
  while (at && !known.has(at)) at = copied.get(at)
  return at
}

/** An element as drawn: without its ids, those of the shapes a connector joins and of a diagram's
 * parts among them (each copy has its own), or what a .pptx does not hold (an unlocked master
 * graphic is the same graphic), and a slide number or date without the number or date it shows
 * (each slide shows its own). */
export function graphic(el: CanvasElement): unknown {
  const { id: _id, locked: _locked, role: _role, section: _section, ...rest } = el
  if (el.type === 'group')
    return { ...rest, diagramParts: undefined, children: el.children.map(graphic) }
  if (el.type === 'line' && el.connector) {
    const { start, end } = el.connector
    return { ...rest, connector: { ...el.connector, start: start?.site, end: end?.site } }
  }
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
