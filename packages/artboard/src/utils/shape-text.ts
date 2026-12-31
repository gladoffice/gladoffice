// SPDX-License-Identifier: Apache-2.0
// Typing in a shape (docs/spec/editors/design-editing.md, PowerPoint and Canva habits, Typing
// in a shape): a shape has no text of its own, so its text is a text box grouped with it, the
// structure the PowerPoint import makes for a shape with text (pptx-artboard import-nodes.ts).
import { produce } from 'immer'
import type {
  ArtboardDocument,
  CanvasElement,
  GroupElement,
  Page,
  ShapeElement,
  TextElement,
} from '../types'
import { hasTextRect, shapeTextRect } from '../data/shape-preset'
import { findContainer, findElement } from './pages'
import { pathTo } from './deep-select'
import { uid } from './id'

/** a group of a shape and a text box over it: the text, else null */
const textOf = (el: CanvasElement | undefined): TextElement | null =>
  el?.type === 'group' &&
  el.children.length === 2 &&
  el.children[0]!.type === 'shape' &&
  el.children[1]!.type === 'text'
    ? el.children[1]
    : null

/** the text of the shape-and-text group `id` is, or holds as its shape; null for any other */
export function shapeTextOf(page: Page, id: string): TextElement | null {
  const path = pathTo(page, id)
  const parent = path.at(-2)
  return (
    textOf(path.at(-1)) ??
    (parent?.type === 'group' && parent.children[0]!.id === id ? textOf(parent) : null)
  )
}

/**
 * Put the shape `id` and `text` (sized to the shape, at 0,0) in a new group in the shape's
 * place, box and turn (mutates `page`). The group's id, or null when `id` is not a shape.
 */
export function wrapShapeText(page: Page, id: string, text: TextElement): string | null {
  const hit = findContainer(page, id)
  const shape = hit?.list[hit.index]
  if (!hit || shape?.type !== 'shape') return null
  const group: GroupElement = {
    id: uid(),
    type: 'group',
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
    rotation: shape.rotation,
    opacity: 1,
    children: [
      { ...shape, x: 0, y: 0, rotation: 0 },
      { ...text, x: 0, y: 0, width: shape.width, height: shape.height, rotation: 0 },
    ],
    ...(shape.name ? { name: shape.name } : {}),
  }
  hit.list.splice(hit.index, 1, group)
  return group.id
}

type Box = Pick<TextElement, 'x' | 'y' | 'width' | 'height'>

/** the alignment most of a text's paragraphs have, as opening a .pptx gives its box */
function mainAlign({ align, paragraphs }: Pick<TextElement, 'align' | 'paragraphs'>) {
  const counts = new Map<TextElement['align'], number>()
  for (const p of paragraphs ?? []) {
    const own = p.align ?? align
    counts.set(own, (counts.get(own) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? align
}

/**
 * Where PowerPoint lays out the text of `shape`: in its preset's text rectangle, flipped as the
 * shape is (docs/spec/pptx-mapping.md, Decisions 6). A line that does not wrap has the shape's
 * width, about the rectangle's middle or up to its right edge: one longer than its box would run
 * out on the right only.
 */
export function shapeTextBox(
  shape: ShapeElement,
  text: Pick<TextElement, 'wrap' | 'align' | 'vertical' | 'paragraphs'>,
): Box {
  const { width: w, height: h } = shape
  const align = mainAlign(text)
  const rect = shapeTextRect(shape) ?? { x: 0, y: 0, width: w, height: h }
  let { x, width } = rect
  if (shape.flipH) x = w - x - width
  if (text.wrap === false && !text.vertical && (align === 'center' || align === 'right')) {
    x -= (w - width) / (align === 'center' ? 2 : 1)
    width = w
  }
  const y = shape.flipV ? h - rect.y - rect.height : rect.y
  return { x: shape.x + x, y: shape.y + y, width, height: rect.height }
}

/** Whether the text of a shape-and-text group lies where PowerPoint lays it out. */
export function textInShape(group: CanvasElement | undefined): boolean {
  const text = textOf(group)
  if (!text) return false
  const shape = (group as GroupElement).children[0] as ShapeElement
  if (shape.rotation || text.rotation) return false
  const box = shapeTextBox(shape, text)
  const near = (side: keyof Box) => Math.abs(text[side] - box[side]) < 0.5
  // the canvas measures the height of a box that grows with its text
  return near('x') && near('y') && near('width') && (text.autoHeight !== false || near('height'))
}

/** what the place of a shape's text depends on, where it is, and whether its preset has a text
 * rectangle */
function placing(group: GroupElement) {
  const [shape, text] = group.children as [ShapeElement, TextElement]
  const { x, y, width, height, shapeId, adjust, path, flipH, flipV } = shape
  const by = [x, y, width, height, shapeId, adjust, !!path, !!flipH, !!flipV]
  return {
    shape: JSON.stringify(by),
    text: JSON.stringify([text.wrap, mainAlign(text), text.vertical]),
    box: [text.x, text.y, text.width, text.autoHeight === false && text.height].join(),
    own: hasTextRect(shape),
  }
}

export type ShapeTexts = Map<string, ReturnType<typeof placing>>

/** The groups in `els` whose text lies where their shape puts it, for `movedTexts` after a change. */
export function shapeTexts(els: readonly CanvasElement[], out: ShapeTexts = new Map()): ShapeTexts {
  for (const el of els) {
    if (el.type !== 'group') continue
    if (!el.autoLayout && textInShape(el)) out.set(el.id, placing(el))
    shapeTexts(el.children, out)
  }
  return out
}

/** The new boxes, by text id, of the texts in `els` whose shape, or whose own alignment or wrapping
 * without a box given with it, is not as it was. */
export function movedTexts(
  els: readonly CanvasElement[],
  was: ShapeTexts,
  out = new Map<string, Partial<Box>>(),
): Map<string, Partial<Box>> {
  for (const el of els) {
    if (el.type !== 'group') continue
    const [text, old] = [textOf(el), was.get(el.id)]
    if (text && old) {
      const now = placing(el)
      const reset = now.text !== old.text && now.box === old.box
      if (old.own && (now.shape !== old.shape || reset)) {
        const { height, ...box } = shapeTextBox(el.children[0] as ShapeElement, text)
        out.set(text.id, text.autoHeight === false ? { ...box, height } : box)
      }
    }
    movedTexts(el.children, was, out)
  }
  return out
}

/** `next` with the texts moved whose shapes changed since `before`. */
export function followShapes(before: ArtboardDocument, next: ArtboardDocument): ArtboardDocument {
  const pages = new Map(before.pages.map((page) => [page.id, page]))
  return next.pages.reduce((doc, page, i) => {
    const old = pages.get(page.id)
    if (!old || old === page) return doc
    const were = new Map(old.elements.map((el) => [el.id, el]))
    const changed = page.elements.filter((el) => el.type === 'group' && were.get(el.id) !== el)
    const texts = shapeTexts(changed.flatMap((el) => were.get(el.id) ?? []))
    const moved = texts.size ? movedTexts(changed, texts) : texts
    if (!moved.size) return doc
    return produce(doc, (draft) => {
      for (const [id, box] of moved) Object.assign(findElement(draft.pages[i], id)!, box)
    })
  }, next)
}
