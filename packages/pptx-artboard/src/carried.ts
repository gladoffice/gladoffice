// SPDX-License-Identifier: Apache-2.0
// What an object of a copied slide takes along to another deck (docs/spec/pptx-mapping.md, Objects
// of a pasted slide): its own parts of the file, kept in the pasted element.
import type { CanvasElement, ImageElement, Page } from '@gladoffice/artboard/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import { stripPictureUrl } from '@gladoffice/ooxml-repair/picture'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import {
  copyElementData,
  openPptx,
  pasteElements,
  type ElementClipboardItem,
  type OpenedPptx,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { MARK } from './chart'
import { framesIn, heldBook, type HeldBook } from './chart-books'
import { canonical, graphic, originIn, same, unlabelled } from './save-compare'
import type { PptxBase } from './save-slides'
import { emu } from './units'

type Extensions = CanvasElement['extensions']
/** in the element: `object` on the picture of one (true: without its parts), `book` on a chart */
interface Carried {
  object?: true | { item: ElementClipboardItem; look: string }
  book?: HeldBook
  /** the workbook's bytes, as JSON holds them */
  bytes?: string
}
const carried = (el: CanvasElement) => el.extensions?.[MARK] as Carried | undefined

/** the parts of one slide's objects, over which none of them is taken along */
const MOST_BYTES = 20 * 1024 * 1024

/** all of a picture that an object's frame cannot take: not its place, name, link and hiding, nor
 * the camera data, which a save takes out of a pasted picture */
const lookOf = (el: CanvasElement) => {
  const src = el.type === 'image' && stripPictureUrl(el.src)
  const { rotation } = el
  return canonical(graphic({ ...unlabelled(el), src, rotation, hidden: undefined } as ImageElement))
}

/** PowerPoint draws the first branch from a drawing for old versions, which stays behind */
const OLD_DRAWING =
  /<mc:AlternateContent\b[^>]*>\s*<mc:Choice\b[^>]*\bRequires="v"[^>]*>[\s\S]*?<\/mc:Choice>\s*<mc:Fallback\b[^>]*>([\s\S]*?)<\/mc:Fallback>\s*<\/mc:AlternateContent>/

/** `frame` with the namespaces it uses that only its slide declares, as another slide may not */
function declared(frame: string, slideXml: string) {
  const [tag] = /^<[^>]*>/.exec(frame)!
  const root = /<p:sld\b[^>]*>/.exec(slideXml)?.[0] ?? ''
  const names = [...root.matchAll(/\s(xmlns:([\w.-]+)=)(?:"[^"]*"|'[^']*')/g)].filter(
    ([, name, prefix]) => !tag.includes(name!) && new RegExp(`[<\\s]${prefix}:`).test(frame),
  )
  return frame.replace(/^<[\w:]+/, (start) => start + names.map(([all]) => all).join(''))
}

/** the object `frame` with its parts; undefined when these are not all it needs */
function itemOf(opened: OpenedPptx, slide: Slide, frame: string) {
  const originalXml = declared(
    frame.replace(OLD_DRAWING, (_all, fallback: string) => fallback),
    opened.archive.readText(slide.path) ?? '',
  )
  if (!/<c:chart\b|<p:oleObj\b[\s\S]*<p:pic>/.test(originalXml)) return undefined
  const item = copyElementData(opened, slide, { anchor: { originalXml } } as SlideElement)
  const ids = [...originalXml.matchAll(/\br:\w+=["']([^"']+)["']/g)].map((m) => m[1])
  return ids.every((id) => item.rels.some((r) => r.rid === id)) ? item : undefined
}

/** The `extensions` that each object on the copied `pages` has once pasted, by its element's id */
export async function slideObjects(
  pages: Page[],
  base: PptxBase,
  copied: ReadonlyMap<string, string>,
): Promise<Record<string, Extensions>> {
  const opened = await openPptx(base.bytes, undefined, true)
  const frames = new Map([...framesIn(opened, base)].map((f) => [f.el.id, f]))
  const found: Record<string, Extensions> = {}
  for (const page of pages) {
    const objects: typeof found = {}
    let size = 0
    forEachElement(page, (el) => {
      const from = frames.get(el.id) ?? frames.get(originIn(frames, el.id, copied) ?? '')
      if (!from || size > MOST_BYTES) return
      const next: Carried = {}
      const held = heldBook(opened, from)
      if (held) {
        const { bytes, ...book } = held.book
        size += bytes?.length ?? 0
        if (size > MOST_BYTES) return
        next.book = { ...held, book }
        if (bytes) next.bytes = toBase64(bytes)
      } else if (same(lookOf(el), lookOf(from.el))) {
        const item = itemOf(opened, from.slide, from.frame)
        if (!item) return
        for (const part of Object.values(item.parts ?? {})) size += part.length * 0.75
        next.object = { item, look: lookOf(el) }
      } else return
      objects[el.id] = { ...el.extensions, [MARK]: { ...carried(el), ...next } }
    })
    if (size <= MOST_BYTES) Object.assign(found, objects)
  }
  return found
}

/** the workbook a pasted chart brought */
export function broughtBook(el: CanvasElement): HeldBook | undefined {
  const { book: held, bytes } = carried(el) ?? {}
  return held && bytes ? { ...held, book: { ...held.book, bytes: fromBase64(bytes) } } : held
}

const broughtItem = (el: CanvasElement) => {
  const object = carried(el)?.object
  return typeof object === 'object' && object.look === lookOf(el) ? object.item : undefined
}

/** whether an object of a file is written as its picture; undefined for any other element */
export const objectLost = (el: CanvasElement) =>
  carried(el)?.object ? !broughtItem(el) : undefined

/** Puts the object a picture brought on slide `index`, in the picture's place */
export function putObject(opened: OpenedPptx, index: number, el: ImageElement): boolean {
  const item = broughtItem(el)
  if (!item || !pasteElements(opened, index, [item], { dx: 0, dy: 0 })) return false
  const added = opened.deck.slides[index]!.elements.at(-1)!
  const offset = { x: emu(el.x), y: emu(el.y), cx: emu(el.width), cy: emu(el.height) }
  added.transform = { ...added.transform, offset }
  added.dirtyTransform = true
  return true
}
