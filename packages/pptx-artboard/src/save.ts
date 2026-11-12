// SPDX-License-Identifier: Apache-2.0
// Saving a deck onto the .pptx it was opened from (docs/spec/pptx-mapping.md, Saving onto
// the original): untouched slides and elements keep their bytes; only what changed is
// rewritten, through the same writers as the export.
import {
  masterGraphicsFor,
  pageContext,
  sectionRanges,
  type ArtboardDocument,
  type CanvasElement,
  type GroupElement,
  type Page,
} from '@gladoffice/artboard/model'
import {
  cleanupSupersededSlideResources,
  cNvPrIdsInXml,
  deleteElement,
  deleteSlide,
  elementSpid,
  escapeXmlAttr,
  groupChildSlices,
  insertBlankSlide,
  insertSlideWithLayout,
  listSlideLayouts,
  materializeSlide,
  moveSlide,
  openPptx,
  parseMasterPart,
  patchedElementXml,
  patchElementXfrm,
  patchGroupChildXml,
  patchSlideXml,
  pruneTimingForSpids,
  reorderElement,
  savePptx,
  setSlideAdvanceTime,
  setSlideHidden,
  setSlideNotes,
  setElementConnection,
  setElementLink,
  setSlideBgGraphicsHidden,
  type GroupElement as PptxGroup,
  type OpenedPptx,
  type Slide,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import {
  background,
  backgroundImage,
  exportPptx,
  linkTarget,
  loadDataUrl,
  writeElements,
  writeLinks,
  writeTiming,
  animatedOf,
  cameraAnimated,
  writeSections,
  writeTransition,
  type ExportNotice,
  type LoadImage,
  type PlaceholderSlot,
  type Written,
} from './export'
import { placeholderRoles, type PptxSource } from './import'
import { writeComments } from './comments'
import { writeTheme } from './theme'
import { writeDefaultShape } from './defaults'
import { writeGuides } from './guides'
import { writeCustomShows } from './custom-shows'
import { writeShowAnimation } from './show-props'
import { emu, EMU_PER_PX } from './units'
import {
  canonicalMediaTargetXml,
  patchMediaTimingXml,
  readMediaTiming,
  retargetMediaTiming,
} from './media-timing'
import { frameMarkers } from './frame'

/** The package a deck was opened from, what each page came from, and the deck as loaded. */
export interface PptxBase {
  bytes: Uint8Array
  source: PptxSource
  snapshot: ArtboardDocument
}

/** JSON with sorted keys and no undefined values: equal data gives equal strings. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
            .map((k) => [k, (v as Record<string, unknown>)[k]]),
        )
      : v,
  )
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)

/** A picture changed only in its frame (position, size, rotation), or a group only moved
 * or turned: a resized group scales its children, which the group's frame cannot say;
 * nor can a resized picture cut to a shape say its outline at the new size (a pill's
 * or an arch's round ends stay round, docs/spec/editors.md, Pictures cut to a shape). */
const frameOnly = (el: CanvasElement, was: CanvasElement): boolean =>
  ((el.type === 'image' &&
    was.type === 'image' &&
    !(el.mask && (el.width !== was.width || el.height !== was.height))) ||
    (el.type === 'group' && el.width === was.width && el.height === was.height) ||
    // a 3D model's block takes the new frame in both branches (docs/spec/pptx-3d.md)
    (el.type === 'model3d' && was.type === 'model3d')) &&
  same(
    { ...el, x: 0, y: 0, width: 0, height: 0, rotation: 0 },
    { ...was, x: 0, y: 0, width: 0, height: 0, rotation: 0 },
  )

const hasMissingPicture = (el: CanvasElement): boolean =>
  el.type === 'group' ? el.children.some(hasMissingPicture) : el.type === 'image' && !el.src

/** an empty frame whose original shapes (`spids` in `xml`) are an exported empty frame,
 * which is written again as one (docs/spec/pptx-mapping.md, Empty picture frames) */
const fromFrame = (el: CanvasElement, xml: string, spids: number[] | undefined): boolean => {
  if (el.type !== 'image' || el.src || !spids?.length) return false
  const marked = frameMarkers(xml)
  return spids.every((spid) => marked.has(spid))
}

const findBySpid = (opened: OpenedPptx, index: number, spid: number) =>
  opened.deck.slides[index]!.elements.find((e) => elementSpid(e) === spid)

/** Put slides in page order: sourced slides moved, new pages inserted on their layout
 * (when the package has none such, as for a page on none: on the layout the page before
 * them is saved on), slides no page comes from removed. */
function arrangeSlides(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  base: PptxBase,
  layouts: Set<string>,
): void {
  doc.pages.forEach((page, k) => {
    const path = base.source.pages[page.id]?.slide
    const current = path ? opened.deck.slides.findIndex((s) => s.path === path) : -1
    if (current >= 0) {
      if (current !== k) moveSlide(opened, current, k)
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
}

/** Change Layout on a slide of the original: its layout relationship points at `layout`
 * and the slide is read again (the engine's `setSlideLayout` would also add the layout's
 * empty placeholders, which the page does not have). */
function relinkLayout(opened: OpenedPptx, index: number, layout: string): boolean {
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
function placeholderSlots(opened: OpenedPptx, index: number, page: Page) {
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
function fromLayout(e: SlideElement): boolean {
  const xml = patchedElementXml(e)
  return (
    /<p:ph\b/.test(xml) && (e.type === 'text' || e.type === 'shape' || !/<(?:a|p):xfrm\b/.test(xml))
  )
}

/** Move the shape with `spid` backwards until it sits right above `below` (or at the back). */
function placeAbove(opened: OpenedPptx, index: number, spid: number, below: number | null) {
  for (let guard = 0; guard < 10_000; guard++) {
    const els = opened.deck.slides[index]!.elements
    const at = els.findIndex((e) => elementSpid(e) === spid)
    const target = below == null ? -1 : els.findIndex((e) => elementSpid(e) === below)
    if (at <= target + 1 || at <= 0) return
    if (!reorderElement(opened.deck.slides[index]!, els[at]!.id, 'backward')) return
  }
}

/**
 * Connector glue onto the shapes as saved: PowerPoint's stCxn/endCxn name shape ids, and an
 * element written again has new ones. An end the document glues goes to its element; an
 * end glued only in the file (the import leaves out glue whose site is not ours) follows
 * its shape to the new id, and comes unglued when the shape went. Glue that does not
 * change leaves the connector's XML as it was.
 */
function rebindConnectors(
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
  for (const line of page.elements) {
    const spids = map[line.id]
    if (line.type !== 'line' || !Array.isArray(spids) || spids.length !== 1) continue
    const live = slide.elements.find((e) => elementSpid(e) === spids[0])
    if (!live) continue
    const patch: Parameters<typeof setElementConnection>[2] = {}
    for (const which of ['start', 'end'] as const) {
      const glued = line.connector?.[which]
      const was = live.connection?.[which]
      const target = glued && page.elements.find((e) => e.id === glued.id)
      const ids = glued && map[glued.id]
      // a group written again is its children's shapes, which glue cannot name
      const one =
        target &&
        Array.isArray(ids) &&
        ids.length === 1 &&
        (target.type !== 'group' || same(ids, from.elements[glued.id]))
          ? ids[0]!
          : undefined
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
    if (Object.keys(patch).length) setElementConnection(slide, live.id, patch)
  }
  // a connector in a group keeps its glue in the group's XML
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
}

/**
 * Only the presentation's slide size. The engine's `setSlideSize` also rescales every
 * slide and master, but the document already holds the geometry the user chose
 * (content scaled or not): changed elements are written from it, the rest stay.
 */
function writeSlideSize(opened: OpenedPptx, cx: number, cy: number) {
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

/** A master graphic as slides compare it: without its ids or what a .pptx does not hold
 * (an unlocked one is the same graphic), and a slide number or date without the number or
 * date it shows (each slide shows its own). */
function graphic(el: CanvasElement): unknown {
  const { id: _id, locked: _locked, role: _role, section: _section, ...rest } = el
  if (el.type === 'group') return { ...rest, children: el.children.map(graphic) }
  if (el.type === 'text' && el.field) return { ...rest, text: '', paragraphs: undefined }
  return rest
}

/**
 * Whether the layout of new slide `index` draws the page's master graphics: they are
 * those the master draws on a slide of the original on that layout (with none, those of
 * the master and layout pages as opened, as New Slide gives them). A slide pasted from
 * another deck (Keep Source Formatting), or one whose graphics were hidden, does not fit.
 */
function mastersFit(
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
async function writeNewPage(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  page: Page,
  base: PptxBase,
  load: LoadImage,
  notice: ExportNotice[],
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
  const written = await writeElements(opened, index, own, load, notice, pages, slots)
  writeLinks(opened, index, doc, written)
  const animated = [
    ...cameraAnimated(page, pageContext(doc, page), written, (effect) =>
      notice.push({ page: index, kind: 'animation-effect', element: effect }),
    ),
    ...written.flatMap(({ spid, el }) => animatedOf(spid, el)),
  ]
  if (animated.length) writeTiming(opened, index, animated, notice)
  if (page.transition || page.transitionSound)
    writeTransition(
      opened,
      index,
      page.transition,
      (effect) => notice.push({ page: index, kind: 'animation-effect', element: effect }),
      page.transitionSound,
    )
  if (page.advanceAfter !== undefined)
    setSlideAdvanceTime(opened.deck.slides[index]!, page.advanceAfter)
  if (page.hidden) setSlideHidden(opened.deck.slides[index]!, true)
  if (page.notes) setSlideNotes(opened, index, page.notes)
  return { written, fits }
}

export async function savePptxOnto(
  doc: ArtboardDocument,
  base: PptxBase,
  options: { loadImage?: LoadImage } = {},
): Promise<{ bytes: Uint8Array; notice: ExportNotice[]; source: PptxSource }> {
  const load = options.loadImage ?? loadDataUrl
  const notice: ExportNotice[] = []
  const opened = await openPptx(base.bytes)
  // a PowerPoint 365 3D model keeps its own frame; its code loads only for a deck with a
  // GLB part (scene3d-embed.md, Budgets)
  if (!model3dFrames && [...opened.archive.entries.keys()].some((path) => /\.glb$/i.test(path)))
    model3dFrames = await import('./model3d')
  // a deck saved with no slides has none to insert new ones after: export afresh
  if (!opened.deck.slides.length) return exportPptx(doc, options)
  const layouts = new Set(listSlideLayouts(opened.archive).map((l) => l.path))
  arrangeSlides(opened, doc, base, layouts)
  // the slide size is the document's, whether or not any page changed with it
  if (doc.width !== base.snapshot.width || doc.height !== base.snapshot.height)
    writeSlideSize(opened, emu(doc.width), emu(doc.height))
  const before = new Map(base.snapshot.pages.map((p) => [p.id, p]))
  const source: PptxSource = { pages: {} }

  for (const [index, page] of doc.pages.entries()) {
    const from = base.source.pages[page.id]
    const old = before.get(page.id)
    const map: PptxSource['pages'][string]['elements'] = {}
    const entry: PptxSource['pages'][string] = {
      slide: opened.deck.slides[index]!.path,
      elements: map,
    }
    source.pages[page.id] = entry
    const comments = (before?: PptxSource['pages'][string]['comments']) => {
      const refs = writeComments(opened, index, page.comments, before)
      if (Object.keys(refs).length) entry.comments = refs
    }

    if (!from || !old) {
      const { written, fits } = await writeNewPage(opened, index, doc, page, base, load, notice)
      for (const w of written) ((map[w.top] ??= []) as number[]).push(w.spid)
      if (fits) for (const el of page.elements) if (el.master) map[el.id] = 'decoration'
      comments()
      continue
    }
    if (same(page, old)) {
      Object.assign(map, from.elements)
      if (from.children) entry.children = from.children
      if (from.comments) entry.comments = from.comments
      continue
    }

    // which elements stay as they are, and which the user changed, added or removed
    const oldById = new Map(old.elements.map((e) => [e.id, e]))
    const originalMedia = new Map(
      readMediaTiming(opened.deck.slides[index]!.bodySuffix, { preserveXml: true }).map((m) => [
        m.spid,
        m,
      ]),
    )
    // Change Layout: the slide goes on the page's new layout, and its placeholders that
    // would take their look or place from it are written again as the page has them
    const relaid =
      !!page.layout &&
      page.layout !== old.layout &&
      layouts.has(page.layout) &&
      relinkLayout(opened, index, page.layout)
    const onLayout = new Set(
      relaid ? opened.deck.slides[index]!.elements.filter(fromLayout).map(elementSpid) : [],
    )
    // a placeholder written again on a slide on the page's layout is that layout's
    const slots =
      opened.deck.slides[index]!.layoutPath === page.layout
        ? placeholderSlots(opened, index, page)
        : undefined
    const stays = (mapped: PptxSource['pages'][string]['elements'][string] | undefined) =>
      !Array.isArray(mapped) || !mapped.some((spid) => onLayout.has(spid))
    const kept = new Set<string>()
    /** the children of kept groups: their shape ids in the group */
    const children: Record<string, number[]> = {}
    const patched = new Set<string>()
    let replaced = false
    const keepGroup = async (el: GroupElement, was: GroupElement, spid: number) => {
      const live = findBySpid(opened, index, spid)
      const done =
        live?.type === 'group' &&
        (await patchGroup(opened, index, doc, el, was, live, from.children ?? {}, load, notice))
      if (!done) return false
      Object.assign(children, done.ids)
      // a child written again has a new shape id: the timing follows it
      if (done.written) replaced = true
      return true
    }
    for (const el of page.elements) {
      const was = oldById.get(el.id)
      const mapped = from.elements[el.id]
      if (!stays(mapped)) continue
      if (was && mapped && same(el, was)) kept.add(el.id)
      // a picture only moved, resized or turned, or a group only moved or turned, keeps
      // its original (a chart, an OLE object, an SVG keep what they are): its frame is
      // patched in place
      else if (was && Array.isArray(mapped) && mapped.length === 1 && frameOnly(el, was)) {
        const live = findBySpid(opened, index, mapped[0]!)
        if (live) {
          if (moveFrame(live, el, was)) opened.deck.slides[index]!.structureDirty = true
          kept.add(el.id)
        }
      }
      // any other change to a group keeps the children the user did not change; only
      // the others are written again, inside it
      else if (
        was?.type === 'group' &&
        el.type === 'group' &&
        Array.isArray(mapped) &&
        mapped.length === 1 &&
        (await keepGroup(el, was, mapped[0]!))
      ) {
        kept.add(el.id)
        patched.add(el.id)
      }
      // an object shown without a picture cannot be written again: its original stays
      // (a move or resize is lost, never the object), and the save says so; an exported
      // empty frame is written again as one
      else if (
        was &&
        Array.isArray(mapped) &&
        hasMissingPicture(el) &&
        !fromFrame(el, findBySpid(opened, index, mapped[0]!)?.anchor.originalXml ?? '', mapped)
      ) {
        kept.add(el.id)
        notice.push({ page: index, kind: 'image-source', element: el.name ?? el.id })
      }
    }
    for (const el of page.elements)
      if (el.type === 'group' && kept.has(el.id) && !patched.has(el.id))
        for (const c of el.children) {
          const ids = from.children?.[c.id]
          if (ids) children[c.id] = ids
        }
    if (Object.keys(children).length) entry.children = children
    // master graphics that are not the new layout's are the slide's own from now on
    const decorationsChanged =
      (relaid && !mastersFit(opened, index, doc, page, base)) ||
      old.elements.some((e) => from.elements[e.id] === 'decoration' && !kept.has(e.id))
    // remove what changed or went: only shapes the import brought in, never ones it skipped
    const remove = (spids: number[]) => {
      for (const spid of spids) {
        const live = findBySpid(opened, index, spid)
        if (live) {
          const slide = opened.deck.slides[index]!
          if (originalMedia.has(spid))
            slide.bodySuffix = canonicalMediaTargetXml(slide.bodySuffix, spid)
          deleteElement(opened, slide, live.id)
        }
      }
    }
    const onPage = new Set(page.elements.map((e) => e.id))
    for (const el of old.elements) {
      const mapped = from.elements[el.id]
      if (kept.has(el.id) || !Array.isArray(mapped)) continue
      // a changed element's original goes once its new version is written (below)
      if (!onPage.has(el.id)) remove(mapped)
    }
    // the master's shapes no longer fit: hide them (whatever the slide said before) and
    // write the slide's own copies
    if (decorationsChanged) setSlideBgGraphicsHidden(opened, opened.deck.slides[index]!, true)
    // A new stacking order moves unchanged elements too; otherwise they keep their
    // place among the shapes the import skipped.
    const keptOrder = (ids: string[]) => ids.filter((id) => oldById.has(id) && onPage.has(id))
    const restacked =
      keptOrder(old.elements.map((e) => e.id)).join() !==
      keptOrder(page.elements.map((e) => e.id)).join()
    // write the rest in page order, each right above the element before it
    let below: number | null = null
    const rewritten: Written = []
    for (const el of page.elements) {
      const mapped = from.elements[el.id]
      if (kept.has(el.id) && Array.isArray(mapped)) {
        map[el.id] = mapped
        if (restacked)
          for (const spid of mapped) {
            placeAbove(opened, index, spid, below)
            below = spid
          }
        else below = mapped.at(-1) ?? below
        continue
      }
      if (kept.has(el.id)) {
        map[el.id] = mapped!
        if (!decorationsChanged) continue
      }
      const failures = notice.length
      const written = await writeElements(
        opened,
        index,
        [el],
        load,
        notice,
        doc.pages.map((p) => p.id),
        slots,
      )
      // An incomplete replacement keeps the original, including all group children.
      // Remove any children already written before a picture failed to load.
      if (notice.length > failures && Array.isArray(mapped)) {
        remove(written.map((w) => w.spid))
        map[el.id] = mapped
        below = mapped.at(-1) ?? below
        continue
      }
      if (Array.isArray(mapped) && !kept.has(el.id)) remove(mapped)
      writeLinks(opened, index, doc, written)
      for (const w of written) {
        placeAbove(opened, index, w.spid, below)
        below = w.spid
      }
      map[el.id] = written.map((w) => w.spid)
      rewritten.push(...written)
      replaced = true
    }
    rebindConnectors(opened.deck.slides[index]!, page, from, map, children, rewritten)
    if (
      !same(page.background, old.background) ||
      !same(page.backgroundImage, old.backgroundImage)
    ) {
      background(opened, opened.deck.slides[index]!, page.background)
      if (page.backgroundImage)
        await backgroundImage(opened, opened.deck.slides[index]!, page.backgroundImage, load)
    }
    const animationsChanged =
      !same(page.camera, old.camera) ||
      page.elements.some(
        (e) =>
          !same(e.animation, oldById.get(e.id)?.animation) ||
          !same(e.animations, oldById.get(e.id)?.animations) ||
          (!!page.camera && !same(e.depth, oldById.get(e.id)?.depth)),
      )
    if (replaced || animationsChanged) {
      const animated = page.elements.flatMap((e) => {
        const spids = map[e.id]
        const own = Array.isArray(spids) && spids[0] != null ? animatedOf(spids[0], e) : []
        // a kept group's children keep their own animations
        if (e.type !== 'group' || !kept.has(e.id)) return own
        return own.concat(
          e.children.flatMap((c) => {
            const spid = children[c.id]?.[0]
            return spid != null ? animatedOf(spid, c) : []
          }),
        )
      })
      const targets = page.elements.flatMap((e) =>
        (Array.isArray(map[e.id]) ? (map[e.id] as (number | null)[]) : []).flatMap((spid) =>
          spid != null ? [{ spid, top: e.id }] : [],
        ),
      )
      const camera = cameraAnimated(page, pageContext(doc, page), targets, (effect) =>
        notice.push({ page: index, kind: 'animation-effect', element: effect }),
      )
      writeTiming(opened, index, [...camera, ...animated], notice)
    }
    // Replacing a clip must not reset unmodeled playback settings such as mute.
    const retarget = (el: CanvasElement, before: unknown, after: unknown) => {
      if (el.type !== 'media') return []
      const previous = Array.isArray(before) ? originalMedia.get(before[0]!) : undefined
      return previous && previous.kind === el.kind && Array.isArray(after) && after[0] != null
        ? [retargetMediaTiming(previous, after[0], !!el.loop)]
        : []
    }
    const media = page.elements.flatMap((el) =>
      el.type === 'group' && kept.has(el.id)
        ? el.children.flatMap((c) => retarget(c, from.children?.[c.id], children[c.id]))
        : retarget(el, from.elements[el.id], map[el.id]),
    )
    const live = opened.deck.slides[index]!
    const timing = patchMediaTimingXml(live.bodySuffix, media)
    if (timing !== live.bodySuffix) {
      live.bodySuffix = timing
      live.structureDirty = true
    }
    if (!same(page.transition, old.transition) || !same(page.transitionSound, old.transitionSound))
      writeTransition(
        opened,
        index,
        page.transition,
        (effect) => notice.push({ page: index, kind: 'animation-effect', element: effect }),
        page.transitionSound,
      )
    if (page.advanceAfter !== old.advanceAfter)
      setSlideAdvanceTime(opened.deck.slides[index]!, page.advanceAfter ?? null)
    if (!!page.hidden !== !!old.hidden) setSlideHidden(opened.deck.slides[index]!, !!page.hidden)
    if ((page.notes ?? '') !== (old.notes ?? '')) setSlideNotes(opened, index, page.notes ?? '')
    if (!same(page.comments, old.comments)) comments(from.comments)
    else if (from.comments) entry.comments = from.comments
  }
  await writeMasters(opened, doc, base, load, source)
  // sections only when they changed: untouched decks keep presentation.xml as it was
  const shape = (d: ArtboardDocument) =>
    JSON.stringify(sectionRanges(d).map((r) => [r.section.name, r.pages]))
  if (shape(doc) !== shape(base.snapshot)) writeSections(opened, doc)
  // the theme only when it changed: untouched decks keep their theme parts
  if (doc.theme && !same(doc.theme, base.snapshot.theme)) writeTheme(opened, doc.theme)
  if (!same(doc.defaultShape, base.snapshot.defaultShape))
    writeDefaultShape(opened, doc.defaultShape)
  if (!same(doc.guides, base.snapshot.guides)) writeGuides(opened, doc.guides)
  // custom shows point at slides: rewritten when they or the slides changed
  const slideIds = (d: ArtboardDocument) => d.pages.map((p) => p.id).join(' ')
  if (
    (doc.customShows?.length || base.snapshot.customShows?.length) &&
    (!same(doc.customShows, base.snapshot.customShows) || slideIds(doc) !== slideIds(base.snapshot))
  )
    writeCustomShows(opened, doc)
  // the motion policy, only when it changed (motion.md, 9.27)
  const never = (d: ArtboardDocument) =>
    d.motion?.policy === 'never' || d.motion?.policy === 'hover-only'
  if (never(doc) !== never(base.snapshot)) writeShowAnimation(opened, !never(doc))
  return { bytes: await savePptx(opened), notice, source }
}

/**
 * Slide Master view's edits that PowerPoint's master and layout parts take back: the
 * background, and the moves, resizes and deletions of their own shapes. The rest reaches
 * PowerPoint through the slides (docs/spec/editors.md, Slide Master view).
 */
async function writeMasters(
  opened: OpenedPptx,
  doc: ArtboardDocument,
  base: PptxBase,
  load: LoadImage,
  source: PptxSource,
): Promise<void> {
  if (!base.source.masters) return
  source.masters = {}
  const before = new Map((base.snapshot.masters ?? []).map((m) => [m.id, m]))
  for (const mp of doc.masters ?? []) {
    const from = base.source.masters[mp.id]
    const old = before.get(mp.id)
    if (!from || !old) continue
    const map: Record<string, number[]> = {}
    source.masters[mp.id] = { part: from.part, elements: map }
    if (same(mp.page, old.page)) {
      Object.assign(map, from.elements)
      continue
    }
    const part = parseMasterPart(opened.archive, from.part)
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
      if (!same(placementOf(el), placementOf(was))) moveFrame(live, el, was)
    }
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

const placementOf = (e: CanvasElement) => [e.x, e.y, e.width, e.height, e.rotation]

/** Moves a shape's frame in place by the element's change, so whatever its own box adds
 * (and its exact EMU values) stays as it was; the shape's XML is otherwise untouched.
 * True when the XML was rewritten here (a 3D model's two branches, docs/spec/pptx-3d.md),
 * so the slide must be written again. */
/** the 3D model frame code, loaded by the first save of a deck with a GLB part */
let model3dFrames: typeof import('./model3d') | null = null

function moveFrame(live: SlideElement, el: CanvasElement, was: CanvasElement): boolean {
  const o = live.transform.offset
  live.transform = {
    ...live.transform,
    offset: {
      x: o.x + emu(el.x - was.x),
      y: o.y + emu(el.y - was.y),
      cx: Math.max(1, o.cx + emu(el.width - was.width)),
      cy: Math.max(1, o.cy + emu(el.height - was.height)),
    },
    rot: (live.transform.rot ?? 0) + Math.round((el.rotation - was.rotation) * 60000),
  }
  if (model3dFrames?.isModel3d(live.anchor.originalXml)) {
    const { offset, rot } = live.transform
    live.anchor.originalXml = model3dFrames.setModel3dFrame(live.anchor.originalXml, {
      ...offset,
      rot,
    })
    return true
  }
  live.dirtyTransform = true
  return false
}

/** An element apart from its place, size and turn; a group's children relative to its
 * box, so a group scaled with its children has the same content. */
function content(el: CanvasElement): unknown {
  const own = { ...el, x: 0, y: 0, width: 0, height: 0, rotation: 0 }
  if (el.type !== 'group') return own
  const part = (v: number, of: number) => Math.round((v / of) * 1e4)
  return {
    ...own,
    children: el.children.map((c) => [
      content(c),
      part(c.x, el.width),
      part(c.y, el.height),
      part(c.width, el.width),
      part(c.height, el.height),
      c.rotation,
    ]),
  }
}

const hasMedia = (el: CanvasElement): boolean =>
  el.type === 'group' ? el.children.some(hasMedia) : el.type === 'media'

/** A child of a flipped group as it is in the group's own child space: the import mirrors
 * them, and mirroring again undoes it. */
function unflip(c: CanvasElement, w: number, h: number, flipH: boolean, flipV: boolean) {
  if (!flipH && !flipV) return c
  const m = { ...c } as CanvasElement
  if (flipH) m.x = w - c.x - c.width
  if (flipV) m.y = h - c.y - c.height
  if (m.type === 'shape' || m.type === 'image') {
    if (flipH) m.flipH = !m.flipH
    if (flipV) m.flipV = !m.flipV
  }
  if (flipH !== flipV) m.rotation = -c.rotation || 0
  if (m.type === 'group')
    m.children = m.children.map((child) => unflip(child, m.width, m.height, flipH, flipV))
  return m
}

/** A group's opacity as Export writes it: PowerPoint has none for a group, so it goes
 * into the shapes in it; kept pictures and text keep their XML and do not fade. */
function faded(c: CanvasElement, opacity: number): CanvasElement {
  if (opacity === 1) return c
  if (c.type === 'shape') return { ...c, opacity: c.opacity * opacity }
  if (c.type === 'group') return { ...c, children: c.children.map((x) => faded(x, opacity)) }
  return c
}

/** A group's own properties that are written on it in place. */
const ownChanges = (g: GroupElement) =>
  content({
    ...g,
    children: [],
    name: undefined,
    link: undefined,
    animation: undefined,
    animations: undefined,
    opacity: 1,
    // not written to a .pptx at all
    locked: undefined,
    role: undefined,
    section: undefined,
  })

/**
 * A changed group saved in place (docs/spec/pptx-mapping.md, Saving onto the original).
 * The group keeps its XML and its frame moves by the change, as a moved group's does; its
 * name and link are written on it. Each child the user did not change keeps its XML too:
 * a group scaled with its children scales them through its child space, and a child
 * moved or turned on its own only gets its frame moved there. Changed and added children
 * are written as the export writes them, in their place in the group; removed ones go.
 * Returns each child's shape ids in the group, and whether any child was written again,
 * or null when the group has to be written again as a whole: it has no child space or
 * no children, other own properties changed, its kept children changed order, or a
 * video or sound in a nested group changed.
 */
async function patchGroup(
  opened: OpenedPptx,
  index: number,
  doc: ArtboardDocument,
  el: GroupElement,
  was: GroupElement,
  live: PptxGroup,
  spids: Record<string, number[]>,
  load: LoadImage,
  notice: ExportNotice[],
): Promise<{ ids: Record<string, number[]>; written: boolean } | null> {
  const ch = live.childOffset
  const spid = elementSpid(live)
  if (!ch || spid == null || !el.children.length) return null
  if (!same(ownChanges(el), ownChanges(was))) return null
  // the children as the group's XML has them: unmirrored, with the group's opacity
  const { flipH = false, flipV = false } = live.transform
  const inSpace = (g: GroupElement) =>
    g.children.map((c) => faded(unflip(c, g.width, g.height, flipH, flipV), g.opacity))
  const now = inSpace(el)
  const before = new Map(inSpace(was).map((c) => [c.id, c]))
  const inGroup = new Set(groupChildSlices(live.anchor.originalXml).map((s) => Number(s.nvId)))
  for (const id of before.keys())
    if (!spids[id]?.length || !spids[id]!.every((x) => inGroup.has(x))) return null
  const stay = now.filter((c) => before.has(c.id)).map((c) => c.id)
  if (stay.join() !== [...before.keys()].filter((id) => stay.includes(id)).join()) return null
  const changed = new Set(
    now.filter((c) => !before.has(c.id) || !same(content(c), content(before.get(c.id)!))),
  )
  if ([...changed].some((c) => c.type === 'group' && hasMedia(c))) return null

  // the group's link: written first, as it parses the slide again
  if (!same(el.link, was.link))
    setElementLink(opened, index, findBySpid(opened, index, spid)!.id, linkTarget(doc, el.link))
  // how much slide one unit of the group's child space is, before and after
  const g = live.transform.offset
  const scale = (ext: number, chExt: number) => (chExt > 0 ? ext / chExt : 1)
  const sx0 = scale(g.cx, ch.cx)
  const sy0 = scale(g.cy, ch.cy)
  const sx = scale(Math.max(1, g.cx + emu(el.width - was.width)), ch.cx)
  const sy = scale(Math.max(1, g.cy + emu(el.height - was.height)), ch.cy)
  // writing a child may parse the slide again: always the group as it is now
  const group = () => findBySpid(opened, index, spid) as PptxGroup
  const slide = () => opened.deck.slides[index]!
  /** replace the group's shapes `old` with `xml` (at the first one), or insert `xml` right
   * after the shapes `after` (at the start without them); the replaced ones go with what
   * only they used and their timing */
  const splice = (old: number[], xml: string, after: number[] = []) => {
    const grp = group()
    let grpXml = grp.anchor.originalXml
    const slices = groupChildSlices(grpXml)
    const gone = slices.filter((s) => old.includes(Number(s.nvId)))
    if (gone.length) {
      for (const [k, s] of [...gone.entries()].reverse())
        grpXml = grpXml.slice(0, s.start) + (k === 0 ? xml : '') + grpXml.slice(s.end)
    } else {
      const prev = slices.filter((s) => after.includes(Number(s.nvId))).at(-1)
      const at = prev?.end ?? slices[0]?.start ?? grpXml.lastIndexOf('</p:grpSp>')
      grpXml = grpXml.slice(0, at) + xml + grpXml.slice(at)
    }
    grp.anchor.originalXml = grpXml
    slide().structureDirty = true
    const removed = gone.map((s) => s.xml).join('')
    if (!removed) return
    cleanupSupersededSlideResources(opened, slide(), removed, patchSlideXml(slide()))
    const ids = cNvPrIdsInXml(removed)
    // a clip's timing node is found by its exact spelling (as on the slide)
    for (const id of ids) slide().bodySuffix = canonicalMediaTargetXml(slide().bodySuffix, id)
    pruneTimingForSpids(slide(), ids)
  }
  /** a child written as on a slide the size of the group's box, moved into its child space */
  const write = async (c: CanvasElement): Promise<{ xml: string; spids: number[] } | null> => {
    // an object shown without a picture cannot be written again (a new empty frame, or
    // one that was an exported empty frame, is written as a frame)
    if (
      before.has(c.id) &&
      hasMissingPicture(c) &&
      !fromFrame(c, group().anchor.originalXml, spids[c.id])
    ) {
      notice.push({ page: index, kind: 'image-source', element: c.name ?? c.id })
      return null
    }
    const failures = notice.length
    const pages = doc.pages.map((p) => p.id)
    const written = await writeElements(opened, index, [c], load, notice, pages)
    // a picture that does not load leaves nothing written
    if (notice.length > failures) {
      for (const x of written) deleteElement(opened, slide(), findBySpid(opened, index, x.spid)!.id)
      return null
    }
    writeLinks(opened, index, doc, written)
    let xml = ''
    for (const x of written) {
      const a = findBySpid(opened, index, x.spid)!
      const o = a.transform.offset
      a.transform = {
        ...a.transform,
        offset: {
          x: Math.round(ch.x + o.x / sx),
          y: Math.round(ch.y + o.y / sy),
          cx: Math.max(1, Math.round(o.cx / sx)),
          cy: Math.max(1, Math.round(o.cy / sy)),
        },
      }
      a.dirtyTransform = true
      xml += patchedElementXml(a)
      slide().elements.splice(slide().elements.indexOf(a), 1)
    }
    return { xml, spids: written.map((x) => x.spid) }
  }

  const ids: Record<string, number[]> = {}
  let rewritten = false
  let previous: number[] = []
  for (const c of now) {
    const w = before.get(c.id)
    const pieces = w ? spids[c.id]! : []
    if (pieces.length) ids[c.id] = pieces
    if (w && !changed.has(c)) {
      const grp = group()
      const child =
        pieces.length === 1 ? grp.children.find((e) => e.nvId === String(pieces[0])) : undefined
      if (!child) {
        // several shapes for one child: kept while the group carries them as they were
        if (same(c, w) && sx === sx0 && sy === sy0) {
          previous = pieces
          continue
        }
      } else {
        // where the child's frame now is, in child space: where it was plus its change
        const o = child.transform.offset
        const next = {
          x: ch.x + ((o.x - ch.x) * sx0 + emu(c.x - w.x)) / sx,
          y: ch.y + ((o.y - ch.y) * sy0 + emu(c.y - w.y)) / sy,
          cx: (o.cx * sx0 + emu(c.width - w.width)) / sx,
          cy: (o.cy * sy0 + emu(c.height - w.height)) / sy,
        }
        // within half a pixel on the slide, the group still puts it there
        const near = (a: number, b: number, s: number) => Math.abs(a - b) * s <= EMU_PER_PX / 2
        if (
          near(next.x, o.x, sx) &&
          near(next.y, o.y, sy) &&
          near(next.cx, o.cx, sx) &&
          near(next.cy, o.cy, sy) &&
          c.rotation === w.rotation
        ) {
          previous = pieces
          continue
        }
        child.transform = {
          ...child.transform,
          offset: {
            x: Math.round(next.x),
            y: Math.round(next.y),
            cx: Math.max(1, Math.round(next.cx)),
            cy: Math.max(1, Math.round(next.cy)),
          },
          rot: (child.transform.rot ?? 0) + Math.round((c.rotation - w.rotation) * 60000),
        }
        if (patchGroupChildXml(grp, child, (xml) => patchElementXfrm(child, xml))) {
          slide().structureDirty = true
          previous = pieces
          continue
        }
      }
    }
    const done = await write(c)
    // what could not be written again, or writes nothing (hidden), stays as it was (a new
    // child is not added)
    if (!done?.spids.length) {
      if (pieces.length) previous = pieces
      continue
    }
    splice(pieces, done.xml, previous)
    ids[c.id] = done.spids
    previous = done.spids
    rewritten = true
  }
  // children that went, with what only they used
  const kept = new Set(now.map((c) => c.id))
  for (const id of before.keys()) if (!kept.has(id)) splice(spids[id]!, '')

  // the group's own name
  if ((el.name ?? '') !== (was.name ?? '')) {
    const grp = group()
    grp.anchor.originalXml = grp.anchor.originalXml.replace(
      /(<p:cNvPr\b[^>]*?\sname=)("[^"]*"|'[^']*')/,
      (_all, head: string) => `${head}"${escapeXmlAttr(el.name ?? '')}"`,
    )
    slide().structureDirty = true
  }
  moveFrame(group(), el, was)
  slide().structureDirty = true
  return { ids, written: rewritten }
}
