// SPDX-License-Identifier: Apache-2.0
// Picture slots for the image library (docs/spec/editors.md, Library pictures): the
// library pictures of a template or document as slots, where its text sits on each, and
// the pictures the library chose put in. Pure, no DOM.
import type { PictureChoice, PictureSlot, PictureSlotText } from '../host/catalog-types'
import { coverCrop } from '../keep/fill'
import { setLibraryAlt } from '../template-rules/library-alt.mjs'
import type { CanvasElement, ImageElement, Page } from '../types'

/** a slot of a document: its page, its image's id and what the library sees */
interface SlotRef {
  page: number
  id: string
  slot: PictureSlot
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** a text over a slot counts when this share of it lies on the slot */
const OVER = 0.3
/** the text sits in the centre when its centre is this close to the slot's (share of its size) */
const CENTRE = 0.15
/** a picture calm on the slot's text side is cropped to show this much more of that side */
const TEXT_FOCUS = 0.3

const area = (b: Box) => Math.max(0, b.width) * Math.max(0, b.height)
function intersect(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.min(a.x + a.width, b.x + b.width) - x,
    height: Math.min(a.y + a.height, b.y + b.height) - y,
  }
}

/** the page's leaves in paint order, each with its box in page coordinates */
function leaves(
  elements: CanvasElement[],
  dx = 0,
  dy = 0,
  out: { el: CanvasElement; box: Box }[] = [],
) {
  for (const el of elements) {
    if (el.hidden) continue
    if (el.type === 'group') leaves(el.children, dx + el.x, dy + el.y, out)
    else out.push({ el, box: { x: dx + el.x, y: dy + el.y, width: el.width, height: el.height } })
  }
  return out
}

/** where the texts painted over `box` sit on it, or undefined when none does */
export function textOver(box: Box, texts: Box[]): PictureSlotText | undefined {
  let weight = 0
  let cx = 0
  let cy = 0
  for (const text of texts) {
    const on = intersect(box, text)
    const a = area(on)
    if (!a || a < OVER * area(text)) continue
    weight += a
    cx += (on.x + on.width / 2) * a
    cy += (on.y + on.height / 2) * a
  }
  if (!weight) return undefined
  const dx = (cx / weight - (box.x + box.width / 2)) / box.width
  const dy = (cy / weight - (box.y + box.height / 2)) / box.height
  if (Math.abs(dx) < CENTRE && Math.abs(dy) < CENTRE) return 'center'
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right'
  return dy < 0 ? 'top' : 'bottom'
}

/** a slot covering this share of its page is full-bleed */
const FULL_BLEED = 0.8

/** the template picture an image's slot was made with */
const originOf = (el: ImageElement) => el.pictureOrigin ?? el.picture

/** Whether an image is a slot whose picture follows the style: a template's, not chosen by hand. */
function followsStyle(el: CanvasElement): el is ImageElement {
  return (
    el.type === 'image' &&
    el.role === 'picture' &&
    !el.deco &&
    !!el.src &&
    !!el.picture &&
    !!originOf(el) &&
    !el.custom?.includes('picture')
  )
}

/**
 * The picture slots of a template or document: every image with the role `picture`, no
 * `deco`, a library picture from the template and not chosen by hand, in page order, with
 * its box, where the text painted after it sits on it and whether it is full-bleed.
 */
export function pictureSlots(doc: {
  pages: Page[]
  width?: number
  height?: number
  styles?: string[]
}): SlotRef[] {
  const out: SlotRef[] = []
  doc.pages.forEach((page, index) => {
    const all = leaves(page.elements)
    const area = (doc.width ?? 0) * (page.height ?? doc.height ?? 0)
    all.forEach(({ el }, at) => {
      if (followsStyle(el))
        out.push({ page: index, id: el.id, slot: slotAt(all, at, area, doc.styles) })
    })
  })
  return out
}

/** the slot of the leaf at `at`: its box and where the texts painted after it sit on it */
function slotAt(
  all: { el: CanvasElement; box: Box }[],
  at: number,
  pageArea: number,
  styles?: string[],
): PictureSlot {
  const { el, box } = all[at]!
  const texts = all
    .slice(at + 1)
    .filter(({ el }) => el.type === 'text' && el.text.trim())
    .map(({ box }) => box)
  const text = textOver(box, texts)
  const picture = el.type === 'image' ? originOf(el) : undefined
  return {
    width: box.width,
    height: box.height,
    ...(picture ? { picture } : {}),
    ...(text ? { text } : {}),
    ...(pageArea && area(box) >= FULL_BLEED * pageArea ? { fullBleed: true } : {}),
    ...(styles?.length ? { styles } : {}),
  }
}

/** Any image of a page as a slot (Replace picture), or undefined when it is not there. */
export function imageSlot(
  page: Page,
  id: string,
  size: { width: number; height: number },
  styles?: string[],
): PictureSlot | undefined {
  const all = leaves(page.elements)
  const at = all.findIndex(({ el }) => el.id === id && el.type === 'image')
  return at < 0 ? undefined : slotAt(all, at, size.width * (page.height ?? size.height), styles)
}

/** The library pictures a document shows. */
export function picturesShown(doc: { pages: Page[] }): string[] {
  const out = new Set<string>()
  const visit = (elements: CanvasElement[]) => {
    for (const el of elements) {
      if (el.type === 'image' && el.picture) out.add(el.picture)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const page of doc.pages) visit(page.elements)
  return [...out]
}

/** the image `id` anywhere on `page` */
function findImage(elements: CanvasElement[], id: string): ImageElement | undefined {
  for (const el of elements) {
    if (el.id === id) return el.type === 'image' ? el : undefined
    if (el.type === 'group') {
      const found = findImage(el.children, id)
      if (found) return found
    }
  }
  return undefined
}

/** a picture shown a second time is zoomed this much, off centre */
const REUSED_ZOOM = 1.25
const REUSED_FOCUS = 0.35

/**
 * The crop for a chosen picture: a cover crop at zoom 1, centred, or, when the slot has
 * text on a side and the picture is calm there, nearer that side; a reused picture is
 * zoomed and moved off centre, so it does not look the same twice.
 */
export function pictureCrop(
  frame: { width: number; height: number },
  choice: PictureChoice,
  text?: PictureSlotText,
): { cropX: number; cropY: number; cropScale: number } {
  if (choice.reused)
    return {
      ...coverCrop(frame, choice.aspect, { x: REUSED_FOCUS, y: REUSED_FOCUS }, REUSED_ZOOM),
      cropScale: REUSED_ZOOM,
    }
  const focus = { x: 0.5, y: 0.5 }
  if (text && text === choice.textSide) {
    if (text === 'left') focus.x = TEXT_FOCUS
    if (text === 'right') focus.x = 1 - TEXT_FOCUS
    if (text === 'top') focus.y = TEXT_FOCUS
    if (text === 'bottom') focus.y = 1 - TEXT_FOCUS
  }
  return { ...coverCrop(frame, choice.aspect, focus), cropScale: 1 }
}

/**
 * A copy of `doc` with each slot's chosen picture put in (null keeps the slot's own):
 * its source (`src(name)`: a URL, or the picture copied in), its name, its aspect and a
 * fresh crop; the slot's origin and the frame (mask, border, filters) stay.
 */
export function fillPictureSlots<T extends { pages: Page[] }>(
  doc: T,
  refs: SlotRef[],
  choices: (PictureChoice | null)[],
  src: (name: string) => string,
): T {
  const copy = structuredClone(doc)
  refs.forEach((ref, i) => {
    const choice = choices[i]
    const el = choice && findImage(copy.pages[ref.page]!.elements, ref.id)
    if (!choice || !el) return
    setLibraryAlt(el)
    el.pictureOrigin = originOf(el)
    el.src = src(choice.name)
    el.picture = choice.name
    el.naturalAspect = choice.aspect
    delete el.stretch
    Object.assign(el, pictureCrop(el, choice, ref.slot.text))
  })
  return copy
}
