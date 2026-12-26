// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: slide order, layouts, placeholders, connectors, size, new pages and masters (save.ts).
import {
  masterGraphicsFor,
  routeConnectors,
  type ArtboardDocument,
  type CanvasElement,
  type Page,
} from '@gladoffice/artboard/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import {
  patchConnectionXml,
  deleteElement,
  deleteSlide,
  duplicateSlide,
  elementSpid,
  escapeXmlAttr,
  insertBlankSlide,
  insertSlideWithLayout,
  listSlideLayouts,
  materializeSlide,
  moveSlide,
  patchedElementXml,
  patchSlideXml,
  removeRelationshipAndCollectOwnedTarget,
  reorderElement,
  setElementConnection,
  setSlideBgGraphicsHidden,
  type OpenedPptx,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import {
  background,
  backgroundImage,
  writeElements,
  writeSlideSettings,
  type ExportNotice,
  type LoadImage,
  type PlaceholderSlot,
  type Written,
} from './export'
import type { ChartBooks } from './chart'
import type { PptxSource } from './import'
import { placeholderRoles } from './placeholder-roles'
import { canonical, graphic, same, unframed } from './save-compare'
import { cxnRef, moveFrame, placementOf } from './save-elements'
import { hideInPlace } from './hidden'
import { masterOfOwnIds } from './shape-ids'

/** The package a deck was opened from, what each page came from, and the deck as loaded. */
export interface PptxBase {
  bytes: Uint8Array
  source: PptxSource
  snapshot: ArtboardDocument
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main'

/** A blank slide on the first layout, in a package saved with no slides: the new pages are
 * inserted after it and `arrangeSlides` removes it, so the rest of the package (masters,
 * layouts, a VBA project) keeps its bytes. */
export function seedSlide(opened: OpenedPptx): boolean {
  const { archive } = opened
  const layout = listSlideLayouts(archive)[0]?.path
  const pres = archive.readText('ppt/presentation.xml')
  const presRels = archive.readText('ppt/_rels/presentation.xml.rels')
  const types = archive.readText('[Content_Types].xml')
  if (!layout || !pres || !presRels || !types) return false
  let n = 1
  while (archive.entries.has(`ppt/slides/slide${n}.xml`) || presRels.includes(`"rIdSeed${n}"`)) n++
  const path = `ppt/slides/slide${n}.xml`
  const rid = `rIdSeed${n}`
  const encode = (xml: string) => new TextEncoder().encode(xml)
  archive.entries.set(
    path,
    encode(
      `<p:sld xmlns:a="${NS_A}" xmlns:r="${REL}" xmlns:p="${NS_P}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sld>`,
    ),
  )
  archive.entries.set(
    `ppt/slides/_rels/slide${n}.xml.rels`,
    encode(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../${escapeXmlAttr(layout.slice(4))}"/></Relationships>`,
    ),
  )
  archive.entries.set(
    '[Content_Types].xml',
    encode(
      types.replace(
        '</Types>',
        () =>
          `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`,
      ),
    ),
  )
  archive.entries.set(
    'ppt/_rels/presentation.xml.rels',
    encode(
      presRels.replace(
        '</Relationships>',
        () =>
          `<Relationship Id="${rid}" Type="${REL}/slide" Target="slides/slide${n}.xml"/></Relationships>`,
      ),
    ),
  )
  // PowerPoint leaves the list out of a deck with no slides; it comes before the slide size
  const list = `<p:sldIdLst><p:sldId id="256" r:id="${rid}"/></p:sldIdLst>`
  const next = /<p:sldIdLst\s*\/>|<p:sldIdLst>\s*<\/p:sldIdLst>/.test(pres)
    ? pres.replace(/<p:sldIdLst\s*\/>|<p:sldIdLst>\s*<\/p:sldIdLst>/, () => list)
    : pres.replace(/<p:(sldSz|notesSz)\b/, (tag) => list + tag)
  if (next === pres) return false
  archive.entries.set('ppt/presentation.xml', encode(next))
  return true
}

/** A page as it was, and where its slide has it. */
type Origin = { from: PptxSource['pages'][string]; old: Page }

/**
 * The slide of the original a new page is a copy of (Duplicate, Paste), as if the page came
 * from it: the snapshot's page with the ids of the copy's elements. `copied` says what each
 * was copied from. A page it does not have, or a copy of such a page of `doc`, is a copy of a
 * slide on its layout with at least half of its elements but for their frame, paired by type
 * and name.
 */
function copiedFrom(
  page: Page,
  doc: ArtboardDocument,
  base: PptxBase,
  copied: ReadonlyMap<string, string>,
): Origin | null {
  /** the one of `known` that `id` was copied from, over copies of copies */
  const originOf = (id: string, known: Set<string>) => {
    let at = copied.get(id)
    while (at && !known.has(at)) at = copied.get(at)
    return at
  }
  const idsOf = (pages: Page[]) => new Set(pages.map((p) => p.id))
  const origin = originOf(page.id, idsOf(base.snapshot.pages))
  const unrecorded = idsOf(doc.pages.filter((p) => !copied.has(p.id)))
  const recorded = copied.has(page.id) && (!!origin || !originOf(page.id, unrecorded))
  const now = new Map(page.elements.map((e) => [e.id, e]))
  let best: Origin | null = null
  let most = 0
  for (const was of base.snapshot.pages) {
    const source = base.source.pages[was.id]
    if (!source || (recorded ? was.id !== origin : was.layout !== page.layout)) continue
    const ids = new Map<string, string>()
    const pair = (a: CanvasElement[], b: CanvasElement[]) => {
      const left = [...b]
      for (const e of a) {
        const at = left.findIndex((x) => x.type === e.type && x.name === e.name)
        if (at < 0) continue
        const [x] = left.splice(at, 1)
        ids.set(e.id, x!.id)
        if (e.type === 'group') pair(e.children, (x as typeof e).children)
      }
    }
    if (recorded) {
      const known = new Set<string>()
      forEachElement(was, (e) => known.add(e.id))
      forEachElement(page, (e) => {
        const old = originOf(e.id, known)
        if (old) ids.set(old, e.id)
      })
    }
    // on a recorded page only the layout's graphics that Paste brings have no record
    const paired = new Set([...ids].flat())
    const open = (e: CanvasElement) => !recorded || (e.master && !paired.has(e.id))
    pair(was.elements.filter(open), page.elements.filter(open))
    const old = JSON.parse(
      JSON.stringify(was, (_key, v) => (typeof v === 'string' ? (ids.get(v) ?? v) : v)),
    ) as Page
    // an unlocked master graphic is still the master's
    old.elements = old.elements.map((e) => {
      const x = now.get(e.id)
      return x && e.master && canonical(graphic(e)) === canonical(graphic(x)) ? x : e
    })
    const own = old.elements.filter((e) => !e.master)
    const equal = own.filter((e) => {
      const x = now.get(e.id)
      return x && same(unframed(e), unframed(x))
    }).length
    if (!recorded && (equal < own.length / 2 || equal <= most)) continue
    const renamed = <T>(map: Record<string, T> = {}) =>
      Object.fromEntries(Object.entries(map).map(([id, v]) => [ids.get(id) ?? id, v]))
    most = equal
    // the copied slide has no notes and comments: they are written as the page has them
    best = {
      from: {
        slide: source.slide,
        elements: renamed(source.elements),
        ...(source.children ? { children: renamed(source.children) } : {}),
        ...(source.triggers ? { triggers: source.triggers } : {}),
      },
      old: { ...old, id: page.id, notes: undefined, comments: undefined },
    }
  }
  return best
}

/** `value` without its links to pages that are not in `pages`. */
export function linkedTo<T>(value: T, pages: Set<string>): T {
  if (!value || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((v) => linkedTo(v, pages)) as T
  const gone = (key: string, v: unknown) =>
    (key === 'link' && !!v && typeof v === 'object' && 'page' in v && !pages.has(String(v.page))) ||
    (key === 'href' && typeof v === 'string' && v.startsWith('page:') && !pages.has(v.slice(5)))
  return Object.fromEntries(
    Object.entries(value).flatMap(([k, v]) => (gone(k, v) ? [] : [[k, linkedTo(v, pages)]])),
  ) as T
}

/** Copy the slide a new page is a copy of, with what the page does not hold (SmartArt, click
 * triggers, hover links, a chart's workbook), to the place of page `k`. */
function insertCopy(opened: OpenedPptx, k: number, slide: string): boolean {
  const { deck, archive } = opened
  const copy = duplicateSlide(
    opened,
    deck.slides.findIndex((s) => s.path === slide),
  )
  if (!copy) return false
  for (const rel of archive.readRels(copy.path).values())
    if (rel.type.endsWith('/comments'))
      removeRelationshipAndCollectOwnedTarget(archive, copy.path, rel.id)
  // PowerPoint 365 names its comments part in the slide too
  const mark = /<p:ext\b[^>]*>\s*<\w+:commentRel\b[^>]*\/>\s*<\/p:ext>/
  if (mark.test(copy.bodySuffix)) {
    copy.bodySuffix = copy.bodySuffix.replace(mark, '')
    copy.structureDirty = true
  }
  // each slide has a number of its own, by which programs tell slides apart
  copy.bodySuffix = copy.bodySuffix.replace(
    /(<p14:creationId\b[^>]*\sval=")\d+/,
    (_, head: string) => {
      copy.structureDirty = true
      return head + crypto.getRandomValues(new Uint32Array(1))[0]
    },
  )
  const at = deck.slides.indexOf(copy)
  if (at !== k) moveSlide(opened, at, k)
  return true
}

/** Put slides in page order: sourced slides moved, copies of a slide copied from it, other new
 * pages inserted on their layout (when the package has none such, as for a page on none: on
 * the layout the page before them is saved on), slides no page comes from removed. Returns
 * what the copies came from, by page id. */
export function arrangeSlides(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  base: PptxBase,
  layouts: Set<string>,
  copied: ReadonlyMap<string, string> = new Map(),
): Map<string, Origin> {
  const copies = new Map<string, Origin>()
  doc.pages.forEach((page, k) => {
    const path = base.source.pages[page.id]?.slide
    const current = path ? opened.deck.slides.findIndex((s) => s.path === path) : -1
    if (current >= 0) {
      if (current !== k) moveSlide(opened, current, k)
      return
    }
    const origin = copiedFrom(page, doc, base, copied)
    if (origin && insertCopy(opened, k, origin.from.slide)) {
      copies.set(page.id, origin)
      return
    }
    const after = Math.max(0, k - 1)
    // the page's layout, else the one the page before is saved on (its new one, when the
    // save moves it to another)
    const layout = [page.layout, doc.pages[k - 1]?.layout].find((l) => l && layouts.has(l))
    if (layout) insertSlideWithLayout(opened, after, layout)
    else insertBlankSlide(opened, after)
    if (k === 0) moveSlide(opened, 1, 0)
  })
  for (let i = opened.deck.slides.length - 1; i >= doc.pages.length; i--) deleteSlide(opened, i)
  return copies
}

/** Change Layout on a slide of the original: its layout relationship points at `layout`
 * and the slide is read again (the engine's `setSlideLayout` would also add the layout's
 * empty placeholders, which the page does not have). */
export function relinkLayout(opened: OpenedPptx, index: number, layout: string): boolean {
  const path = opened.deck.slides[index]!.path
  const rels = path.replace(/([^/]+)$/, '_rels/$1.rels')
  const xml = opened.archive.readText(rels)
  const tag = xml && /<Relationship\b[^>]*\bType=["'][^"']*\/slideLayout["'][^>]*>/.exec(xml)?.[0]
  if (!xml || !tag) return false
  const from = path.split('/').slice(0, -1)
  const to = layout.split('/')
  let common = 0
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++
  const target = [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/')
  const next = tag.replace(/\bTarget=(["'])[^"']*\1/, () => `Target="${escapeXmlAttr(target)}"`)
  opened.archive.entries.set(rels, new TextEncoder().encode(xml.replace(tag, () => next)))
  return !!materializeSlide(opened, index)
}

/**
 * The page's placeholder text boxes (a title, a body…) as the placeholders of the same role
 * of the layout their slide is on, the slot each is written as: PowerPoint and a reopen
 * then see them as placeholders. A role the layout has not got is written as a text box.
 */
export function placeholderSlots(opened: OpenedPptx, index: number, page: Page) {
  const slots = new Map<string, PlaceholderSlot>()
  const layout = opened.deck.slides[index]!.layoutPath
  const info = layout && listSlideLayouts(opened.archive).find((l) => l.path === layout)
  if (!info) return slots
  const byRole = new Map(
    [...placeholderRoles(info.placeholders, opened.deck.size.cy)].map(([i, role]) => {
      const { type, idx } = info.placeholders[i]!
      return [role, { type, idx }]
    }),
  )
  for (const el of page.elements) {
    const slot = el.type === 'text' && el.placeholder && byRole.get(el.placeholder)
    if (!slot) continue
    slots.set(el.id, slot)
    byRole.delete(el.placeholder!)
  }
  return slots
}

/** A placeholder that takes its look (text) or place (a picture without a frame of its own)
 * from its layout; a chart or table always has its own frame (`p:xfrm`). */
export function fromLayout(e: SlideElement): boolean {
  const xml = patchedElementXml(e)
  return (
    /<p:ph\b/.test(xml) && (e.type === 'text' || e.type === 'shape' || !/<(?:a|p):xfrm\b/.test(xml))
  )
}

/** Move the shape with `spid` backwards until it sits right above `below` (or at the back). */
export function placeAbove(opened: OpenedPptx, index: number, spid: number, below: number | null) {
  for (let guard = 0; guard < 10_000; guard++) {
    const els = opened.deck.slides[index]!.elements
    const at = els.findIndex((e) => elementSpid(e) === spid)
    const target = below == null ? -1 : els.findIndex((e) => elementSpid(e) === below)
    if (at <= target + 1 || at <= 0) return
    if (!reorderElement(opened.deck.slides[index]!, els[at]!.id, 'backward')) return
  }
}

/** The page with each connector that only followed a height the canvas measured (`canonical`)
 * as it was: nobody moved it. */
export function unrouted(page: Page, was: Page | undefined): Page {
  const before = new Map(was?.elements.map((e) => [e.id, e]))
  const moved = page.elements.filter(
    (e) => e.type === 'line' && e.connector && before.has(e.id) && !same(e, before.get(e.id)),
  )
  if (!was || !moved.length) return page
  const now = new Map(page.elements.map((e) => [e.id, e]))
  // the page as it was, at the heights of now
  const shown = was.elements.map((e) => {
    if (e.type === 'line') return e.connector ? { ...e, connector: { ...e.connector } } : e
    return same(now.get(e.id), e) ? now.get(e.id)! : e
  })
  routeConnectors({ ...was, elements: shown })
  // a free end routed at one height after another comes back a rounding error away
  const near = (e: CanvasElement, s: CanvasElement) =>
    (['x', 'y', 'width', 'height'] as const).every((k) => Math.abs(e[k] - s[k]) < 0.01) &&
    same(e, { ...s, x: e.x, y: e.y, width: e.width, height: e.height })
  const only = new Set(
    moved.filter((e) =>
      near(
        e,
        shown.find((s) => s.id === e.id)!,
      ),
    ),
  )
  return {
    ...page,
    elements: page.elements.map((e) => (only.has(e) ? before.get(e.id)! : e)),
  }
}

/**
 * Connector glue onto the shapes as saved: PowerPoint's stCxn/endCxn name shape ids, and an
 * element written again has new ones. An end the document glues goes to its element; an
 * end glued only in the file (the import leaves out glue whose site is not ours) follows
 * its shape to the new id, and comes unglued when the shape went. Glue that does not
 * change leaves the connector's XML as it was.
 */
export function rebindConnectors(
  slide: Slide,
  page: Page,
  from: PptxSource['pages'][string],
  map: PptxSource['pages'][string]['elements'],
  children: Record<string, number[]>,
  rewritten: Written,
): void {
  // each element's shape ids now: top-level, in kept groups, and written again
  const now = new Map<string, number[]>()
  for (const el of page.elements) {
    const spids = map[el.id]
    if (Array.isArray(spids)) now.set(el.id, spids)
  }
  for (const [id, spids] of Object.entries(children)) now.set(id, spids)
  for (const w of rewritten) if (w.el.id !== w.top) now.set(w.el.id, [w.spid])
  // each original shape id, by the element it came from (a new shape may reuse a removed
  // one's id); null where that element went or is no longer the same number of shapes
  const moved = new Map<number, number | null>()
  for (const [id, spids] of [
    ...Object.entries(from.elements),
    ...Object.entries(from.children ?? {}),
  ]) {
    if (!Array.isArray(spids)) continue
    const after = now.get(id)
    spids.forEach((spid, i) => moved.set(spid, after?.length === spids.length ? after[i]! : null))
  }
  // a connector in a group keeps its glue in the group's XML: its ends follow their shapes
  // here, and an end the document glues goes to its element below
  for (const live of slide.elements) {
    if (live.type !== 'group') continue
    const xml = live.anchor.originalXml.replace(
      /(<a:(?:st|end)Cxn\b[^>]*?\bid=["'])(\d+)(["'][^>]*\/>)/g,
      (tag, head: string, id: string, tail: string) => {
        const to = moved.get(Number(id))
        return to === undefined ? tag : to === null ? '' : head + to + tail
      },
    )
    if (xml === live.anchor.originalXml) continue
    live.anchor.originalXml = xml
    slide.structureDirty = true
  }
  // every element on the page, groups' children too: a group written again is its
  // children's shapes on the slide, and a kept one holds them in its XML
  const all = new Map<string, CanvasElement>()
  const walk = (els: CanvasElement[]) => {
    for (const e of els) {
      all.set(e.id, e)
      if (e.type === 'group') walk(e.children)
    }
  }
  walk(page.elements)
  const shapesOf = (id: string) => children[id] ?? map[id]
  for (const line of all.values()) {
    const spids = shapesOf(line.id)
    if (line.type !== 'line' || !Array.isArray(spids) || spids.length !== 1) continue
    const live = slide.elements.find((e) => elementSpid(e) === spids[0])
    const cxnSp = new RegExp(
      `<p:cxnSp\\b(?:(?!</p:cxnSp>)[\\s\\S])*?<p:cNvPr\\b[^>]*\\sid=["']${spids[0]}["'][\\s\\S]*?</p:cxnSp>`,
    )
    const group = live
      ? undefined
      : slide.elements.find((e) => e.type === 'group' && cxnSp.test(e.anchor.originalXml))
    if (!live && !group) continue
    const patch: Parameters<typeof setElementConnection>[2] = {}
    for (const which of ['start', 'end'] as const) {
      const glued = line.connector?.[which]
      const target = glued && all.get(glued.id)
      const ids = glued && shapesOf(glued.id)
      // a group written again is its children's shapes, which glue cannot name
      const one =
        target &&
        Array.isArray(ids) &&
        ids.length === 1 &&
        (target.type !== 'group' || same(ids, from.elements[glued.id]))
          ? ids[0]!
          : undefined
      if (group) {
        // its XML names the shapes as saved already (above); a shape written after the
        // group's connector was had no id for it then
        const was = cxnRef(cxnSp.exec(group.anchor.originalXml)![0], which === 'end' ? 'end' : 'st')
        if (one != null && was?.id !== one) patch[which] = { id: one, idx: glued!.site }
        continue
      }
      const was = cxnRef(live!.anchor.originalXml, which === 'end' ? 'end' : 'st')
      let next: { id: number; idx: number } | null | undefined
      if (one != null)
        // the file's own site stays while the glue still names that shape
        next =
          was && moved.get(was.id) === one
            ? { id: one, idx: was.idx }
            : { id: one, idx: glued!.site }
      else if (was && moved.has(was.id)) {
        const id = moved.get(was.id)
        next = id == null ? null : { id, idx: was.idx }
      }
      if (next === undefined || (next && was && next.id === was.id && next.idx === was.idx))
        continue
      patch[which] = next
    }
    if (!Object.keys(patch).length) continue
    if (live) setElementConnection(slide, live.id, patch)
    else {
      // both branches of a markup-compatibility block carry the connector
      const every = new RegExp(cxnSp.source, 'g')
      const xml = group!.anchor.originalXml.replace(every, (x) => patchConnectionXml(x, patch) ?? x)
      if (xml === group!.anchor.originalXml) continue
      group!.anchor.originalXml = xml
      slide.structureDirty = true
    }
  }
}

/**
 * Only the presentation's slide size. The engine's `setSlideSize` also rescales every
 * slide and master, but the document already holds the geometry the user chose
 * (content scaled or not): changed elements are written from it, the rest stay.
 */
export function writeSlideSize(opened: OpenedPptx, cx: number, cy: number) {
  const path = 'ppt/presentation.xml'
  const xml = opened.archive.readText(path)
  const tag = xml && /<p:sldSz\b[^>]*?\/?>/.exec(xml)?.[0]
  if (!xml || !tag) return
  const sized = tag
    .replace(/\bcx=["']\d+["']/, `cx="${cx}"`)
    .replace(/\bcy=["']\d+["']/, `cy="${cy}"`)
    // a custom size: PowerPoint names a preset only when the size is that preset's
    .replace(/\s+type=["'][^"']*["']/, '')
  opened.archive.entries.set(path, new TextEncoder().encode(xml.replace(tag, () => sized)))
  opened.deck.size = { cx, cy }
}

/**
 * Whether the layout of new slide `index` draws the page's master graphics: they are
 * those the master draws on a slide of the original on that layout (with none, those of
 * the master and layout pages as opened, as New Slide gives them). A slide pasted from
 * another deck (Keep Source Formatting), or one whose graphics were hidden, does not fit.
 */
export function mastersFit(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  page: Page,
  base: PptxBase,
): boolean {
  const slide = opened.deck.slides[index]!
  const key = (p: Page, drawn: (el: CanvasElement) => boolean) =>
    canonical(p.elements.filter((el) => el.master && drawn(el)).map(graphic))
  const want = key(page, () => true)
  const layoutNow = new Map(doc.pages.map((p) => [p.id, p.layout]))
  let compared = false
  for (const p of base.snapshot.pages) {
    // a slide this save moves to another layout does not show what that layout draws
    if (layoutNow.get(p.id) !== p.layout) continue
    const from = base.source.pages[p.id]
    const other = from && opened.deck.slides.find((s) => s.path === from.slide)
    if (!other || other.masterSpHidden) continue
    if (other.layoutPath !== slide.layoutPath) continue
    // what the master draws there (a graphic a save wrote onto the slide is the slide's)
    if (key(p, (el) => from.elements[el.id] === 'decoration') === want) return true
    compared = true
  }
  if (compared) return false
  // no slide on this layout to compare with: what the master and the layout draw, as the
  // deck was opened (Slide Master view's pages); else no graphics fit a layout that has none
  const drawn = masterGraphicsFor({ ...base.snapshot, pages: [] }, slide.layoutPath ?? '')
  if (drawn) return canonical(drawn.map(graphic)) === want
  return want === '[]' && !slide.decorations?.length
}

/** Write a page that has no slide to keep from scratch, as the export does. Returns what
 * was written, and whether the page's master graphics were left to the master. */
export async function writeNewPage(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  page: Page,
  base: PptxBase,
  load: LoadImage,
  notice: ExportNotice[],
  books: ChartBooks,
): Promise<{ written: Written; fits: boolean }> {
  // a new slide may bring its layout's empty placeholders: start empty, as the page says
  for (const el of [...opened.deck.slides[index]!.elements])
    deleteElement(opened, opened.deck.slides[index]!, el.id)
  background(opened, opened.deck.slides[index]!, page.background)
  if (page.backgroundImage)
    await backgroundImage(opened, opened.deck.slides[index]!, page.backgroundImage, load)
  const pages = doc.pages.map((p) => p.id)
  // master graphics that are this layout's stay the master's: the new slide shows them;
  // others (docs/spec/pptx-mapping.md) are written as the slide's own, the master's hidden
  const fits = mastersFit(opened, index, doc, page, base)
  if (!fits) setSlideBgGraphicsHidden(opened, opened.deck.slides[index]!, true)
  const own = fits ? page.elements.filter((el) => !el.master) : page.elements
  // on its own layout, its placeholders are that layout's
  const slots =
    opened.deck.slides[index]!.layoutPath === page.layout
      ? placeholderSlots(opened, index, page)
      : undefined
  const written = await writeElements(opened, index, own, load, notice, pages, slots, books)
  writeSlideSettings(opened, index, doc, page, written, notice)
  return { written, fits }
}

/**
 * Slide Master view's edits that PowerPoint's master and layout parts take back: the
 * background, and the moves, resizes, deletions and hiding of their own shapes. The rest
 * reaches PowerPoint through the slides (docs/spec/editors.md, Slide Master view).
 */
export async function writeMasters(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  base: PptxBase,
  load: LoadImage,
  source: PptxSource,
): Promise<void> {
  if (!base.source.masters) return
  source.masters = {}
  const before = new Map((base.snapshot.masters ?? []).map((m) => [m.id, m]))
  // the layouts before their master: a box without a place of its own is read at its master's,
  // and would be moved twice once that is written
  for (const mp of [...(doc.masters ?? [])].reverse()) {
    const from = base.source.masters[mp.id]
    const old = before.get(mp.id)
    if (!from || !old) continue
    const map: Record<string, number[]> = {}
    source.masters[mp.id] = { ...from, elements: map }
    // a renamed layout (the agent's renameLayout): its `<p:cSld name>`
    const xml = mp.name !== old.name ? opened.archive.readText(from.part) : undefined
    if (xml)
      opened.archive.entries.set(
        from.part,
        new TextEncoder().encode(
          // the start tag by its quoted attributes (a raw `>` may stand in one); a function,
          // so a name with `$&` or `$1` stays literal
          xml.replace(
            /<p:cSld\b(?:\s+[\w:]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*>/,
            () => `<p:cSld name="${escapeXmlAttr(mp.name)}">`,
          ),
        ),
      )
    if (same(mp.page, old.page)) {
      Object.assign(map, from.elements)
      continue
    }
    const part = masterOfOwnIds(opened.archive, from.part)
    if (!part) continue
    const now = new Map(mp.page.elements.map((e) => [e.id, e]))
    for (const was of old.page.elements) {
      const spids = from.elements[was.id] ?? []
      const live = part.elements.find((e) => spids.includes(elementSpid(e) ?? -1))
      const el = now.get(was.id)
      if (!live) continue
      if (!el) {
        deleteElement(opened, part, live.id)
        continue
      }
      map[el.id] = spids
      if (!same(el, was) && !same(placementOf(el), placementOf(was))) moveFrame(live, el, was)
    }
    hideInPlace(part, mp.page.elements, old.page.elements, from)
    if (
      !same(mp.page.background, old.page.background) ||
      !same(mp.page.backgroundImage, old.page.backgroundImage)
    ) {
      background(opened, part, mp.page.background)
      if (mp.page.backgroundImage)
        await backgroundImage(opened, part, mp.page.backgroundImage, load)
    }
    opened.archive.entries.set(from.part, new TextEncoder().encode(patchSlideXml(part)))
  }
}
