// SPDX-License-Identifier: Apache-2.0
// Objects hidden in PowerPoint's Selection pane (docs/spec/pptx-mapping.md, Hidden objects).
import type { CanvasElement } from '@gladoffice/artboard/model'
import type { Slide } from '@gladoffice/pptx-engine'
import type { PptxSource } from './import'

/** `p14`: ink, beside its picture. An OLE object's preview is no shape of the slide, and may
 * have a shape's id. */
const TAG =
  /<p:oleObj\b[^>]*\/>|<p:oleObj\b[\s\S]*?<\/p:oleObj>|<(?:p|p14):cNvPr(?:\s+[\w:]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/g
const idOf = (tag: string) => Number(/\sid\s*=\s*["'](\d+)["']/.exec(tag)?.[1] ?? NaN)
const isHidden = (tag: string) => /\shidden\s*=\s*["'](?:1|true)["']/.test(tag)

/** Rewrites the `cNvPr` tags of `slide`; true when one changed. */
function eachTag(slide: Pick<Slide, 'elements'>, change: (tag: string) => string): boolean {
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

/** The ids of the shapes of a slide that are hidden, in groups too. */
export function hiddenIds(slide: Pick<Slide, 'elements'>): Set<number> {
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
    const bare = tag.replace(/\s+hidden\s*=\s*(?:"[^"]*"|'[^']*')/, '')
    return hide ? bare.replace(/\s*\/?>$/, (end) => ` hidden="1"${end}`) : bare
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
