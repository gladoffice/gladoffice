// SPDX-License-Identifier: Apache-2.0
// Objects hidden in PowerPoint's Selection pane (docs/spec/pptx-mapping.md, Hidden objects).
import type { CanvasElement } from '@gladoffice/artboard/model'
import {
  materializeSlide,
  parseMasterPart,
  patchSlideXml,
  savePptx,
  type OpenedPptx,
  type Slide,
} from '@gladoffice/pptx-engine'
import type { PptxSource } from './import'
import { masterOfOwnIds } from './shape-ids'

/** The engine reads a shape with `hidden` as bytes alone. While a slide is read or written its
 * shapes have the attribute under this name, so that a hidden shape is a shape like any other;
 * `packPptx` gives it its own name again. */
const MARK = 'gladHidden'
/** `p14`: ink, beside its picture. An OLE object's preview is no shape of the slide, and may
 * have a shape's id. */
const TAG =
  /<p:oleObj\b[^>]*\/>|<p:oleObj\b[\s\S]*?<\/p:oleObj>|<(?:p|p14):cNvPr(?:\s+[\w:]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/g
const idOf = (tag: string) => Number(/\sid\s*=\s*["'](\d+)["']/.exec(tag)?.[1] ?? NaN)
const marked = (tag: string) => tag.replace(/(?<=\s)hidden(?=\s*=)/, () => MARK)
const isHidden = (tag: string) => /\sgladHidden\s*=\s*["'](?:1|true)["']/.test(tag)

/** Rewrites the `cNvPr` tags of `slide`; true when one changed. */
function eachTag(slide: Slide, change: (tag: string) => string): boolean {
  let changed = false
  for (const { anchor } of slide.elements) {
    const xml = anchor.originalXml.replace(TAG, (tag) =>
      tag.startsWith('<p:oleObj') ? tag : change(tag),
    )
    if (xml === anchor.originalXml) continue
    anchor.originalXml = xml
    changed = true
  }
  return changed
}

/** Slide `index` with its hidden shapes read like the others. */
export function slideWithHidden(opened: OpenedPptx, index: number): Slide {
  const slide = opened.deck.slides[index]!
  return (eachTag(slide, marked) && materializeSlide(opened, index)) || slide
}

/** A master or layout with its hidden shapes read like the others; the part keeps its bytes. */
export function masterWithHidden(archive: OpenedPptx['archive'], path: string): Slide | null {
  const part = masterOfOwnIds(archive, path)
  if (!part || !eachTag(part, marked)) return part
  const bytes = archive.entries.get(path)!
  archive.entries.set(path, new TextEncoder().encode(patchSlideXml(part)))
  try {
    return parseMasterPart(archive, path)
  } finally {
    archive.entries.set(path, bytes)
  }
}

/** The ids of the shapes of a `slideWithHidden` that are hidden, in groups too. */
export function hiddenIds(slide: Slide): Set<number> {
  const ids = new Set<number>()
  eachTag(slide, (tag) => {
    if (isHidden(tag)) ids.add(idOf(tag))
    return tag
  })
  return ids
}

/** Hides or shows the shapes of `slide` with these ids, in groups too. */
export function setHidden(slide: Slide, states: ReadonlyMap<number, boolean>): void {
  const changed = eachTag(slide, (tag) => {
    const hide = states.get(idOf(tag))
    if (hide === undefined || hide === isHidden(tag)) return tag
    const bare = tag.replace(/\s+gladHidden\s*=\s*(?:"[^"]*"|'[^']*')/, '')
    return hide ? bare.replace(/\s*\/?>$/, (end) => ` ${MARK}="1"${end}`) : bare
  })
  if (changed) slide.structureDirty = true
}

/**
 * Hides and shows the shapes of a page's elements that are still the slide's, without writing
 * them again (a chart would lose its workbook). Returns `old`, the elements as opened, with
 * that done, so that only other changes are left to write. A group on the slide is one shape
 * (a PowerPoint group, a shape with its text, SmartArt), or its children's shapes and
 * none of its own: then it is written again.
 */
export function hideInPlace(
  slide: Slide,
  page: CanvasElement[],
  old: CanvasElement[],
  from: Pick<PptxSource['pages'][string], 'elements' | 'children'>,
): CanvasElement[] {
  const states = new Map<number, boolean>()
  const walk = (now: CanvasElement[], was: CanvasElement[], ids: typeof from.elements) => {
    const byId = new Map(now.map((e) => [e.id, e]))
    return was.map((w): CanvasElement => {
      const el = byId.get(w.id)
      const spids = ids[w.id]
      // a hidden master graphic is not the slide's: Hide background graphics leaves it out
      if (!el || w.master || !Array.isArray(spids)) return w
      let next = w
      if (w.type === 'group' && el.type === 'group') {
        if (spids.length !== 1) return w
        next = { ...w, children: walk(el.children, w.children, from.children ?? {}) }
      }
      if (!!el.hidden !== !!w.hidden) for (const spid of spids) states.set(spid, !!el.hidden)
      // a .pptx has no lock of ours: locking a chart must not write it again
      return { ...next, hidden: el.hidden, locked: el.locked }
    })
  }
  const done = walk(page, old, from.elements)
  if (states.size) setHidden(slide, states)
  return done
}

/** Gives the hidden shapes of a slide or master part PowerPoint's name for it again. */
export const unmark = (slide: Slide): boolean =>
  eachTag(slide, (tag) => tag.replace(/(\s)gladHidden(\s*=)/, '$1hidden$2'))

/** The package's bytes, its hidden shapes as PowerPoint names them. */
export function packPptx(opened: OpenedPptx): Promise<Uint8Array> {
  for (const slide of opened.deck.slides) if (unmark(slide)) slide.structureDirty = true
  return savePptx(opened)
}
